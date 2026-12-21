import { setTimeout as sleep } from 'node:timers/promises';
import { createClient, PNG } from './fal-runtime.bundle.mjs';

const MODEL = 'google/nano-banana-3/edit';
const WIDTH = 1148, HEIGHT = 1728;
const MAX_INPUT = 8 * 1024 * 1024;
const MAX_DOWNLOAD = 12 * 1024 * 1024;
const MAX_RESPONSE = 4_350_000;
const MAX_WAIT = 105_000;
const INVALID = 'SELF_AI_INVALID_INPUT';
const BAD_RESULT = 'SELF_AI_RESULT_INVALID';
const TIMEOUT = 'SELF_AI_TIMEOUT';
class SelfAIError extends Error {}

// Storage and polling use the SDK. Queue submissions receive a raw Response.
// Translate known account errors without exposing upstream messages or identifiers.
function providerFailure(status, body) {
  if (status === 401) return 'SELF_AI_NOT_CONFIGURED';
  if (status === 402 || (status === 403 &&
    /exhausted balance|insufficient (?:balance|credits|funds)|out of credits/i.test(JSON.stringify(body)))) {
    return 'SELF_AI_CREDIT';
  }
  return 'SELF_AI_FAILED';
}

function decode(bytes, code) {
  const invalid = new SelfAIError(code);
  if (!Buffer.isBuffer(bytes) || bytes.length < 45 ||
      bytes.length > (code === INVALID ? MAX_INPUT : MAX_DOWNLOAD)) throw invalid;
  const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20);
  // Only static, non-interlaced PNGs. Check dimensions before pngjs allocates
  // memory, including rejection of any second header and appended data.
  if (!w || !h || w > 8192 || h > 8192 || w * h > 8388608 ||
      bytes.readUInt32BE(8) !== 13 || bytes[28] !== 0) throw invalid;
  for (let i = 8; i < bytes.length;) {
    if (i + 12 > bytes.length) throw invalid;
    const size = bytes.readUInt32BE(i);
    const type = bytes.toString('latin1', i + 4, i + 8);
    const first = i === 8;
    i += size + 12;
    if ((type === 'IHDR') !== first || type === 'acTL' ||
        i > bytes.length || (type === 'IEND') !== (i === bytes.length)) throw invalid;
  }
  try {
    const image = PNG.sync.read(bytes);
    // Do not upload invisible RGB data or pass through metadata.
    for (let i = 0; i < image.data.length; i += 4) {
      if (!image.data[i + 3]) image.data.writeUInt32BE(0, i);
    }
    return image;
  } catch {
    throw invalid;
  }
}

function prepareFrame(source, mask) {
  if (source.width !== WIDTH || source.height !== HEIGHT || mask.width !== WIDTH || mask.height !== HEIGHT) {
    throw new SelfAIError(INVALID);
  }
  // BASIC_FRAME's four print openings, at 4x. Never send a photo from a slot.
  for (let y = 0; y < HEIGHT; y++) {
    const row = (y >= 36 && y < 596) || (y >= 632 && y < 1188);
    for (let x = 0; x < WIDTH; x++) {
      const slot = row && ((x >= 40 && x < 556) || (x >= 592 && x < 1108));
      const i = (y * WIDTH + x) * 4;
      if (mask.data.readUInt32BE(i) !== (slot ? 0x000000ff : 0xffffffff)) throw new SelfAIError(INVALID);
      if (slot) source.data.writeUInt32BE(0x000000ff, i);
    }
  }
}

// The generated 2:3 artwork can have a different resolution. Fit it to the
// print sheet and reapply the original mask, independent of what the model drew.
function fitFrame({ data, width, height }, mask) {
  const pixels = Buffer.alloc(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) {
    const sy = y * (height - 1) / (HEIGHT - 1);
    const top = Math.floor(sy), bottom = Math.min(top + 1, height - 1);
    const fy = sy - top;
    for (let x = 0; x < WIDTH; x++) {
      const pos = (y * WIDTH + x) * 4;
      if (!mask.data[pos]) continue;
      const sx = x * (width - 1) / (WIDTH - 1);
      const left = Math.floor(sx), right = Math.min(left + 1, width - 1);
      const fx = sx - left;
      for (let c = 0; c < 4; c++) {
        const a = data[(top * width + left) * 4 + c] * (1 - fx) + data[(top * width + right) * 4 + c] * fx;
        const b = data[(bottom * width + left) * 4 + c] * (1 - fx) + data[(bottom * width + right) * 4 + c] * fx;
        pixels[pos + c] = Math.round(a * (1 - fy) + b * fy);
      }
    }
  }
  return { width: WIDTH, height: HEIGHT, data: pixels };
}

