import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { BlobPreconditionFailedError } from '@vercel/blob';
import { PNG } from '../fal-runtime.bundle.mjs';
import { FrameStore } from '../self-frames.mjs';
import { BlobFrameStore } from '../self-blob.mjs';

const slots = [[10, 9, 129, 140], [148, 9, 129, 140], [10, 158, 129, 139], [148, 158, 129, 139]];
function image({ blocked = -1, color = 255 } = {}) {
  const width = 1148, height = 1728;
  const data = Buffer.alloc(width * height * 4, 255);
  data[0] = color;
  for (const [index, [x, y, w, h]] of slots.entries()) {
    for (let row = y * 4; row < (y + h) * 4; row++) {
      data.fill(0, (row * width + x * 4) * 4, (row * width + (x + w) * 4) * 4);
    }
    if (blocked === index) {
      for (let row = y * 4; row < (y + h) * 4; row++) {
        data.fill(255, (row * width + x * 4) * 4, (row * width + (x + w) * 4) * 4);
      }
    }
  }
  return PNG.sync.write({ width, height, data }, { filterType: 0, deflateLevel: 1 });
}
const frame = image();

async function setup(t, options) {
  const tmp = await fs.mkdtempDisposable(path.join(os.tmpdir(), 'haesol-frame-'));
  const store = new FrameStore(tmp.path, options);
  t.after(async () => { await store.close(); await tmp.remove(); });
  return { store, root: tmp.path, dir: path.join(tmp.path, 'self-frames') };
}

test('board records and their clean pixels survive restarts without an expiration date', async t => {
  const { store, root } = await setup(t);
  const { id, name } = await store.save(frame, '  해솔\u0000 \n  졸업식 🌱  ');
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f-]{27}$/);
  assert.equal(name, '해솔 졸업식 🌱');
  await store.close();
  const future = Date.now() + 365 * 24 * 60 * 60 * 1000;
  t.mock.method(Date, 'now', () => future);
  const reopened = new FrameStore(root);
  assert.deepEqual(await reopened.list(), { frames: [{ id, name }], more: false });
  const full = PNG.sync.read(await reopened.lookup(id));
  assert.deepEqual([full.width, full.height], [1148, 1728]);
  assert.ok(full.data.equals(PNG.sync.read(frame).data));
  const thumb = PNG.sync.read(await reopened.lookup(id, true));
  assert.deepEqual([thumb.width, thumb.height], [287, 432]);
  assert.equal(thumb.data[3], 255);
  for (const [x, y] of slots) assert.equal(thumb.data[(y * 287 + x) * 4 + 3], 0);
  await reopened.close();
});

test('newest first with 12 per page and case-insensitive name search', async t => {
  const { store } = await setup(t);
  const items = await Promise.all(Array.from({ length: 13 }, (_, i) => store.save(frame, 'Haesol 이름 ' + i)));
  assert.equal(new Set(items.map(item => item.id)).size, 13);
  items.reverse();
  assert.deepEqual(await store.list('', 0), { frames: items.slice(0, 12), more: true });
  assert.deepEqual(await store.list('  HAESOL   이름 ', 1), { frames: items.slice(12), more: false });
  assert.deepEqual(await store.list('이름 12'), { frames: items.slice(0, 1), more: false });
  assert.deepEqual(await store.list('없는 이름'), { frames: [], more: false });
});

test('decorations inside all four windows survive printing and thumbnail generation', async t => {
  const { store } = await setup(t);
  const sheet = PNG.sync.read(frame);
  for (const [x, y] of slots) {
    for (let row = y*4; row < y*4+120; row++) {
      const offset = (row*sheet.width + x*4)*4;
      sheet.data.fill(Buffer.from([40, 80, 220, 192]), offset, offset + 120*4);
    }
  }
  const { id } = await store.save(PNG.sync.write(sheet), '사진 위 스티커');
  for (const thumbnail of [false,true]) {
    const result = PNG.sync.read(await store.lookup(id,thumbnail));
    const scale = thumbnail ? 1 : 4;
    for (const [x,y] of slots) {
      const i = (y*result.width+x)*scale*4;
      assert.deepEqual([...result.data.subarray(i, i+4)], [40,80,220,192]);
      assert.equal(result.data[i+60*scale*4+3], 0);
    }
  }
});

