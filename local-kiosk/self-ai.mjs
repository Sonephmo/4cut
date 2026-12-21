import { setTimeout as sleep } from 'node:timers/promises';
import { createClient, PNG } from './fal-runtime.bundle.mjs';

const MODEL = 'google/nano-banana-3/edit';
const WIDTH = 1148, HEIGHT = 1728;
const MAX_INPUT = 8 * 1024 * 1024;
const MAX_DOWNLOAD = 12 * 1024 * 1024;
export const SELF_MAX_BYTES = 4_350_000;
const MAX_REFERENCES = 5;
const REFERENCE_EDGE = 1024;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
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

function checkPng(bytes, code, maxEdge = 8192) {
  const invalid = new SelfAIError(code);
  if (!Buffer.isBuffer(bytes) || bytes.length < 45 ||
      bytes.length > (code === INVALID ? MAX_INPUT : MAX_DOWNLOAD) ||
      !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) throw invalid;
  const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20);
  // Only static, non-interlaced PNGs. Check dimensions before pngjs allocates
  // memory, including rejection of any second header and appended data.
  if (!w || !h || w > maxEdge || h > maxEdge || w * h > 8388608 ||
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
}

export function validateBoothPng(bytes) {
  checkPng(bytes, INVALID, 1600);
}

// The first length-prefixed PNG is the source. Reject invalid framing and PNG
// structure before reserving quota. Full decoding happens before any upload.
export function unpackSelfAIImages(body) {
  const images = [];
  for (let offset = 0; offset < body.length;) {
    if (images.length > MAX_REFERENCES || body.length - offset < 4) throw new SelfAIError(INVALID);
    const length = body.readUInt32BE(offset);
    offset += 4;
    if (!length || length > body.length - offset) throw new SelfAIError(INVALID);
    const png = body.subarray(offset, offset + length);
    checkPng(png, INVALID, images.length ? REFERENCE_EDGE : undefined);
    images.push(png);
    offset += length;
  }
  if (images.length < 2) throw new SelfAIError(INVALID);
  const [image, ...references] = images;
  return { image, references };
}

function decode(bytes, code, maxEdge) {
  checkPng(bytes, code, maxEdge);
  try {
    const image = PNG.sync.read(bytes);
    // Do not upload invisible RGB data or pass through metadata.
    for (let i = 0; i < image.data.length; i += 4) {
      if (!image.data[i + 3]) image.data.writeUInt32BE(0, i);
    }
    return image;
  } catch {
    throw new SelfAIError(code);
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

async function edit({ kind, image, mask, references = [], prompt, key, booth = false }, { request, signal, pollMs }) {
  if (typeof key !== 'string' || !key.trim() || /[\r\n]/.test(key)) throw new SelfAIError('SELF_AI_NOT_CONFIGURED');
  if (!['image', 'frame'].includes(kind) || typeof prompt !== 'string' || !prompt.trim() ||
      prompt.length > 16000 || (kind === 'image' && mask != null) ||
      !Array.isArray(references) || references.length > MAX_REFERENCES) throw new SelfAIError(INVALID);
  if (references.length) {
    let bytes = 0;
    for (const png of [image, ...references]) {
      if (!Buffer.isBuffer(png)) throw new SelfAIError(INVALID);
      bytes += 4 + png.length;
    }
    if (bytes > SELF_MAX_BYTES) throw new SelfAIError(INVALID);
  }
  const source = decode(image, INVALID);
  const stencil = kind === 'frame' ? decode(mask, INVALID) : null;
  const examples = references.map(png => decode(png, INVALID, REFERENCE_EDGE));
  if (stencil) prepareFrame(source, stencil);

  const client = createClient({ credentials: key.trim(), fetch: request });
  const upload = (png, name) => client.storage.upload(
    new File([PNG.sync.write(png, { deflateLevel: 3 })], name, { type: 'image/png' }),
    { lifecycle: { expiresIn: '1h' } },
  );
  const image_urls = [await upload(source, 'image.png')];
  if (stencil) image_urls.push(await upload(stencil, 'mask.png'));
  const instructions = stencil ? [
    'Edit the first image as a full-bleed, flat photo booth print. The second image is a mask.',
    'Only edit white mask areas. Keep all four black photo slots unchanged. Do not render the mask.',
  ] : [];
  if (examples.length || prompt.includes('[원본]')) {
    instructions.push('Edit the first image, the source labeled [원본].');
  }
  if (examples.length) {
    instructions.push('Use the following images as references for the matching labels in the request:');
    for (const [index, png] of examples.entries()) {
      image_urls.push(await upload(png, `reference-${index + 1}.png`));
      instructions.push(`[참고 ${index + 1}] = image ${image_urls.length}`);
    }
  }
  if (!image_urls.every(link => typeof link === 'string' && URL.canParse(link) && new URL(link).protocol === 'https:')) {
    throw new SelfAIError('SELF_AI_FAILED');
  }
  const input = {
    image_urls,
    // Keep the background clear when editing a cutout for the frame.
    ...(!stencil && source.data.some((v, i) => i % 4 === 3 && v === 0) ? { background: 'transparent' } : {}),
    prompt: [...instructions, prompt.trim()].join('\n'),
    num_images: 1, limit_generations: true, resolution: '1K',
    // Both 4×6 booth frames have an 863×1034 portrait opening.
    aspect_ratio: stencil ? '2:3' : booth ? '4:5' : 'auto', output_format: 'png', safety_tolerance: '2',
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
  if (png.length > SELF_MAX_BYTES) throw new SelfAIError('SELF_AI_RESULT_TOO_LARGE');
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
