import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { PNG } from '../fal-runtime.bundle.mjs';
import { runSelfAI } from '../self-ai.mjs';

const write = (width, height, data = Buffer.alloc(width * height * 4, 255)) =>
  PNG.sync.write({ width, height, data }, { deflateLevel: 1, filterType: 0 });
const input = { kind: 'image', image: write(4, 6), prompt: '파란 하늘', key: 'test-key-only' };
const output = write(2, 3, Buffer.from(Array(6).fill([32, 110, 252, 255]).flat()));
const frame = write(1148, 1728);
const maskData = Buffer.alloc(1148 * 1728 * 4, 255);
for (const x of [10, 148]) {
  for (const [top, bottom] of [[9, 149], [158, 297]]) {
    for (let y = top * 4; y < bottom * 4; y++) {
      maskData.fill(Buffer.from([0, 0, 0, 255]), (y * 1148 + x * 4) * 4, (y * 1148 + (x + 129) * 4) * 4);
    }
  }
}
const frameInput = { ...input, kind: 'frame', image: frame, mask: write(1148, 1728, maskData) };

beforeEach(t => {
  t.mock.method(globalThis, 'fetch', async () => assert.fail('Unexpected network request'));
});

// Exercise the installed SDK, with all traffic handled by this in-memory stub.
function provider({ link = 'https://v3.fal.media/result.png', response, submit, initiate } = {}) {
  const calls = { uploads: [], submissions: [], downloads: [], polls: 0 };
  const fetch = async (target, init) => {
    const url = new URL(target);
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
    if (url.pathname.endsWith('/storage/upload/initiate')) {
      if (initiate) return initiate(init);
      const name = JSON.parse(init.body).file_name;
      return Response.json({ upload_url: 'https://put.test/' + name, file_url: 'https://fal.media/' + name });
    }
    if (url.hostname === 'put.test') {
      calls.uploads.push(await init.body.arrayBuffer());
      return new Response();
    }
    if (url.hostname === 'queue.fal.run' && init.method === 'POST') {
      calls.submissions.push({ url: url.href, input: JSON.parse(init.body) });
      return submit ? submit() : Response.json({ request_id: 'one' });
    }
    if (url.pathname.endsWith('/requests/one/status')) {
      return Response.json({ status: calls.polls++ ? 'COMPLETED' : 'IN_QUEUE' });
    }
    if (url.pathname.endsWith('/requests/one')) return Response.json({ images: [{ url: link }] });
    calls.downloads.push(url.href);
    assert.equal(init.headers, undefined);
    return response ?? new Response(output);
  };
  return { calls, run: (payload = input, options = {}) => runSelfAI(payload, { fetch, pollMs: 1, ...options }) };
}

test('single image edit submits once and downloads without credentials', async () => {
  const { calls, run } = provider();
  const bytes = await run();
  assert.ok(Buffer.isBuffer(bytes));
  assert.deepEqual(PNG.sync.read(bytes).data, PNG.sync.read(output).data);
  assert.equal(calls.uploads.length, 1);
  assert.equal(calls.polls, 2);
  assert.deepEqual(calls.submissions, [{
    url: 'https://queue.fal.run/google/nano-banana-3/edit',
    input: { image_urls: ['https://fal.media/image.png'], prompt: input.prompt,
      num_images: 1, limit_generations: true, resolution: '1K',
      aspect_ratio: 'auto', output_format: 'png', safety_tolerance: '2' },
  }]);
  assert.deepEqual(calls.downloads, ['https://v3.fal.media/result.png']);
});

test('storage and queue credit failures are distinguished from prompt errors without disclosing details', async () => {
  const locked = () => Response.json({ detail: 'User is locked due to exhausted balance. Private account info.' }, { status:403 });
  const storage = provider({ initiate:locked });
  await assert.rejects(storage.run(), {message:'SELF_AI_CREDIT'});
  assert.equal(storage.calls.uploads.length, 0);
  assert.equal(storage.calls.submissions.length, 0);
  const queue = provider({ submit:locked });
  await assert.rejects(queue.run(), {message:'SELF_AI_CREDIT'});
  assert.equal(queue.calls.submissions.length, 1);
  const other = provider({ submit:() => Response.json({ detail:'unrelated permission error' }, {status:403}) });
  await assert.rejects(other.run(), {message:'SELF_AI_FAILED'});
});