test('invalid names, invalid PNGs and fully covered photo openings are rejected', async t => {
  const { store } = await setup(t);
  const damaged = Buffer.from(frame);
  damaged[damaged.length - 1] ^= 1;
  const wrong = PNG.sync.write({ width: 1, height: 1, data: Buffer.alloc(4) });
  for (const title of [null, 1, '\u0000  \n<>', '🌱'.repeat(31)]) {
    await assert.rejects(store.save(frame, title), /SELF_FRAME_NAME_INVALID/);
  }
  for (const bad of [null, 'not a buffer', Buffer.alloc(8 * 1024 * 1024 + 1), damaged, wrong, frame.subarray(0, 40)]) {
    await assert.rejects(store.save(bad, 'test'), /SELF_FRAME_INVALID/);
  }
  for (const blocked of slots.keys()) await assert.rejects(store.save(image({ blocked }), 'test'), /SELF_FRAME_INVALID/);
  assert.deepEqual(await store.list(), { frames: [], more: false });
  assert.equal((await store.save(frame, '🌱'.repeat(30))).name, '🌱'.repeat(30));
});

test('failed writes are invisible and damaged images or invalid ids cannot be retrieved', async t => {
  const { store, dir } = await setup(t);
  const failure = t.mock.method(fs, 'rename', async () => { throw new Error('test write failure'); });
  await assert.rejects(store.save(frame, 'broken'), /test write failure/);
  failure.mock.restore();
  assert.deepEqual(await fs.readdir(dir), []);
  const { id } = await store.save(frame, 'test');
  for (const input of [undefined, null, '../' + id, id + '.png', id.slice(1)]) {
    assert.equal(await store.lookup(input), null);
  }
  await fs.writeFile(path.join(dir, 'frame-' + id, 'frame.png'), 'broken');
  assert.equal(await store.lookup(id), null);
  assert.ok(await store.lookup(id, true));
});

test('operator clears are serialized with uploads and preserve unrelated files', async t => {
  const { store, root, dir } = await setup(t);
  const existing = await store.save(frame, 'before');
  await fs.writeFile(path.join(dir, 'unrelated.png'), 'keep');
  const note = path.join(dir, 'frame-' + existing.id, 'note.txt');
  await fs.writeFile(note, 'keep');
  const [first, removed, last] = await Promise.all([
    store.save(frame, 'first'), store.clear(), store.save(frame, 'last'),
  ]);
  assert.equal(removed, 2);
  assert.equal(await store.lookup(first.id), null);
  assert.equal(await store.lookup(existing.id, true), null);
  assert.equal(await fs.readFile(note, 'utf8'), 'keep');
  assert.equal(await fs.readFile(path.join(dir, 'unrelated.png'), 'utf8'), 'keep');
  const restarted = new FrameStore(root);
  assert.deepEqual(await restarted.list(), { frames: [last], more: false });
  assert.equal(await restarted.clear(), 1);
  assert.equal(await restarted.clear(), 0);
  await restarted.close();
});

test('storage limits reject concurrent excess and clear releases occupied space', async t => {
  const { store } = await setup(t, { maxFrames: 1 });
  const [a, b] = await Promise.allSettled([store.save(frame, 'one'), store.save(frame, 'two')]);
  assert.equal(a.status, 'fulfilled');
  assert.match(b.reason.message, /SELF_FRAME_FULL/);
  assert.equal(await store.clear(), 1);
  assert.ok(await store.save(frame, 'new'));
  const tiny = await setup(t, { maxBytes: 1 });
  await assert.rejects(tiny.store.save(frame, 'too big'), /SELF_FRAME_FULL/);
});

function memoryBlobs() {
  const token = 'fake-private-store';
  const objects = new Map();
  let version = 0;
  const provider = {
    async get(key, options) {
      assert.equal(options.token, token);
      assert.equal(options.access, 'private');
      assert.equal(options.useCache, false);
      const item = objects.get(key);
      if (!item) return null;
      return { statusCode: 200, blob: { etag: item.etag, size: item.bytes.length }, stream: new Response(item.bytes).body };
    },
    async put(key, value, options) {
      assert.equal(options.token, token);
      assert.equal(options.access, 'private');
      assert.equal(options.addRandomSuffix, false);
      assert.ok(key.startsWith('self-frames/'));
      const previous = objects.get(key);
      if (options.ifMatch ? previous?.etag !== options.ifMatch : previous) throw new BlobPreconditionFailedError();
      objects.set(key, { etag: String(++version), bytes: Buffer.from(value) });
    },
    async del(keys, options) {
      assert.equal(options.token, token);
      for (const key of keys) {
        assert.match(key, /^self-frames\/[a-f0-9-]{36}\/(frame|thumb)\.png$/);
        objects.delete(key);
      }
    },
  };
  const create = overrides => new BlobFrameStore({ token, provider, ...overrides });
  return { provider, objects, create };
}

