import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalAi } from '../ai.mjs';
import { atomicJson } from '../store.mjs';
import { createKioskServer } from '../server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../test-output');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8N8AAAAASUVORK5CYII=', 'base64');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function done(ai, uuid, id) {
  for (let n = 0; n < 200; n++) {
    const job = await ai.status(uuid, id);
    if (['DONE', 'FAILED', 'UNCERTAIN'].includes(job.status)) return job;
    await wait(5);
  }
  throw new Error('AI test timeout');
}
function setup(adapter) {
  const dataDir = path.join(root, crypto.randomUUID());
  const ai = new LocalAi(dataDir, { adapter, pollMs: 1, fetchResult: async () => new Response(png, { headers: { 'Content-Type': 'image/png' } }) });
  return { ai, dataDir, uuid: crypto.randomUUID() };
}

test('status readers wait for pending job writes without losing a filesystem error', async () => {
  const { ai, uuid } = setup({});
  const id = 'b'.repeat(64);
  const missing = ai.read(uuid, id);
  const reads = [1, 2, 3, 4].map(async revision => {
    const write = ai.save({ uuid, id, revision });
    const read = ai.read(uuid, id);
    const [, saved] = await Promise.all([write, read]);
    return saved.revision;
  });
  await assert.rejects(missing, { code: 'ENOENT' });
  assert.deepEqual(await Promise.all(reads), [1, 2, 3, 4]);
  assert.equal(ai.jobFiles.size, 0);
});

test('AI uploads binary files once, persists provider request, and serves a local result', async () => {
  let uploads = 0, submissions = 0;
  const { ai, uuid } = setup({
    async upload(file) {
      uploads++; assert.ok(file instanceof File); assert.equal(file.type, 'image/png');
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), png);
      return 'https://fal.media/uploaded.png';
    },
    async submit(input, requestModel) {
      submissions++;
      assert.equal(requestModel, 'google/nano-banana-lite/edit');
      assert.deepEqual(input, { image_urls: ['https://fal.media/uploaded.png'], prompt: 'test prompt',
        num_images: 1, aspect_ratio: 'auto', output_format: 'png', safety_tolerance: '4', limit_generations: true });
      return 'provider-1';
    },
    async status() { return { status: 'COMPLETED' }; },
    async result() { return { images: [{ url: 'https://fal.media/result.png' }] }; },
  });
  const jobs = await Promise.all(Array.from({ length: 6 }, () => ai.start(uuid, png, 'test prompt', 'ac')));
  assert.equal(new Set(jobs.map(j => j.id)).size, 1);
  const result = await done(ai, uuid, jobs[0].id);
  assert.equal(result.status, 'DONE');
  assert.ok(result.imageUrl.startsWith(`/api/sessions/${uuid}/ai/`));
  const stored = await ai.read(uuid, result.id);
  assert.equal(stored.requestId, 'provider-1');
  assert.deepEqual(await fs.readFile(path.join(ai.directory(uuid, result.id), stored.resultFile)), png);
  assert.equal((await ai.start(uuid, png, 'test prompt', 'ac')).status, 'DONE');
  assert.equal(uploads, 1); assert.equal(submissions, 1);
});

test('uncertain paid submission is never automatically resubmitted, including after restart', async () => {
  let submissions = 0;
  const adapter = { upload: async () => 'https://fal.media/input.png', submit: async () => { submissions++; throw new Error('network lost after POST'); } };
  const { ai, dataDir, uuid } = setup(adapter);
  const job = await ai.start(uuid, png, 'prompt', 'chiikawa');
  assert.equal((await done(ai, uuid, job.id)).status, 'UNCERTAIN');
  const restarted = new LocalAi(dataDir, { adapter });
  assert.equal((await restarted.start(uuid, png, 'prompt', 'chiikawa')).status, 'UNCERTAIN');
  assert.equal(submissions, 1);
});

test('a second click during submit does not mark an active request uncertain', async () => {
  let release, started;
  const ready = new Promise(resolve => { started = resolve; });
  const submitted = new Promise(resolve => { release = resolve; });
  const { ai, uuid } = setup({ upload: async () => 'https://fal.media/input.png',
    submit: async () => { started(); return submitted; },
    status: async () => ({ status: 'COMPLETED' }), result: async () => ({ images: [{ url: 'https://fal.media/result.png' }] }) });
  const job = await ai.start(uuid, png, 'prompt', 'ac');
  await ready;
  assert.notEqual((await ai.start(uuid, png, 'prompt', 'ac')).status, 'UNCERTAIN');
  release('active-request');
  assert.equal((await done(ai, uuid, job.id)).status, 'DONE');
});

test('restart resumes a persisted provider request without uploading or generating again', async () => {
  let submits = 0, uploads = 0;
  const { ai, uuid } = setup({ upload: async () => { uploads++; }, submit: async () => { submits++; },
    status: async (id, requestModel) => { assert.equal(id, 'saved-request'); assert.equal(requestModel, 'fal-ai/nano-banana-2/edit'); return { status: 'COMPLETED' }; },
    result: async () => ({ images: [{ url: 'https://fal.media/result.png' }] }) });
  const id = 'a'.repeat(64);
  await atomicJson(path.join(ai.directory(uuid, id), 'job.json'), { uuid, id, model: 'fal-ai/nano-banana-2/edit', requestId: 'saved-request', status: 'QUEUED' });
  assert.equal((await done(ai, uuid, id)).status, 'DONE');
  assert.equal(submits, 0); assert.equal(uploads, 0);
});

test('local AI HTTP endpoint accepts multipart binary and rejects missing token or invalid files', async t => {
  const { ai, dataDir } = setup({ upload: async () => 'https://fal.media/input.png', submit: async () => 'http-request',
    status: async () => ({ status: 'COMPLETED' }), result: async () => ({ images: [{ url: 'https://fal.media/result.png' }] }) });
  const kiosk = await createKioskServer({ dataDir, ai, pin: 'test-operator-only', camera: { status: () => ({}), close() {} }, printImage: async () => {} });
  await new Promise(resolve => kiosk.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => kiosk.server.close(resolve)));
  const base = `http://127.0.0.1:${kiosk.server.address().port}`;
  const { token } = await (await fetch(base + '/api/bootstrap')).json();
  const headers = { 'X-Kiosk-Token': token, 'Content-Type': 'application/json' };
  const session = await (await fetch(base + '/api/sessions', { method: 'POST', headers, body: JSON.stringify({ frameId: 'ac', copies: 1 }) })).json();
  const route = `${base}/api/sessions/${session.uuid}/ai/transform`;
  const form = () => { const f = new FormData(); f.append('image', new Blob([png], { type: 'image/png' }), 'test.png'); f.append('prompt', 'prompt'); f.append('style', 'ac'); return f; };
  assert.equal((await fetch(route, { method: 'POST', body: form() })).status, 403);
  const response = await fetch(route, { method: 'POST', headers: { 'X-Kiosk-Token': token }, body: form() });
  assert.equal(response.status, 202);
  const job = await response.json(); await done(ai, session.uuid, job.id);
  const localResult = await (await fetch(`${base}/api/sessions/${session.uuid}/ai/${job.id}`)).json();
  const image = await fetch(base + localResult.imageUrl);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  const bad = form(); bad.set('image', new Blob(['data:image/png;base64,xxx']), 'fake.png');
  assert.equal((await fetch(route, { method: 'POST', headers: { 'X-Kiosk-Token': token }, body: bad })).status, 409);
});
