import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createHash, createHmac } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { PNG } from '../fal-runtime.bundle.mjs';
import { createSelfApi, photoMask, studioAddress } from '../self-api.mjs';
import { FrameStore } from '../self-frames.mjs';

const password = 'test-board-only';
const key = 'test-generator-only';
const consent = { 'x-self-consent': 'yes', 'x-self-prompt': encodeURIComponent('  파란 하늘  ') };
const png = PNG.sync.write({ width: 1, height: 1, data: Buffer.from([0, 0, 255, 255]) });
const clear = JSON.stringify({ password, confirm: 'CLEAR_SELF_FRAMES' });

async function serve(t, options = {}) {
  const tmp = await fs.mkdtempDisposable(path.join(os.tmpdir(), 'haesol-api-'));
  const store = new FrameStore(tmp.path);
  const calls = [];
  const api = createSelfApi({
    password, store, generate: async data => { calls.push(data); return png; }, ...options,
  });
  const server = http.createServer(api);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await store.close();
    await tmp.remove();
  });
  const host = '127.0.0.1:' + server.address().port;
  const origin = 'https://' + host;
  const request = (action, init) => fetch('http://' + host + '/api/self?action=' + action, init);
  const post = (action, body, headers = {}) => request(action, {
    method: 'POST', body,
    headers: {
      'content-type': typeof body === 'string' ? 'application/json' : 'image/png',
      'x-self-request': '1', ...(options.cloud ? { origin } : {}), ...headers,
    },
  });
  return { request, post, calls, origin };
}

async function checkPng(response) {
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  return PNG.sync.read(Buffer.from(await response.arrayBuffer()));
}

test('save, search, preview, full PNG and confirmed operator clear use the same board', async t => {
  const { request, post } = await serve(t);
  const image = PNG.sync.read(photoMask());
  for (let i = 0; i < image.data.length; i += 4) if (image.data[i] === 0) image.data[i + 3] = 0;
  const response = await post('save', PNG.sync.write(image), { 'x-self-name': encodeURIComponent('  입학식 💙 ') });
  assert.equal(response.status, 201);
  const saved = await response.json();
  assert.equal(saved.name, '입학식 💙');
  assert.deepEqual(await (await request('list&q=' + encodeURIComponent('입학') + '&page=0')).json(),
    { frames: [saved], more: false });
  assert.deepEqual((await (await request('list&page=1')).json()).frames, []);
  const thumb = await checkPng(await request('thumb&id=' + saved.id));
  const original = await checkPng(await request('frame&id=' + saved.id));
  assert.deepEqual([thumb.width, thumb.height, original.width, original.height], [287, 432, 1148, 1728]);
  assert.equal((await post('clear', JSON.stringify({ password }))).status, 403);
  assert.equal((await post('clear', JSON.stringify({ confirm: 'CLEAR_SELF_FRAMES', password: 'wrong' }))).status, 403);
  assert.deepEqual(await (await post('clear', clear)).json(), { count: 1 });
  assert.equal((await request('frame&id=' + saved.id)).status, 404);
  assert.equal((await request('thumb&id=invalid')).status, 404);
});

test('cloud moderation binds a short-lived signature to the exact action and target', async t => {
  const verifier = createHash('sha256').update(password).digest();
  const calls = [];
  const { request, post } = await serve(t, { cloud:true, hash:true, password:verifier.toString('hex'),
    store:{ clear: async id => { calls.push(id);return 1; } } });
  const { time, signed } = await (await request('admin-time')).json();
  assert.equal(signed,true);
  const onlyId = 'b19f256e-cf4c-491d-952b-a01474b0d409';
  const confirm = 'DELETE_ONE_FRAME';
  const signature = createHmac('sha256',verifier).update(JSON.stringify([confirm,onlyId,time])).digest('hex');
  for (const invalid of [{confirm,signature,time}, {confirm:'CLEAR_SELF_FRAMES',signature,time},
    {confirm,signature,time,onlyId:onlyId.replace('b','a')},{confirm,onlyId,password}]) {
    assert.equal((await post('clear',JSON.stringify(invalid))).status,403);
  }
  assert.equal((await post('clear',JSON.stringify({confirm,signature,time,onlyId}))).status,200);
  assert.deepEqual(calls,[onlyId]);
});