test('an individual cutout requests transparent PNG editing', async () => {
  const { calls, run } = provider();
  const data = Buffer.alloc(4 * 6 * 4, 255);
  data[3] = 0;
  await run({ ...input, image: write(4, 6, data) });
  const request = calls.submissions[0].input;
  assert.equal(request.background, 'transparent');
  assert.equal(request.output_format, 'png');
  assert.equal(request.image_urls.length, 1);
});

test('frame edit hides slot pixels before upload and restores every transparent opening after resizing', async () => {
  const { calls, run } = provider();
  const result = PNG.sync.read(await run(frameInput));
  assert.deepEqual([result.width, result.height], [1148, 1728]);
  const uploaded = PNG.sync.read(Buffer.from(calls.uploads[0]));
  assert.ok(uploaded.data.equals(maskData));
  assert.ok(PNG.sync.read(Buffer.from(calls.uploads[1])).data.equals(maskData));
  const request = calls.submissions[0].input;
  assert.deepEqual(request.image_urls, ['https://fal.media/image.png', 'https://fal.media/mask.png']);
  assert.match(request.prompt, /white mask areas/);
  assert.ok(request.prompt.endsWith(input.prompt));
  assert.equal(request.aspect_ratio, '2:3');
  for (let i = 0; i < maskData.length; i += 4) {
    if (result.data.readUInt32BE(i) !== (maskData[i] ? 0x206efcff : 0)) assert.fail('Unexpected pixel at ' + i);
  }
});

test('invalid images, prompts and masks fail before upload', async () => {
  const { calls, run } = provider();
  const corrupt = Buffer.from(input.image);
  corrupt[corrupt.length - 1] ^= 1;
  const wrongMask = Buffer.from(maskData);
  wrongMask[0] = 0;
  for (const payload of [
    { ...input, prompt: ' ' }, { ...input, kind: 'unknown' }, { ...input, image: corrupt },
    { ...input, image: Buffer.alloc(8 * 1024 * 1024 + 1) }, { ...input, mask: input.image },
    { ...frameInput, mask: null }, { ...frameInput, image: input.image },
    { ...frameInput, mask: write(1148, 1728, wrongMask) },
  ]) await assert.rejects(run(payload), /SELF_AI_INVALID_INPUT/);
  await assert.rejects(run({ ...input, key: '' }), /SELF_AI_NOT_CONFIGURED/);
  assert.equal(calls.uploads.length, 0);
  assert.equal(calls.submissions.length, 0);
});

test('only the expected HTTPS media host is downloaded, no redirects or invalid PNGs', async () => {
  for (const link of [
    'https://fal.media.invalid/test', 'https://notfal.media/test', 'http://fal.media/test',
    'https://user@fal.media/test', 'https://127.0.0.1/test', 'https://fal.media:8443/test', 'invalid',
  ]) {
    const { run, calls } = provider({ link });
    await assert.rejects(run(), /SELF_AI_RESULT_INVALID/);
    assert.equal(calls.downloads.length, 0);
  }
  for (const response of [Response.redirect('https://example.org'), new Response('invalid')]) {
    await assert.rejects(provider({ response }).run(), /SELF_AI_RESULT_INVALID/);
  }
});

test('oversized output is rejected before returning to the client', async () => {
  const tooLarge = write(1100, 1100, randomBytes(1100 * 1100 * 4));
  await assert.rejects(provider({ response: new Response(tooLarge) }).run(), /SELF_AI_RESULT_TOO_LARGE/);
});

test('a lost paid POST is never retried and secrets are not exposed', async () => {
  const { run, calls } = provider({ submit: () => { throw new Error('lost ' + input.key + input.prompt); } });
  await assert.rejects(run(), { message: 'SELF_AI_FAILED' });
  assert.equal(calls.submissions.length, 1);
});

test('deadline covers uploads, aborts I/O and prevents a later submission', async () => {
  let signal;
  const { run, calls } = provider({ initiate: init => {
    signal = init.signal;
    return new Promise(() => {});
  } });
  await assert.rejects(run(input, { timeoutMs: 30 }), /SELF_AI_TIMEOUT/);
  assert.ok(signal.aborted);
  assert.equal(calls.submissions.length, 0);
});
