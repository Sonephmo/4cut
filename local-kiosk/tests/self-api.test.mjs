import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createHash, createHmac } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { PNG } from '../fal-runtime.bundle.mjs';
import { createSelfApi, naverConfig, photoMask, studioAddress } from '../self-api.mjs';
import { FrameStore } from '../self-frames.mjs';
import { boothPrompts } from '../booth-prompts.mjs';

const password = 'test-board-only';
const key = 'test-generator-only';
const aiHeaders = { 'x-self-prompt': encodeURIComponent('  파란 하늘  ') };
const png = PNG.sync.write({ width: 1, height: 1, data: Buffer.from([0, 0, 255, 255]) });
const clear = JSON.stringify({ password, confirm: 'CLEAR_SELF_FRAMES' });

function packImages(...images) {
  return Buffer.concat(images.flatMap(image => {
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32BE(image.length);
    return [prefix, image];
  }));
}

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

test('web booth permits only preset transforms from the production origin and never opens studio writes', async t => {
  const origin = 'https://haesol-4cut.vercel.app';
  const foreign = 'https://unrelated.example';
  const { request, post, calls } = await serve(t, { cloud:true, key, dailyLimit:3 });
  const action = 'booth&style=forest';
  const preflight = url => request(action, { method:'OPTIONS', headers:{ origin:url, 'access-control-request-method':'POST' } });
  const allowed = await preflight(origin);
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), origin);
  assert.equal(allowed.headers.get('access-control-allow-methods'), 'POST');
  assert.match(allowed.headers.get('access-control-allow-headers'), /X-Self-Request/);
  const blocked = await preflight(foreign);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.get('access-control-allow-origin'), null);
  for (const other of ['ai&kind=image','save','clear','naver','naver-photo'])
    assert.equal((await post(other, png, { origin })).status, 403);
  assert.equal((await post(action, png, { origin:foreign })).status, 403);
  assert.equal((await post(action, png, { origin,'x-self-request':'' })).status, 403);
  assert.equal((await post(action, png, { origin,...aiHeaders })).status, 400);
  assert.equal((await post(action, png, { origin,'content-type':'application/octet-stream' })).status, 415);
  for (const style of ['', 'constructor', 'unknown', 'forest&style=animal', 'animal&kind=frame'])
    assert.equal((await post('booth&style=' + style, png, { origin })).status, 400);
  assert.equal((await post(action, Buffer.from('invalid'), {origin})).status, 400);
  assert.equal(calls.length, 0);
  for (const style of ['forest', 'human', 'animal']) {
    const response = await post('booth&style=' + style, png, { origin });
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
    await checkPng(response);
    assert.deepEqual(calls.at(-1), { booth:true, key, prompt:boothPrompts[style], image:png, kind:'image', mask:undefined });
  }
  assert.equal(new Set(calls.map(call => call.prompt)).size, 3);
  assert.equal((await post('ai&kind=image', png, aiHeaders)).status, 429);
  assert.equal(calls.length, 3);
});

test('booth transformations require the shared studio key and respect its unlimited setting', async t => {
  const origin = 'https://haesol-4cut.vercel.app';
  const action = 'booth&style=human';
  const off = await serve(t, { cloud:true, dailyLimit:'unlimited' });
  const result = await off.post(action, png, { origin });
  assert.equal(result.status, 503);
  assert.equal(result.headers.get('access-control-allow-origin'), origin);
  const on = await serve(t, { cloud:true, key, dailyLimit:'unlimited', reserve:() => assert.fail('unlimited') });
  await checkPng(await on.post(action, png, { origin }));
  assert.equal(on.calls.length, 1);
});

test('AI checks request intent and prompt before reserving cloud quota and generating a four-window mask', async t => {
  const reservations = [];
  const { post, calls } = await serve(t, {
    cloud: true, key, dailyLimit: '1',
    reserve: async (day, limit) => {
      reservations.push({ day, limit });
      if (reservations.length > limit) throw new Error('SELF_AI_LIMIT');
    },
  });
  assert.equal((await post('ai&kind=frame', png, { ...aiHeaders, 'x-self-request': '' })).status, 403);
  assert.equal((await post('ai&kind=frame', png, { ...aiHeaders, 'x-self-prompt': 'a'.repeat(401) })).status, 400);
  assert.equal((await post('ai&kind=other', png, aiHeaders)).status, 400);
  assert.equal(reservations.length, 0);
  const image = await checkPng(await post('ai&kind=frame', png, aiHeaders));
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
  assert.equal((await post('ai&kind=image', png, aiHeaders)).status, 429);
  assert.equal(calls.length, 1);
});

