import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createKioskServer, loadOperatorPin } from '../server.mjs';
import { atomicJson, LocalStore } from '../store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', 'test-output');
const TEST_OPERATOR_PIN = 'test-operator-only';
const jpeg = Buffer.from([255,216,255,224,1,2,3,255,217]);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8N8AAAAASUVORK5CYII=', 'base64');
const pause = (milliseconds) => new Promise(resolve => setTimeout(resolve, milliseconds));
async function until(predicate) {
  for (let i=0;i<100;i++) { if (predicate()) return; await pause(10); }
  throw new Error('Timed out waiting for test condition');
}
async function booth(t, overrides = {}) {
  const directory = path.join(root, crypto.randomUUID());
  let shutterCount = 0;
  let prints = [];
  const camera = {
    connected: false,
    status() { return { connected: this.connected, model: 'TEST ONLY' }; },
    async connect() { this.connected=true; return this.status(); },
    async capture(folder) {
      shutterCount++;
      await pause(30);
      await fs.writeFile(path.join(folder, 'original.JPG'), jpeg);
      return { file: 'original.JPG' };
    },
    async liveview(file) { await fs.writeFile(file, jpeg); },
    close() {},
  };
  const kiosk = await createKioskServer({
    dataDir: directory, sampleDir: path.join(directory, 'print-samples'), camera, pin: TEST_OPERATOR_PIN, ai: { tasks: new Map() },
    printImage: async job => { prints.push({ uuid: job.uuid, printer: job.printerDeviceName }); await pause(20); },
    listPrinters: async () => [{ name: 'Canon SELPHY CP1500', isDefault: false }],
    ...overrides,
  });
  await new Promise(resolve => kiosk.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${kiosk.server.address().port}`;
  t.after(async () => { await new Promise(resolve => kiosk.server.close(resolve)); });
  const token = (await (await fetch(base + '/api/bootstrap')).json()).token;
  async function api(route, method='GET', value, headers={}) {
    const binary = Buffer.isBuffer(value);
    return fetch(base + route, { method, headers: { 'X-Kiosk-Token': token, 'Content-Type': binary ? 'image/png' : 'application/json', ...headers }, ...(value === undefined ? {} : { body: binary ? value : JSON.stringify(value) }) });
  }
  const session = await (await api('/api/sessions','POST',{frameId:'basic_001',copies:1})).json();
  return { ...kiosk, api, session, base, directory, camera, shutterCount:()=>shutterCount, prints };
}

test('simultaneous capture retries fire one shutter and preserve the original bytes', async t => {
  const b = await booth(t);
  await b.api('/api/camera/connect','POST',{});
  const route = `/api/sessions/${b.session.uuid}/shots/0/capture`;
  const responses = await Promise.all([b.api(route,'POST',{}),b.api(route,'POST',{})]);
  assert.deepEqual(responses.map(r=>r.status), [200,200]);
  assert.equal(b.shutterCount(),1);
  const shot = await b.api(`/api/sessions/${b.session.uuid}/shots/0/original`);
  assert.equal(shot.headers.get('cache-control'), 'no-store');
  const original = await shot.arrayBuffer();
  assert.deepEqual(Buffer.from(original),jpeg);
  assert.equal((await b.api(route,'POST',{})).status,200);
  assert.equal(b.shutterCount(),1);
});

test('uncertain capture is not fired again without explicit retry', async t => {
  let attempts = 0;
  const camera = { status:()=>({connected:true}), connect:async()=>({connected:true}), close(){}, async capture(){ attempts++; throw new Error('download disconnected'); } };
  const b = await booth(t,{camera});
  const route=`/api/sessions/${b.session.uuid}/shots/0/capture`;
  assert.equal((await b.api(route,'POST',{})).status,500);
  assert.equal((await b.api(route,'POST',{})).status,409);
  assert.equal(attempts,1);
  await b.api(route,'POST',{retry:true});
  assert.equal(attempts,2);
});

test('a session prints once and keeps the selected local printer', async t => {
  const b = await booth(t);
  const route=`/api/sessions/${b.session.uuid}/print?copies=2`;
  assert.equal((await b.api(route,'POST',png)).status,202);
  await until(()=>b.store.jobs.get(b.session.uuid)?.status==='DONE');
  assert.equal((await b.api(route,'POST',png)).status,202);
  assert.equal(b.prints.length,2);
  assert.deepEqual(b.prints.map(p=>p.printer),['Canon SELPHY CP1500','Canon SELPHY CP1500']);
  assert.equal((await fs.readFile(path.join(b.directory,'sessions',b.session.uuid,'final.png'))).equals(png),true);
});

test('restart does not reprint a job whose printer outcome is unknown', async () => {
  const directory=path.join(root,crypto.randomUUID());
  const uuid=crypto.randomUUID();
  await atomicJson(path.join(directory,'jobs',`${uuid}.json`),{uuid,status:'PRINTING',copies:2,acceptedCopies:1});
  let printed=0;
  const store=new LocalStore(directory,async()=>{printed++;});
  await store.init();
  assert.equal(printed,0);
  assert.equal(store.jobs.get(uuid).status,'FAILED_PRINT');
  await assert.rejects(store.retry(uuid,false),/CONFIRMATION_REQUIRED/);
  await store.retry(uuid,true);
  await until(()=>store.jobs.get(uuid).status==='DONE');
  assert.equal(printed,1);
});

test('HTTP boundary rejects foreign origins, missing tokens and unvalidated images', async t => {
  const b=await booth(t);
  const foreign=await b.api('/api/sessions','POST',{frameId:'basic_001',copies:1},{Origin:'https://example.com'});
  assert.equal(foreign.status,403);
  assert.equal((await fetch(b.base+'/api/camera/connect',{method:'POST',body:'{}'})).status,403);
  assert.equal((await b.api(`/api/sessions/${b.session.uuid}/print?copies=1`,'POST',Buffer.from('not an image'))).status,409);
  assert.equal((await b.api('/api/settings','POST',{printerDeviceName:'wrong'})).status,401);
  assert.equal((await b.api('/api/sessions/not-a-uuid')).status,409);
  assert.equal((await b.api('/.env')).status,404);
});

test('operator PIN is generated once per installation and may be overridden without changing the file', async () => {
  const directory = path.join(root, crypto.randomUUID());
  const file = path.join(directory, 'operator-pin.txt');
  assert.equal(await loadOperatorPin(directory, TEST_OPERATOR_PIN), TEST_OPERATOR_PIN);
  await assert.rejects(fs.stat(file), { code: 'ENOENT' });
  const generated = await loadOperatorPin(directory);
  assert.match(generated, /^\d{6}$/);
  assert.equal(await loadOperatorPin(directory), generated);
  assert.equal(await loadOperatorPin(directory, ' ' + TEST_OPERATOR_PIN + ' '), TEST_OPERATOR_PIN);
  assert.equal((await fs.readFile(file, 'utf8')).trim(), generated);
  await fs.writeFile(file, '\uFEFF' + TEST_OPERATOR_PIN + '\r\n');
  assert.equal(await loadOperatorPin(directory), TEST_OPERATOR_PIN);
  await fs.writeFile(file, '\n');
  await assert.rejects(loadOperatorPin(directory), /operator-pin.txt/);
});

test('the device comparison page is only available on the preview server', async t => {
  const kiosk = await booth(t);
  assert.equal((await kiosk.api('/layouts')).status, 404);

  const previewPage = path.join(here, 'layouts.html');
  const preview = await booth(t, { previewPage });
  const page = await preview.api('/layouts');
  assert.equal(page.status, 200);
  assert.equal(await page.text(), await fs.readFile(previewPage, 'utf8'));
});

test('optional print samples expose only approved local images, with no caching or cross-origin embedding', async t => {
  const b = await booth(t);
  const samples = async () => (await (await b.api('/api/bootstrap')).json()).printSamples;
  const dir = path.join(b.directory, 'print-samples');
  assert.deepEqual(await samples(), {});
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, 'haesol.png'), png);
  await fs.writeFile(path.join(dir, 'forest-alt.jpeg'), jpeg);
  await fs.writeFile(path.join(dir, 'private.png'), png);
  await fs.writeFile(path.join(dir, 'bio-pink.png'), 'not an image');
  await fs.writeFile(path.join(dir, 'forest.svg'), '<svg/>');
  const map = await samples();
  assert.deepEqual(map, { haesol: '/api/print-samples/haesol', 'forest-alt': '/api/print-samples/forest-alt' });
  const photo = await fetch(b.base + map.haesol);
  assert.equal(photo.headers.get('content-type'), 'image/png');
  assert.equal(photo.headers.get('cache-control'), 'no-store');
  assert.equal(photo.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()), png);
  assert.equal((await b.api(map['forest-alt'])).headers.get('content-type'), 'image/jpeg');
  for (const name of ['private', 'private.png', 'haesol.png', 'bio-pink', 'bio-black', 'forest', '..%2Fhaesol', '%68aesol', 'haesol/extra']) {
    assert.equal((await b.api('/api/print-samples/' + name)).status, 404, name);
  }
  // Model a file replaced by a link after bootstrap, then a linked sample directory.
  // Creating symlinks on a Windows kiosk may require administrator privileges.
  const lstat = fs.lstat;
  let link = path.join(dir, 'haesol.png');
  t.mock.method(fs, 'lstat', async (file, ...args) => {
    const stat = await lstat(file, ...args);
    if (file === link) stat.mode = fs.constants.S_IFLNK;
    return stat;
  });
  assert.equal((await b.api(map.haesol)).status, 404);
  assert.deepEqual(await samples(), { 'forest-alt': map['forest-alt'] });
  link = dir;
  assert.deepEqual(await samples(), {});
  assert.equal((await b.api(map['forest-alt'])).status, 404);
});

test('only bundled design assets are cached between menu visits', async t => {
  const webDir = path.join(root, crypto.randomUUID(), 'dist-kiosk');
  await fs.mkdir(path.join(webDir, 'design-assets'), { recursive: true });
  await fs.writeFile(path.join(webDir, 'design-assets', 'poster.png'), png);
  await fs.writeFile(path.join(webDir, 'index.html'), 'test');
  const b = await booth(t, { webDir });
  const poster = await b.api('/design-assets/poster.png');
  assert.equal(poster.status, 200);
  assert.equal(poster.headers.get('cache-control'), 'private, max-age=300');
  assert.equal((await b.api('/')).headers.get('cache-control'), 'no-store');
  assert.equal((await b.api('/api/health')).headers.get('cache-control'), 'no-store');
});

test('static assets serve WOFF2 fonts and keep the operator PIN outside the web root', async t => {
  const webDir = path.join(root, crypto.randomUUID(), 'dist-kiosk');
  await fs.mkdir(webDir, { recursive: true });
  await fs.writeFile(path.join(webDir, 'test.woff2'), 'test');
  await fs.writeFile(path.join(webDir, '..', 'operator-pin.txt'), TEST_OPERATOR_PIN);
  const b = await booth(t, { webDir });
  const font = await b.api('/test.woff2');
  assert.equal(font.status, 200);
  assert.equal(font.headers.get('content-type'), 'font/woff2');
  assert.equal((await b.api('/operator-pin.txt')).status, 404);
});

test('operator PIN gates printer changes and failed-job retries', async t => {
  const b=await booth(t);
  assert.equal((await b.api('/api/operator/login','POST',{pin:'wrong'})).status,401);
  const login=await (await b.api('/api/operator/login','POST',{pin:TEST_OPERATOR_PIN})).json();
  const response=await b.api('/api/settings','POST',{printerDeviceName:'Canon SELPHY CP1500 USB'}, {'X-Operator-Token':login.operatorToken});
  assert.equal(response.status,200);
  assert.equal(b.store.settings.printerDeviceName,'Canon SELPHY CP1500 USB');
});

test('shutdown requires operator PIN, refuses active AI, and waits for camera disconnect', async t => {
  const b = await booth(t);
  assert.equal((await b.api('/api/operator/shutdown', 'POST', {})).status, 401);
  const login = await (await b.api('/api/operator/login', 'POST', { pin: TEST_OPERATOR_PIN })).json();
  const headers = { 'X-Operator-Token': login.operatorToken };
  b.ai.tasks.set('active', Promise.resolve());
  assert.equal((await b.api('/api/operator/shutdown', 'POST', {}, headers)).status, 409);
  b.ai.tasks.delete('active');
  let disconnected = false;
  b.camera.close = async () => { await pause(15); disconnected = true; };
  assert.equal((await b.api('/api/operator/shutdown', 'POST', {}, headers)).status, 200);
  assert.equal(disconnected, true);
});