test('deleting a single frame preserves its namesake across local and cloud restarts', async t => {
  const { store, root } = await setup(t);
  const { create } = memoryBlobs();
  for (const [board, reopen] of [[store, () => new FrameStore(root)], [create(), create]]) {
    const keep = await board.save(frame, '같은 이름');
    const remove = await board.save(frame, '같은 이름');
    for (const invalid of [null, '', false, '../' + remove.id]) assert.equal(await board.clear(invalid), 0);
    assert.equal(await board.clear(remove.id), 1);
    assert.equal(await board.clear(remove.id), 0);
    const restarted = reopen();
    assert.deepEqual(await restarted.list(), { frames: [keep], more: false });
    for (const thumbnail of [true, false]) {
      assert.equal(await restarted.lookup(remove.id, thumbnail), null);
      assert.ok(await restarted.lookup(keep.id, thumbnail));
    }
    assert.equal(await restarted.clear(), 1);
    await restarted.close();
  }
});

test('single-item moderation does not delete unrelated pending cloud objects', async t => {
  const { objects, create, provider } = memoryBlobs();
  const board = create();
  const a = await board.save(frame, 'A');
  const b = await board.save(frame, 'B');
  const failed = t.mock.method(provider, 'del', async () => { throw new Error('timeout'); });
  await assert.rejects(board.clear(a.id), /SELF_FRAME_STORAGE_UNAVAILABLE/);
  failed.mock.restore();
  assert.equal(await board.clear(b.id), 1);
  assert.deepEqual([...objects.keys()].filter(key => key.endsWith('.png')).sort(),
    ['frame', 'thumb'].map(kind => `self-frames/${a.id}/${kind}.png`));
  assert.equal(await create().clear(a.id), 0);
  assert.equal(objects.size, 1);
});

test('private blob board shares validation, preserves concurrent writes and never exposes object URLs', async () => {
  const { objects, create } = memoryBlobs();
  const a = create(), b = create();
  await assert.rejects(a.save(image({ blocked: 1 }), 'bad'), /SELF_FRAME_INVALID/);
  await assert.rejects(b.save(frame, ' '), /SELF_FRAME_NAME_INVALID/);
  await assert.rejects(create({ token: '' }).list(), /SELF_FRAME_STORAGE_UNAVAILABLE/);
  assert.equal(objects.size, 0);
  const saved = await Promise.all([a.save(frame, ' 하나 '), b.save(frame, '둘')]);
  assert.equal(objects.size, 5);
  assert.deepEqual(await b.list('하나'), { frames: [saved[0]], more: false });
  assert.deepEqual(await a.list('둘'), { frames: [saved[1]], more: false });
  assert.equal(PNG.sync.read(await b.lookup(saved[0].id)).width, 1148);
  assert.equal(PNG.sync.read(await a.lookup(saved[1].id, true)).height, 432);
  assert.equal(await a.lookup('../board.json'), null);
  await assert.rejects(create({ maxFrames: 2 }).save(frame, '셋'), /SELF_FRAME_FULL/);
  assert.equal(objects.size, 5);
  objects.set('other/photo.png', { bytes: frame });
  assert.equal(await b.clear(), 2);
  assert.equal(await a.lookup(saved[0].id), null);
  assert.equal(await a.clear(), 0);
  assert.deepEqual([...objects.keys()].sort(), ['other/photo.png', 'self-frames/board.json']);
});

test('blob upload failure stays unpublished and an interrupted clear can be retried', async t => {
  const { objects, create, provider } = memoryBlobs();
  const board = create();
  const broken = t.mock.method(provider, 'put', async () => { throw new Error('private storage error'); });
  await assert.rejects(board.save(frame, 'failed'), { message: 'SELF_FRAME_STORAGE_UNAVAILABLE' });
  broken.mock.restore();
  assert.equal(objects.size, 0);
  const item = await board.save(frame, 'ok');
  const interrupted = t.mock.method(provider, 'del', async () => { throw new Error('timeout'); });
  await assert.rejects(board.clear(), /SELF_FRAME_STORAGE_UNAVAILABLE/);
  interrupted.mock.restore();
  assert.equal(await create().lookup(item.id), null);
  assert.equal(objects.size, 3);
  assert.equal(await create().clear(), 0);
  assert.equal(objects.size, 1);
});
