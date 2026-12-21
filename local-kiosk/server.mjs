import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { SonyCamera } from './camera.mjs';
import { LocalStore, atomicJson } from './store.mjs';
import { LocalAi, loadFalKey, falAdapter, imageType } from './ai.mjs';
import { FrameStore } from './self-frames.mjs';
import { createSelfApi, naverConfig, studioAddress } from './self-api.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const execFileAsync = promisify(execFile);
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.otf': 'font/otf', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.webp': 'image/webp', '.json': 'application/json' };

const sampleStems = ['bio-pink', 'bio-black', 'basic-white', 'basic-black', 'haesol', 'forest', 'forest-alt', 'chiikawa-human', 'chiikawa-animal'];
const samplePrefix = '/api/print-samples/';
mime['.wasm'] = 'application/wasm';

// Only probe the named examples. Never list an operator's files or expose their paths.
async function printSample(directory, stem, withBytes = false) {
  if (!sampleStems.includes(stem) || !(await fs.lstat(directory).catch(() => null))?.isDirectory()) return;
  for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
    const filename = path.join(directory, stem + ext);
    let handle;
    try {
      const entry = await fs.lstat(filename);
      if (!entry.isFile() || entry.nlink !== 1) continue;
      handle = await fs.open(filename, 'r');
      const opened = await handle.stat();
      if (entry.dev !== opened.dev || entry.ino !== opened.ino) continue;
      const header = Buffer.alloc(24);
      const { bytesRead } = await handle.read(header, 0, header.length, 0);
      if (imageType(header.subarray(0, bytesRead)).mime !== mime[ext]) continue;
      return { type: mime[ext], bytes: withBytes ? await handle.readFile() : undefined };
    } catch { /* Optional examples may be missing, inaccessible or invalid. */ }
    finally { await handle?.close(); }
  }
}

// The PIN stays outside the static web root. A new installation gets its own PIN.
export async function loadOperatorPin(directory, configured) {
  let pin = configured?.trim();
  if (!pin) {
    const file = path.join(directory, 'operator-pin.txt');
    try {
      pin = (await fs.readFile(file, 'utf8')).trim();
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await fs.mkdir(directory, { recursive: true });
      const generated = String(crypto.randomInt(100000, 1000000));
      try {
        await fs.writeFile(file, generated + '\n', { flag: 'wx', mode: 0o600 });
        return generated;
      } catch (writeError) {
        if (writeError.code !== 'EEXIST') throw writeError;
        pin = (await fs.readFile(file, 'utf8')).trim();
      }
    }
  }
  if (!pin || /[\r\n]/.test(pin)) {
    throw new Error('operator-pin.txt 또는 KIOSK_OPERATOR_PIN에 운영자 PIN을 한 줄로 설정해주세요.');
  }
  return pin;
}

async function powershell(args) {
  const { stdout } = await execFileAsync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
    '-File', path.join(here, 'windows-print.ps1'), ...args,
  ], { windowsHide: true, timeout: 90000, maxBuffer: 2 * 1024 * 1024 });
  return JSON.parse(stdout.replace(/^\uFEFF/, '').trim());
}