test('AI accepts ordered PNG references for images and frames with one quota charge per edit', async t => {
  const { post, calls } = await serve(t, { cloud: true, key, dailyLimit: 2 });
  const prompt = '[원본]에 [참고 2] 색과 [참고 1] 모양을 쓰고 [참고 2]도 넣어 줘';
  const headers = { ...aiHeaders, 'content-type': 'application/octet-stream', 'x-self-prompt': encodeURIComponent(prompt) };
  const red = PNG.sync.write({ width: 1, height: 1, data: Buffer.from([255, 0, 0, 255]) });
  const body = packImages(png, red, png);
  assert.equal((await post('save', body, headers)).status, 415);
  assert.equal((await post('ai&kind=image', body, { ...headers, 'x-self-prompt': '   ' })).status, 400);
  await checkPng(await post('ai&kind=image', body, headers));
  assert.deepEqual(calls[0], { kind: 'image', image: png, mask: undefined, key, prompt, references: [red, png] });

  const references = [red, png, red, png, red];
  await checkPng(await post('ai&kind=frame', packImages(photoMask(), ...references), headers));
  assert.deepEqual(calls[1], { kind: 'frame', image: photoMask(), mask: photoMask(), key, prompt, references });
  assert.equal((await post('ai&kind=image', body, headers)).status, 429);
  assert.equal(calls.length, 2);
});

test('malformed, excessive or oversized PNG packages are rejected before quota reservation', async t => {
  let reservations = 0;
  const { post, calls } = await serve(t, { cloud: true, key, dailyLimit: 1, reserve: () => reservations++ });
  const headers = { ...aiHeaders, 'content-type': 'application/octet-stream' };
  const valid = packImages(png, png);
  const tooWide = PNG.sync.write({ width: 1025, height: 1, data: Buffer.alloc(1025 * 4) });
  for (const body of [
    Buffer.alloc(0), png, packImages(png), packImages(png, Buffer.alloc(0)),
    valid.subarray(0, -1), Buffer.concat([valid, Buffer.alloc(3)]),
    Buffer.concat([valid, Buffer.alloc(4, 255)]), packImages(...Array(7).fill(png)),
    packImages(Buffer.alloc(100), png), packImages(png, png.subarray(0, -1)), packImages(png, tooWide),
  ]) {
    assert.equal((await post('ai&kind=image', body, headers)).status, 400);
  }
  assert.equal((await post('ai&kind=image', Buffer.alloc(4_350_001), headers)).status, 413);
  assert.equal(reservations, 0);
  assert.equal(calls.length, 0);
});

test('unlimited skips only daily reservations and still requires a prompt and enforces rate limits', async t => {
  const { request, post, calls } = await serve(t, {
    cloud:true, key, dailyLimit:'unlimited', reserve:async()=>assert.fail('Unexpected daily reservation'),
  });
  assert.equal((await (await request('config')).json()).ai, true);
  assert.equal((await post('ai&kind=image', png)).status, 400);
  for (let i=0; i<10; i++) await checkPng(await post('ai&kind=image', png, aiHeaders));
  assert.equal((await post('ai&kind=image', png, aiHeaders)).status, 429);
  assert.equal(calls.length, 10);
});

test('missing key or malformed limit never enables unlimited use', async t => {
  for (const options of [{dailyLimit:'unlimited'}, {key,dailyLimit:'Unlimited'}, {key,dailyLimit:'0'},
    {key,dailyLimit:'-1'}, {key,dailyLimit:'Infinity'}, {key:' ',dailyLimit:'unlimited'}]) {
    const { request, post, calls } = await serve(t,options);
    assert.equal((await (await request('config')).json()).ai, false);
    assert.equal((await post('ai&kind=image',png,aiHeaders)).status,503);
    assert.equal(calls.length,0);
  }
});