async function download(link, request) {
  if (typeof link !== 'string' || !URL.canParse(link)) throw new SelfAIError(BAD_RESULT);
  const url = new URL(link);
  if (url.protocol !== 'https:' || url.port || url.username || url.password ||
      !(url.hostname === 'fal.media' || url.hostname.endsWith('.fal.media'))) throw new SelfAIError(BAD_RESULT);
  const response = await request(url);
  if (!response.ok || response.redirected || !response.body ||
      Number(response.headers.get('content-length')) > MAX_DOWNLOAD) {
    await response.body?.cancel().catch(() => {});
    throw new SelfAIError(BAD_RESULT);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_DOWNLOAD) throw new SelfAIError(BAD_RESULT);
    chunks.push(chunk);
  }
  return decode(Buffer.concat(chunks), BAD_RESULT);
}

async function edit({ kind, image, mask, prompt, key }, { request, signal, pollMs }) {
  if (typeof key !== 'string' || !key.trim() || /[\r\n]/.test(key)) throw new SelfAIError('SELF_AI_NOT_CONFIGURED');
  if (!['image', 'frame'].includes(kind) || typeof prompt !== 'string' || !prompt.trim() ||
      prompt.length > 16000 || (kind === 'image' && mask != null)) throw new SelfAIError(INVALID);
  const source = decode(image, INVALID);
  const stencil = kind === 'frame' ? decode(mask, INVALID) : null;
  if (stencil) prepareFrame(source, stencil);

  const client = createClient({ credentials: key.trim(), fetch: request });
  const upload = (png, name) => client.storage.upload(
    new File([PNG.sync.write(png, { deflateLevel: 3 })], name, { type: 'image/png' }),
    { lifecycle: { expiresIn: '1h' } },
  );
  const image_urls = [await upload(source, 'image.png')];
  if (stencil) image_urls.push(await upload(stencil, 'mask.png'));
  if (!image_urls.every(link => typeof link === 'string' && URL.canParse(link) && new URL(link).protocol === 'https:')) {
    throw new SelfAIError('SELF_AI_FAILED');
  }
  const input = {
    image_urls,
    // Keep the background clear when editing a cutout for the frame.
    ...(!stencil && source.data.some((v, i) => i % 4 === 3 && v === 0) ? { background: 'transparent' } : {}),
    prompt: stencil ? [
      'Edit the first image as a full-bleed, flat photo booth print. The second image is a mask.',
      'Only edit white mask areas. Keep all four black photo slots unchanged. Do not render the mask.',
      prompt.trim(),
    ].join('\n') : prompt.trim(),
    num_images: 1, limit_generations: true, resolution: '1K',
    aspect_ratio: stencil ? '2:3' : 'auto', output_format: 'png', safety_tolerance: '2',
  };

  // The SDK retries queue submissions. A paid POST must be attempted only once.
  const submitted = await request('https://queue.fal.run/' + MODEL, {
    method: 'POST', body: JSON.stringify(input),
    headers: { Authorization: 'Key ' + key.trim(), 'Content-Type': 'application/json' },
  });
  if (!submitted.ok) {
    const detail = submitted.status === 403 ? await submitted.text() : '';
    throw new SelfAIError(providerFailure(submitted.status, detail));
  }
  const { request_id: requestId } = await submitted.json();
  if (typeof requestId !== 'string' || !/^[\w-]{1,128}$/.test(requestId)) throw new SelfAIError(BAD_RESULT);
  const options = { requestId, abortSignal: signal };
  while (true) {
    const { status } = await client.queue.status(MODEL, options);
    if (status === 'COMPLETED') break;
    if (status !== 'IN_QUEUE' && status !== 'IN_PROGRESS') throw new SelfAIError('SELF_AI_FAILED');
    await sleep(pollMs, undefined, { signal });
  }
  const { data } = await client.queue.result(MODEL, options);
  const output = await download(data?.images?.[0]?.url, request);
  const png = PNG.sync.write(stencil ? fitFrame(output, stencil) : output);
  if (png.length > MAX_RESPONSE) throw new SelfAIError('SELF_AI_RESULT_TOO_LARGE');
  return png;
}

export async function runSelfAI(payload, { fetch: transport = fetch, pollMs = 1200, timeoutMs = MAX_WAIT } = {}) {
  const controller = new AbortController();
  const { signal } = controller;
  const budget = Math.min(timeoutMs, MAX_WAIT);
  const deadline = performance.now() + budget;
  const request = (url, init = {}) => {
    if (signal.aborted || performance.now() >= deadline) throw new SelfAIError(TIMEOUT);
    return transport(url, { ...init, signal, redirect: 'error' });
  };
  let timer;
  const expiry = new Promise((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new SelfAIError(TIMEOUT)); }, budget);
  });
  try {
    const result = await Promise.race([edit(payload, { request, signal, pollMs }), expiry]);
    if (performance.now() >= deadline) throw new SelfAIError(TIMEOUT);
    return result;
  } catch (error) {
    // Never propagate provider payloads, signed URLs, user prompts or credentials.
    if (signal.aborted) throw new SelfAIError(TIMEOUT);
    if (error instanceof SelfAIError) throw error;
    throw new SelfAIError(providerFailure(error?.status, error?.body));
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