export async function createKioskServer(options = {}) {
  const dataDir = path.resolve(options.dataDir || path.join(here, 'data'));
  const webDir = path.resolve(options.webDir || path.join(here, '..', 'dist-kiosk'));
  const sampleDir = path.resolve(options.sampleDir || path.join(here, 'print-samples'));
  const camera = options.camera || new SonyCamera(path.join(here, 'runtime', 'sony-bridge.exe'));
  const skipPrint = options.skipPrint ?? process.env.KIOSK_SKIP_PRINT === 'true';
  const pin = options.pin || await loadOperatorPin(here, process.env.KIOSK_OPERATOR_PIN);
  const token = crypto.randomBytes(32).toString('hex');
  const operatorTokens = new Map();
  const captureTasks = new Map();
  const ai = options.ai || new LocalAi(dataDir, { adapter: falAdapter(await loadFalKey()) });
  let shuttingDown = false;
  let activeCapture = false;
  let liveviewTask = null;
  let pinFailures = 0;
  let pinBlockedUntil = 0;
  const printImage = options.printImage || (async (job) => {
    if (skipPrint) return;
    await powershell(['-Action', 'Print', '-ImagePath', job.file, '-PrinterName', job.printerDeviceName,
      '-PaperName', job.paperName, '-Landscape', String(job.landscape)]);
  });
  const store = new LocalStore(dataDir, printImage);
  await store.init();
  const config = options.previewPage ? {} : await fs.readFile(path.join(here, 'config.json'), 'utf8')
    .then(JSON.parse).catch(error => { if (error.code !== 'ENOENT') throw error; return {}; });
  const studioUrl = studioAddress(options.studioUrl ?? (options.previewPage ? null : process.env.SELF_STUDIO_URL || config.SELF_STUDIO_URL));
  const frames = new FrameStore(dataDir);
  const selfApi = createSelfApi({ store: frames, password: pin, studioUrl,
    naver: options.previewPage ? undefined : naverConfig(process.env),
    key: options.previewPage ? '' : process.env.SELF_FAL_KEY,
    dailyLimit: Number(process.env.SELF_AI_LIMIT) });

  function json(response, status, body) {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    response.end(JSON.stringify(body));
  }
  async function body(request, limit = 32 * 1024 * 1024) {
    const chunks = [];
    let length = 0;
    for await (const chunk of request) {
      length += chunk.length;
      if (length > limit) throw new Error('BODY_TOO_LARGE');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  async function input(request) { return JSON.parse((await body(request, 8192)).toString('utf8') || '{}'); }
  function operator(request) {
    const expires = operatorTokens.get(request.headers['x-operator-token']);
    if (!expires || expires < Date.now()) throw new Error('OPERATOR_LOGIN_REQUIRED');
  }
  function validUuid(value) { if (!uuidPattern.test(value)) throw new Error('INVALID_SESSION'); return value; }
  function validCopies(value) { if (!Number.isInteger(value) || value < 1 || value > 99) throw new Error('INVALID_COPIES'); return value; }
  async function sendFile(response, file, contentType, cacheControl = 'no-store') {
    const buffer = await fs.readFile(file);
    response.writeHead(200, { 'Content-Type': contentType || mime[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': cacheControl, 'X-Content-Type-Options': 'nosniff' });
    response.end(buffer);
  }
  function safePath(root, relative) {
    const result = path.resolve(root, relative);
    if (result !== root && !result.startsWith(root + path.sep)) throw new Error('INVALID_PATH');
    return result;
  }
  const server = http.createServer(async (request, response) => {
    try {
      const address = server.address();
      const hosts = [`127.0.0.1:${address.port}`, `localhost:${address.port}`];
      if (!hosts.includes(request.headers.host)) return json(response, 403, { error: 'INVALID_HOST' });
      if (request.headers.origin && !hosts.some((host) => request.headers.origin === `http://${host}`))
        return json(response, 403, { error: 'INVALID_ORIGIN' });
      const url = new URL(request.url, `http://${request.headers.host}`);
      const route = url.pathname;
      const method = request.method;
      if (method === 'OPTIONS') return json(response, 403, { error: 'CROSS_ORIGIN_NOT_ALLOWED' });
      if (route === '/api/self') return await selfApi(request, response);
      if (method === 'GET' && /^\/self(?:\/(?:board|design|admin)?)?\/?$/.test(route)) {
        if (studioUrl) {
          response.writeHead(302, { Location: studioUrl + route.slice(5).replace(/^\//, '') });
          return response.end();
        }
        return await sendFile(response, path.join(webDir, 'index.html'));
      }
      if (method === 'GET' && route === '/api/bootstrap') {
        const printSamples = {};
        await Promise.all(sampleStems.map(async stem => {
          if (await printSample(sampleDir, stem)) printSamples[stem] = samplePrefix + stem;
        }));
        return json(response, 200, { token, mode: 'local', version: '1.0.0', printSamples });
      }
      if (method === 'GET' && route.startsWith(samplePrefix)) {
        response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        const sample = request.url === route && await printSample(sampleDir, route.slice(samplePrefix.length), true);
        if (!sample) return json(response, 404, { error: 'NOT_FOUND' });
        response.writeHead(200, { 'Content-Type': sample.type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        return response.end(sample.bytes);
      }
      if (method !== 'GET' && request.headers['x-kiosk-token'] !== token) return json(response, 403, { error: 'INVALID_TOKEN' });
      if (shuttingDown) return json(response, 503, { error: 'APP_SHUTTING_DOWN' });
      if (method === 'GET' && route === '/api/health') return json(response, 200, {
        mode: 'local', camera: camera.status(), printerDeviceName: store.settings.printerDeviceName,
        skipPrint, appEnv: skipPrint ? '로컬 테스트 · 실제 인쇄 꺼짐' : '로컬 · Sony α7 IV / CP1500',
        dataDir, aiConfigured: !!ai.adapter, printCompletion: 'Windows 스풀러 접수 기준', busy: { camera: activeCapture, printing: store.running, ai: ai.tasks.size > 0 },
      });
      if (method === 'POST' && route === '/api/operator/login') {
        if (Date.now() < pinBlockedUntil) return json(response, 429, { error: 'PIN_TRY_LATER' });
        const data = await input(request);
        if (data.pin !== pin) {
          if (++pinFailures >= 5) { pinBlockedUntil = Date.now() + 30000; pinFailures = 0; }
          return json(response, 401, { ok: false, error: 'PIN_INVALID' });
        }
        pinFailures = 0;
        const operatorToken = crypto.randomBytes(32).toString('hex');
        operatorTokens.set(operatorToken, Date.now() + 30 * 60 * 1000);
        return json(response, 200, { ok: true, operatorToken });
      }
      if (method === 'GET' && route === '/api/printers') {
        const printers = options.listPrinters ? await options.listPrinters() : await powershell(['-Action', 'List']);
        return json(response, 200, { printers: Array.isArray(printers) ? printers : [printers].filter(Boolean) });
      }
      if (method === 'POST' && route === '/api/settings') {
        operator(request);
        const data = await input(request);
        if (typeof data.printerDeviceName !== 'string' || data.printerDeviceName.length < 1 || data.printerDeviceName.length > 200) throw new Error('INVALID_PRINTER');
        const result = await store.saveSettings({ printerDeviceName: data.printerDeviceName, ...(typeof data.paperName === 'string' ? { paperName: data.paperName.slice(0, 200) } : {}) });
        return json(response, 200, { ok: true, ...result });
      }
      if (method === 'POST' && route === '/api/camera/connect') {
        if (activeCapture) throw new Error('CAMERA_BUSY');
        return json(response, 200, await camera.connect());
      }
      if (method === 'GET' && route === '/api/camera/live.jpg') {
        if (activeCapture) return json(response, 409, { error: 'CAMERA_BUSY' });
        if (!liveviewTask) {
          const file = path.join(dataDir, 'liveview.jpg');
          liveviewTask = camera.liveview(file).then(() => fs.readFile(file)).finally(() => { liveviewTask = null; });
        }
        const image = await liveviewTask;
        response.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
        return response.end(image);
      }
      if (method === 'POST' && route === '/api/sessions') {
        const data = await input(request);
        if (typeof data.frameId !== 'string' || data.frameId.length > 100) throw new Error('INVALID_FRAME');
        return json(response, 201, await store.createSession(data.frameId, validCopies(data.copies)));
      }
      const sessionMatch = /^\/api\/sessions\/([^/]+)$/.exec(route);
      if (method === 'GET' && sessionMatch) return json(response, 200, await store.session(validUuid(sessionMatch[1])));
      const aiStartMatch = /^\/api\/sessions\/([^/]+)\/ai\/transform$/.exec(route);
      if (method === 'POST' && aiStartMatch) {
        const uuid = validUuid(aiStartMatch[1]);
        await store.session(uuid);
        if (!request.headers['content-type']?.startsWith('multipart/form-data;')) throw new Error('AI_MULTIPART_REQUIRED');
        const form = await new Request('http://127.0.0.1/upload', { method: 'POST',
          headers: { 'Content-Type': request.headers['content-type'] }, body: await body(request, 24 * 1024 * 1024) }).formData();
        const file = form.get('image');
        if (!(file instanceof Blob) || !file.size || file.size > 20 * 1024 * 1024) throw new Error('AI_IMAGE_REQUIRED');
        const bytes = Buffer.from(await file.arrayBuffer());
        imageType(bytes);
        return json(response, 202, await ai.start(uuid, bytes, form.get('prompt'), form.get('style')));
      }
      const aiMatch = /^\/api\/sessions\/([^/]+)\/ai\/([a-f0-9]{64})(\/image)?$/.exec(route);
      if (method === 'GET' && aiMatch) {
        const uuid = validUuid(aiMatch[1]);
        await store.session(uuid);
        if (!aiMatch[3]) return json(response, 200, await ai.status(uuid, aiMatch[2]));
        const result = await ai.read(uuid, aiMatch[2]);
        if (result.status !== 'DONE') throw new Error('AI_RESULT_NOT_READY');
        return await sendFile(response, safePath(ai.directory(uuid, aiMatch[2]), result.resultFile), result.resultMime);
      }
      const captureMatch = /^\/api\/sessions\/([^/]+)\/shots\/(\d+)\/capture$/.exec(route);
      if (method === 'POST' && captureMatch) {
        const uuid = validUuid(captureMatch[1]);
        const index = Number(captureMatch[2]);
        if (index > 9) throw new Error('INVALID_SHOT');
        await store.session(uuid);
        const key = `${uuid}/${index}`;
        const manifestFile = path.join(store.sessionDir(uuid), 'shots', String(index), 'shot.json');
        let prior = null;
        try { prior = JSON.parse(await fs.readFile(manifestFile, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        if (prior?.status === 'done') return json(response, 200, prior);
        const data = await input(request);
        if (prior && !captureTasks.has(key) && data.retry !== true) throw new Error('CAPTURE_UNCERTAIN: 원본 폴더를 확인한 뒤 다시 촬영 버튼을 눌러주세요.');
        if (!captureTasks.has(key)) {
          if (activeCapture) throw new Error('CAMERA_BUSY');
          activeCapture = true;
          const task = (async () => {
            const directory = path.join(store.sessionDir(uuid), 'shots', String(index), `take-${crypto.randomUUID()}`);
            await fs.mkdir(directory, { recursive: true });
            await atomicJson(manifestFile, { status: 'capturing', directory, index });
            try {
              const reply = await camera.capture(directory);
              const original = safePath(directory, reply.file);
              const stat = await fs.stat(original);
              if (!/\.jpe?g$/i.test(original) || stat.size < 4) throw new Error('CAMERA_JPEG_REQUIRED');
              const result = { status: 'done', index, original, originalUrl: `/api/sessions/${uuid}/shots/${index}/original`, bytes: stat.size, capturedAt: new Date().toISOString() };
              await atomicJson(manifestFile, result);
              return result;
            } catch (error) {
              await atomicJson(manifestFile, { status: 'uncertain', index, directory, error: error.message });
              throw error;
            } finally { activeCapture = false; }
          })();
          captureTasks.set(key, task);
          task.finally(() => captureTasks.delete(key)).catch(() => undefined);
        }
        return json(response, 200, await captureTasks.get(key));
      }
      const originalMatch = /^\/api\/sessions\/([^/]+)\/shots\/(\d+)\/original$/.exec(route);
      if (method === 'GET' && originalMatch) {
        const uuid = validUuid(originalMatch[1]);
        const index = Number(originalMatch[2]);
        const manifest = JSON.parse(await fs.readFile(path.join(store.sessionDir(uuid), 'shots', String(index), 'shot.json'), 'utf8'));
        return await sendFile(response, safePath(store.sessionDir(uuid), path.relative(store.sessionDir(uuid), manifest.original)), 'image/jpeg');
      }
      const printMatch = /^\/api\/sessions\/([^/]+)\/print$/.exec(route);
      if (method === 'POST' && printMatch) {
        const uuid = validUuid(printMatch[1]);
        const copies = validCopies(Number(url.searchParams.get('copies')));
        const image = await body(request);
        if (image.length < 33 || !image.subarray(0, 8).equals(pngSignature) || image.toString('ascii', 12, 16) !== 'IHDR') throw new Error('PNG_REQUIRED');
        const width = image.readUInt32BE(16), height = image.readUInt32BE(20);
        if (!width || !height || width > 6000 || height > 6000 || width * height > 20000000) throw new Error('INVALID_IMAGE_SIZE');
        return json(response, 202, await store.enqueue(uuid, image, copies));
      }
      if (method === 'GET' && route === '/api/jobs/failed') return json(response, 200, { jobs: [...store.jobs.values()].filter((job) => job.status === 'FAILED_PRINT') });
      const jobMatch = /^\/api\/jobs\/([^/]+)$/.exec(route);
      if (method === 'GET' && jobMatch) {
        const job = store.jobs.get(validUuid(jobMatch[1]));
        if (!job) return json(response, 404, { error: 'JOB_NOT_FOUND' });
        return json(response, 200, job);
      }
      const retryMatch = /^\/api\/jobs\/([^/]+)\/retry$/.exec(route);
      if (method === 'POST' && retryMatch) {
        operator(request);
        const data = await input(request);
        return json(response, 200, await store.retry(validUuid(retryMatch[1]), data.confirmed === true));
      }
      if (method === 'POST' && route === '/api/printer/test') {
        operator(request);
        // Reuse a real 4x6 test image; no network image or main print queue.
        const file = path.join(here, 'test-print.png');
        await printImage({ ...store.settings, file });
        return json(response, 200, { ok: true });
      }
      if (method === 'POST' && route === '/api/operator/shutdown') {
        operator(request);
        if (activeCapture || store.running || ai.tasks.size || camera.pending || liveviewTask) throw new Error('APP_BUSY: 작업 완료 후 종료해주세요.');
        shuttingDown = true; store.closed = true; ai.closed = true;
        await camera.close();
        json(response, 200, { ok: true });
        server.close(); server.closeIdleConnections();
        return;
      }
      if (route.startsWith('/api/')) return json(response, 404, { error: 'NOT_FOUND' });
      if (method !== 'GET') return json(response, 405, { error: 'METHOD_NOT_ALLOWED' });
      if (options.previewPage && route === '/layouts') return await sendFile(response, options.previewPage);
      const relative = decodeURIComponent(route === '/' ? '/index.html' : route);
      const file = safePath(webDir, '.' + relative);
      // Only bundled design files may be cached. All session and camera routes use no-store.
      const stock = file.startsWith(path.join(webDir, 'design-assets') + path.sep);
      return await sendFile(response, file, undefined, stock ? 'private, max-age=300' : 'no-store');
    } catch (error) {
      if (response.headersSent) return response.end();
      const status = error.code === 'ENOENT' ? 404 : /OPERATOR_LOGIN/.test(error.message) ? 401 : /INVALID|REQUIRED|UNCERTAIN|BUSY|SUBMITTING|NOT_FAILED/.test(error.message) ? 409 : 500;
      json(response, status, { error: error.message });
    }
  });
  server.requestTimeout = 90000;
  server.on('close', () => { frames.close?.(); store.closed = true; ai.closed = true; camera.close(); });
  return { server, store, camera, ai, dataDir };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const kiosk = await createKioskServer();
  const port = Number(process.env.KIOSK_PORT || 8787);
  kiosk.server.on('error', (error) => { console.error(`로컬 키오스크 실행 실패: ${error.message}`); process.exitCode = 1; });
  kiosk.server.listen(port, '127.0.0.1', () => console.log(`해솔네컷 로컬 실행: http://127.0.0.1:${port}\n원본·인쇄 기록: ${kiosk.dataDir}`));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { kiosk.camera.close(); kiosk.server.close(); });
}