test('cloud GET permits the kiosk to read public images, writes require same-origin intent', async t => {
  const { request, post, origin } = await serve(t, { cloud: true, key, dailyLimit: 1 });
  const foreign = { origin: 'https://unrelated.example' };
  const config = await request('config', { headers: foreign });
  assert.deepEqual(await config.json(), { studioUrl: origin + '/self/', ai: true });
  const list = await request('list', { headers: foreign });
  assert.equal(list.status, 200);
  assert.equal(list.headers.get('access-control-allow-origin'), '*');
  assert.equal(list.headers.get('cache-control'), 'no-store');
  for (const headers of [foreign, { origin: '' }, { 'x-self-request': '' }]) {
    const denied = await post('clear', clear, headers);
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
  }
  const preflight = await request('save', { method: 'OPTIONS', headers: foreign });
  assert.equal(preflight.headers.get('access-control-allow-origin'), null);
  assert.equal((await post('clear', clear)).status, 200);
});

test('invalid requests are rejected before storage, and a linked kiosk cannot create a second local board', async t => {
  const { post } = await serve(t);
  assert.equal((await post('save', 'no image')).status, 415);
  assert.equal((await post('save', png, { 'x-self-name': 'bad%' })).status, 400);
  assert.equal((await post('save', png, { 'x-self-name': 'wrong-size' })).status, 400);
  assert.equal((await post('clear', '{')).status, 400);
  assert.equal((await post('clear', 'x'.repeat(2049))).status, 413);
  const disabled = await serve(t, { cloud: true, password: '' });
  assert.equal((await disabled.post('save', png)).status, 503);
  assert.equal((await disabled.post('clear', clear)).status, 403);
  assert.throws(() => studioAddress('http://studio.example'), /SELF_STUDIO_URL_INVALID/);
  const studioUrl = studioAddress('https://studio.example/elsewhere');
  assert.equal(studioUrl, 'https://studio.example/self/');
  const linked = await serve(t, { studioUrl });
  assert.deepEqual(await (await linked.request('config')).json(), { studioUrl, ai: false });
  assert.equal((await linked.request('list')).status, 503);
  assert.equal((await linked.post('clear', clear)).status, 503);
});

test('AI checks consent and prompt before reserving cloud quota and generating a four-window mask', async t => {
  const reservations = [];
  const { post, calls } = await serve(t, {
    cloud: true, key, dailyLimit: 1,
    reserve: async (day, limit) => {
      reservations.push({ day, limit });
      if (reservations.length > limit) throw new Error('SELF_AI_LIMIT');
    },
  });
  assert.equal((await post('ai&kind=frame', png, { ...consent, 'x-self-consent': '' })).status, 400);
  assert.equal((await post('ai&kind=frame', png, { ...consent, 'x-self-prompt': 'a'.repeat(401) })).status, 400);
  assert.equal((await post('ai&kind=other', png, consent)).status, 400);
  assert.equal(reservations.length, 0);
  const image = await checkPng(await post('ai&kind=frame', png, consent));
  assert.equal(image.width, 1);
  assert.match(reservations[0].day, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(reservations[0].limit, 1);
  assert.equal(calls[0].prompt, '파란 하늘');
  assert.equal(calls[0].kind, 'frame');
  assert.ok(calls[0].image.equals(png));
  const mask = PNG.sync.read(calls[0].mask);
  assert.deepEqual([mask.width, mask.height], [1148, 1728]);
  const pixel = (x, y) => mask.data[4 * (y * mask.width + x)];
  for (const x of [40, 592]) {
    for (const y of [36, 632]) {
      assert.equal(pixel(x, y), 0);
      assert.equal(pixel(x - 1, y), 255);
    }
  }
  assert.equal((await post('ai&kind=image', png, consent)).status, 429);
  assert.equal(calls.length, 1);
});

test('local AI is opt-in, honors its daily limit and hides provider details on failure', async t => {
  const off = await serve(t, { key });
  assert.equal((await off.post('ai&kind=image', png, consent)).status, 503);
  const local = await serve(t, { key, dailyLimit: 1 });
  await checkPng(await local.post('ai&kind=image', png, consent));
  assert.equal(local.calls[0].mask, undefined);
  assert.equal((await local.post('ai&kind=image', png, consent)).status, 429);
  assert.equal(local.calls.length, 1);
  const error = await serve(t, { key, dailyLimit: 1, generate: async () => { throw new Error('private upstream details'); } });
  const failure = await error.post('ai&kind=image', png, consent);
  assert.equal(failure.status, 503);
  assert.doesNotMatch(await failure.text(), /private upstream details/);
});
