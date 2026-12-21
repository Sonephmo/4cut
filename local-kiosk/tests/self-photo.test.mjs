import test from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { fetchPublicPhoto } from '../self-photo.mjs';

const link = 'https://photos.example.org/a.png?id=3';
const jpeg = readFileSync(new URL('fixture.jpg', import.meta.url));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const lossless = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64');

function mockSource(t) {
  const state = {
    addresses:['93.184.216.34'], results:[], headers:{ 'content-type':'image/png' },
    status:200, chunks:[png],
  };
  state.dns = t.mock.method(dns, 'resolve4', (host, done) => {
    queueMicrotask(() => done(null, state.addresses));
  });
  state.get = t.mock.method(https, 'get', (url, options, receive) => {
    const request = new EventEmitter();
    options.lookup(url.hostname, options, (error, address, family) => {
      if (error || state.error) return request.emit('error', error || state.error);
      state.results.push({ address, family });
      const response = Readable.from(state.chunks);
      response.statusCode = state.status;
      response.headers = state.headers;
      state.response = response;
      receive(response);
    });
    return request;
  });
  return state;
}

test('pins a public A record for TLS, sends no secrets, returns only the supported raster and type', async t => {
  const mock = mockSource(t);
  for (const [bytes,type] of [[png,'image/png'],[jpeg,'image/jpeg'],[webp,'image/webp'],[lossless,'image/webp']]) {
    mock.headers['content-type'] = type + '; charset=binary';
    mock.chunks = [bytes.subarray(0,11), bytes.subarray(11)];
    assert.deepEqual(await fetchPublicPhoto(link), {bytes,type});
  }
  assert.equal(mock.dns.mock.callCount(), 4);
  assert.equal(mock.dns.mock.calls[0].arguments[0], 'photos.example.org');
  assert.deepEqual(mock.results[0], { address:'93.184.216.34', family:4 });
  const [url, options] = mock.get.mock.calls[0].arguments;
  assert.equal(url.href, link);
  assert.equal(options.agent, false);
  assert.equal(options.family, 4);
  assert.deepEqual(Object.keys(options.headers), ['accept']);
  assert.ok(options.signal instanceof AbortSignal);
});

test('rejects non-HTTPS, custom ports, credentials, single labels and IP literals before lookup', async t => {
  const mock = mockSource(t);
  for (const url of [null, 'invalid', 'file:///tmp/foo', 'http://photos.example.org/x',
    'https://a:b@photos.example.org/', 'https://photos.example.org:8443', 'https://localhost',
    'https://127.1/', 'https://2130706433/', 'https://[::ffff:127.0.0.1]/', 'https://8.8.8.8/']) {
    await assert.rejects(fetchPublicPhoto(url), { message:'PHOTO_UNAVAILABLE' });
  }
  assert.equal(mock.get.mock.callCount(), 0);
});

test('refuses internal, special, metadata, empty and mixed DNS answers without making a connection', async t => {
  const mock = mockSource(t);
  for (const answer of ['0.0.0.1','10.0.0.1','100.64.0.1','127.0.0.1','168.63.129.16','169.254.169.254',
    '172.31.255.255','192.0.0.8','192.168.0.1','198.18.0.1','203.0.113.5','224.0.0.1','255.255.255.255',
    '::1',[],['93.184.216.34','127.0.0.1']]) {
    mock.addresses = [answer].flat();
    await assert.rejects(fetchPublicPhoto(link), { message:'PHOTO_UNAVAILABLE' });
  }
  assert.deepEqual(mock.results, []);
});

test('does not follow redirects or expose remote errors', async t => {
  const mock = mockSource(t);
  mock.status = 302;
  mock.headers.location = 'https://photos.example.org/other';
  await assert.rejects(fetchPublicPhoto(link), { message:'PHOTO_UNAVAILABLE' });
  assert.equal(mock.get.mock.callCount(), 1);
  assert.ok(mock.response.destroyed);
  mock.error = new Error('sensitive details');
  await assert.rejects(fetchPublicPhoto(link), { message:'PHOTO_UNAVAILABLE' });
});

test('rejects MIME mismatches, animation, broken or truncated headers and encoded bodies', async t => {
  const mock = mockSource(t);
  const animated = Buffer.from(png);
  animated.write('acTL', 37);
  for (const [type, bytes] of [['text/html',png],['image/png',jpeg],['image/png',animated],
    ['image/jpeg',jpeg.subarray(0,64)], ['image/jpeg', Buffer.from('<html>')],
    ['image/webp',webp.subarray(0,20)], ['image/png',png.subarray(0,7)]]) {
    mock.headers['content-type'] = type;
    mock.chunks = [bytes];
    await assert.rejects(fetchPublicPhoto(link), { message:'PHOTO_FORMAT' });
  }
  mock.headers['content-encoding'] = 'gzip';
  mock.chunks = [png];
  await assert.rejects(fetchPublicPhoto(link), { message:'PHOTO_FORMAT' });
});

test('limits declared bytes, streamed bytes, edge length and pixel count', async t => {
  const mock = mockSource(t);
  mock.headers['content-length'] = '4000001';
  await assert.rejects(fetchPublicPhoto(link), { message:'PHOTO_SIZE' });
  delete mock.headers['content-length'];
  mock.chunks = [Buffer.alloc(3_000_000),Buffer.alloc(1_000_001)];
  await assert.rejects(fetchPublicPhoto(link), { message:'PHOTO_SIZE' });
  for (const [width,height] of [[8193,1],[5000,5000]]) {
    const big = Buffer.from(png);
    big.writeUInt32BE(width,16);
    big.writeUInt32BE(height,20);
    mock.chunks = [big];
    await assert.rejects(fetchPublicPhoto(link), { message:'PHOTO_SIZE' });
  }
});