test('local AI is opt-in, honors its daily limit and hides provider details on failure', async t => {
  const off = await serve(t, { key });
  assert.equal((await off.post('ai&kind=image', png, aiHeaders)).status, 503);
  const local = await serve(t, { key, dailyLimit: 1 });
  await checkPng(await local.post('ai&kind=image', png, aiHeaders));
  assert.equal(local.calls[0].mask, undefined);
  assert.equal((await local.post('ai&kind=image', png, aiHeaders)).status, 429);
  assert.equal(local.calls.length, 1);
  const error = await serve(t, { key, dailyLimit: 1, generate: async () => { throw new Error('private upstream details'); } });
  const failure = await error.post('ai&kind=image', png, aiHeaders);
  assert.equal(failure.status, 503);
  assert.doesNotMatch(await failure.text(), /private upstream details/);
});

const naverQuery = JSON.stringify({ query: '하츠투하츠 이안', page: 1 });
const naverItem = {
  title: '이안 &amp; 멤버들', link: 'https://photos.example/a.jpg?album=1&n=2',
  thumbnail: 'https://search.pstatic.net/common/?src=example',
};
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

async function naverStudio(t, env = {}, { fetchImpl, getPhoto } = {}) {
  const queries = [], photos = [];
  const config = naverConfig({
    SELF_NAVER_CLIENT_ID: ' test-naver-id ', SELF_NAVER_CLIENT_SECRET: ' test-naver-secret ', ...env,
  });
  const server = await serve(t, {
    cloud: true,
    naver: { ...config, fetchImpl: async (url, init) => {
      queries.push(url.pathname);
      if (fetchImpl) return fetchImpl(url, init);
      return Response.json(url.pathname.endsWith('/adult') ? { adult: '0' } : { total: 1, items: [naverItem] });
    } },
    getPhoto: async link => {
      photos.push(link);
      return getPhoto ? getPhoto(link) : { bytes: jpeg, type: 'image/jpeg' };
    },
  });
  return { ...server, queries, photos };
}

async function naverJson(response, status = 200) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.text();
  assert.doesNotMatch(body, /test-naver-|private upstream details/);
  const parsed = JSON.parse(body);
  if (status !== 200) assert.match(parsed.error, /[가-힣]/);
  return parsed;
}

test('Naver configuration requires both server credentials and explicit import opt-in', async t => {
  assert.deepEqual(naverConfig({ SELF_NAVER_CLIENT_ID: ' id ', SELF_NAVER_CLIENT_SECRET: ' key ',
    SELF_NAVER_IMPORT: 'true' }), { clientId: 'id', clientSecret: 'key', allowImport: false });
  const off = await naverStudio(t, { SELF_NAVER_CLIENT_SECRET: ' ', SELF_NAVER_IMPORT: '1' });
  assert.deepEqual(await naverJson(await off.request('config')), { studioUrl: off.origin + '/self/', ai: false });
  await naverJson(await off.post('naver', naverQuery), 503);
  await naverJson(await off.post('naver-photo', '{}'), 503);
  assert.deepEqual(off.queries, []);
  assert.deepEqual(off.photos, []);
});

test('view mode strips tickets and rejects even a valid ticket issued by the import-enabled studio', async t => {
  const view = await naverStudio(t);
  assert.equal((await naverJson(await view.request('config'))).naver, 'view');
  assert.deepEqual(await naverJson(await view.post('naver', naverQuery)), { items: [naverItem], more: false });
  const enabled = await naverStudio(t, { SELF_NAVER_IMPORT: '1' });
  const { items: [item] } = await naverJson(await enabled.post('naver', naverQuery));
  assert.ok(item.ticket);
  await naverJson(await view.post('naver-photo', JSON.stringify(item)), 403);
  assert.deepEqual(view.photos, []);
});

test('Naver photo import binds the original URL and returns private uncached bytes with their own MIME', async t => {
  const { request, post, photos } = await naverStudio(t, { SELF_NAVER_IMPORT: '1' });
  assert.equal((await naverJson(await request('config'))).naver, 'import');
  const { items: [{ link, ticket }] } = await naverJson(await post('naver', naverQuery));
  for (const invalid of [{ link }, { link, ticket: 'invalid' }, { link: link + '&x=1', ticket }]) {
    await naverJson(await post('naver-photo', JSON.stringify(invalid)), 403);
  }
  const response = await post('naver-photo', JSON.stringify({ link, ticket }));
  assert.deepEqual(photos, [naverItem.link]);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('content-type'), 'image/jpeg');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), jpeg);
});

test('HTTP search links keep their original signature and only fetch over HTTPS, without fallback', async t => {
  const link = 'http://imgnews.naver.net/image/test.jpg?type=w680&src=abc%2Fdef';
  const secure = link.replace('http:', 'https:');
  const { post, photos } = await naverStudio(t, { SELF_NAVER_IMPORT: '1' }, {
    fetchImpl: async url => Response.json(url.pathname.endsWith('/adult') ? { adult:'0' } :
      { total:1, items:[{...naverItem, link}] }),
    getPhoto: async () => { throw new Error('PHOTO_UNAVAILABLE'); },
  });
  const { items:[item] } = await naverJson(await post('naver', naverQuery));
  assert.equal(item.link, link);
  assert.ok(item.ticket);
  await naverJson(await post('naver-photo', JSON.stringify({...item, link:secure})), 403);
  assert.deepEqual(photos, []);
  await naverJson(await post('naver-photo', JSON.stringify(item)), 502);
  assert.deepEqual(photos, [secure]);
});

test('Naver endpoints reject cross-origin, missing intent, oversized and malformed requests before network use', async t => {
  const { request, post, queries, photos } = await naverStudio(t, { SELF_NAVER_IMPORT: '1' });
  for (const action of ['naver', 'naver-photo']) {
    await naverJson(await request(action), 404);
    for (const headers of [{ origin: 'https://other.example' }, { origin: '' }, { 'x-self-request': '' }]) {
      await naverJson(await post(action, naverQuery, headers), 403);
    }
    await naverJson(await post(action, png), 415);
    await naverJson(await post(action, 'x'.repeat(action === 'naver' ? 1025 : 12289)), 413);
    for (const body of ['{', 'null', '[]']) await naverJson(await post(action, body), 400);
  }
  await naverJson(await post('naver', '{"query":" "}'), 400);
  assert.deepEqual(queries, []);
  assert.deepEqual(photos, []);
});

test('Naver limits searches and photo imports independently before upstream calls', async t => {
  const { post, queries, photos } = await naverStudio(t, { SELF_NAVER_IMPORT: '1' });
  const { items: [item] } = await naverJson(await post('naver', naverQuery));
  for (let i = 1; i < 20; i++) await naverJson(await post('naver', naverQuery));
  await naverJson(await post('naver', naverQuery), 429);
  assert.equal(queries.length, 40);
  const body = JSON.stringify({ link: item.link, ticket: item.ticket });
  for (let i = 0; i < 12; i++) assert.equal((await post('naver-photo', body)).status, 200);
  await naverJson(await post('naver-photo', body), 429);
  assert.equal(photos.length, 12);
});

test('Naver and image reader errors expose only translated failure messages', async t => {
  const replies = [Response.json({ adult: '1' }), new Response('', { status: 429 }),
    new Response('', { status: 403 }), new DOMException('test-naver-secret', 'TimeoutError'),
    new Error('private upstream details')];
  const search = await naverStudio(t, {}, { fetchImpl() {
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply;
  } });
  for (const status of [400, 429, 503, 504, 502]) await naverJson(await search.post('naver', naverQuery), status);
  const failures = ['PHOTO_SIZE', 'PHOTO_FORMAT', 'PHOTO_UNAVAILABLE', 'private upstream details'];
  const enabled = await naverStudio(t, { SELF_NAVER_IMPORT: '1' }, { getPhoto() { throw new Error(failures.shift()); } });
  const { items: [item] } = await naverJson(await enabled.post('naver', naverQuery));
  for (const status of [413, 415, 502, 503]) await naverJson(await enabled.post('naver-photo', JSON.stringify(item)), status);
});
