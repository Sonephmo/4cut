import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createClient } from './fal-runtime.bundle.mjs';
import { atomicJson } from './store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const model = 'google/nano-banana-lite/edit';
const idPattern = /^[a-f0-9]{64}$/;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export function imageType(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return { mime: 'image/png', extension: 'png' };
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return { mime: 'image/jpeg', extension: 'jpg' };
  if (bytes.length >= 12 && bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP') return { mime: 'image/webp', extension: 'webp' };
  throw new Error('AI_IMAGE_REQUIRED');
}

export async function loadFalKey() {
  if (process.env.FAL_KEY) return process.env.FAL_KEY;
  try { return JSON.parse(await fs.readFile(path.join(here, 'config.json'), 'utf8')).FAL_KEY || ''; }
  catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
}

export function falAdapter(key) {
  if (!key) return null;
  const client = createClient({ credentials: key, fetch: (input, init = {}) => fetch(input, {
    ...init, signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000),
  }) });
  return {
    upload: file => client.storage.upload(file, { lifecycle: { expiresIn: '1d' } }),
    // Submit exactly once. The SDK's submit method has automatic retries;
    // an uncertain POST must not create an additional paid generation.
    async submit(input, requestModel = model) {
      const response = await fetch(`https://queue.fal.run/${requestModel}`, {
        method: 'POST', headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(input), signal: AbortSignal.timeout(60000),
      });
      if (!response.ok) { const error = new Error('FAL_SUBMIT_FAILED'); error.status = response.status; throw error; }
      const result = await response.json();
      if (!result.request_id) throw new Error('FAL_REQUEST_ID_MISSING');
      return result.request_id;
    },
    status: (requestId, requestModel = model) => client.queue.status(requestModel, { requestId, logs: false }),
    result: async (requestId, requestModel = model) => (await client.queue.result(requestModel, { requestId })).data,
  };
}

function resultUrl(value) {
  if (!value || typeof value !== 'object') return null;
  return value.images?.[0]?.url || value.image?.url || (value.output ? resultUrl(value.output) : null);
}

export class LocalAi {
  constructor(dataDir, { adapter, fetchResult = fetch, pollMs = 1500, maxWaitMs = 10 * 60 * 1000 } = {}) {
    this.root = dataDir;
    this.adapter = adapter;
    this.fetchResult = fetchResult;
    this.pollMs = pollMs;
    this.maxWaitMs = maxWaitMs;
    this.tasks = new Map();
    this.starts = new Map();
    this.jobFiles = new Map();
    this.closed = false;
  }
  directory(uuid, id) {
    if (!/^[a-f0-9-]{36}$/i.test(uuid) || !idPattern.test(id)) throw new Error('INVALID_AI_JOB');
    return path.join(this.root, 'sessions', uuid, 'ai', id);
  }
  // A Windows reader can prevent replacement of job.json. Queue reads and
  // writes for that file only. Uploads and paid requests stay outside the queue.
  async withJobFile(uuid, id, operation) {
    const file = path.join(this.directory(uuid, id), 'job.json');
    const previous = this.jobFiles.get(file) ?? Promise.resolve();
    const current = previous.then(() => operation(file));
    // Callers receive the original error. Later operations can still proceed.
    const done = current.then(() => {}, () => {});
    this.jobFiles.set(file, done);
    try {
      return await current;
    } finally {
      if (this.jobFiles.get(file) === done) this.jobFiles.delete(file);
    }
  }
  read(uuid, id) {
    return this.withJobFile(uuid, id, async file => JSON.parse(await fs.readFile(file, 'utf8')));
  }
  save(job) {
    job.updatedAt = new Date().toISOString();
    return this.withJobFile(job.uuid, job.id, file => atomicJson(file, job));
  }
  public(job) {
    return { id: job.id, status: job.status, error: job.error || null,
      ...(job.status === 'DONE' ? { imageUrl: `/api/sessions/${job.uuid}/ai/${job.id}/image` } : {}) };
  }
  async start(uuid, bytes, prompt, style) {
    if (!this.adapter) throw new Error('FAL_KEY_MISSING: local-kiosk/config.json의 FAL_KEY를 확인하세요.');
    if (!['ac', 'chiikawa'].includes(style) || typeof prompt !== 'string' || !prompt.trim() || prompt.length > 16000) throw new Error('INVALID_AI_INPUT');
    const type = imageType(bytes);
    const id = crypto.createHash('sha256').update(model).update(style).update(prompt).update(bytes).digest('hex');
    const key = `${uuid}/${id}`;
    if (!this.starts.has(key)) {
      const task = (async () => {
        let job;
        try { job = await this.read(uuid, id); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        if (!job) {
          const directory = this.directory(uuid, id);
          await fs.mkdir(directory, { recursive: true });
          await fs.writeFile(path.join(directory, `input.${type.extension}`), bytes);
          job = { uuid, id, model, style, prompt, input: `input.${type.extension}`, mime: type.mime, status: 'UPLOADING', createdAt: new Date().toISOString() };
          await this.save(job);
        }
        if (job.status === 'SUBMITTING' && !job.requestId && !this.tasks.has(key)) {
          job.status = 'UNCERTAIN'; job.error = 'AI_SUBMISSION_UNCERTAIN: 요청 접수 여부를 확인해야 합니다. 자동 재생성하지 않습니다.';
          await this.save(job);
        }
        if (job.status !== 'DONE' && job.status !== 'UNCERTAIN') this.schedule(job, true);
        return this.public(job);
      })();
      this.starts.set(key, task);
      task.finally(() => this.starts.delete(key)).catch(() => {});
    }
    return this.starts.get(key);
  }
  async status(uuid, id) {
    const job = await this.read(uuid, id);
    if (!['DONE', 'FAILED', 'UNCERTAIN', 'SUBMITTING'].includes(job.status)) this.schedule(job);
    else if (job.status === 'SUBMITTING' && !this.tasks.has(`${uuid}/${id}`)) {
      job.status = 'UNCERTAIN'; job.error = 'AI_SUBMISSION_UNCERTAIN: 자동 재생성하지 않습니다.'; await this.save(job);
    }
    return this.public(job);
  }
  schedule(job, retry = false) {
    const key = `${job.uuid}/${job.id}`;
    if (this.tasks.has(key) || this.closed) return;
    // Lock before reading again. A status request may have read an old state
    // immediately before another worker finishes and removes its task.
    const task = Promise.resolve().then(async () => {
      job = await this.read(job.uuid, job.id);
      if (job.status === 'DONE' || job.status === 'UNCERTAIN' || (job.status === 'FAILED' && !retry)) return;
      await this.run(job);
    }).catch(async error => {
      console.error('[local-ai]', job.id, job.phase || 'START', error.code || error.status || error.name);
      job.status = job.status === 'SUBMITTING' && !job.requestId ? 'UNCERTAIN' : 'FAILED';
      job.error = job.status === 'UNCERTAIN' ? 'AI_SUBMISSION_UNCERTAIN: 접수 여부 확인 전 재생성하지 않습니다.' : `AI_${job.phase || 'TRANSFORM'}_FAILED${error.status ? `: HTTP ${error.status}` : ''}`;
      await this.save(job);
    }).finally(() => this.tasks.delete(key));
    this.tasks.set(key, task);
    task.catch(() => {});
  }
  async run(job) {
    const directory = this.directory(job.uuid, job.id);
    job.error = null;
    if (!job.requestId) {
      job.phase = 'UPLOAD'; job.status = 'UPLOADING'; await this.save(job);
      if (!job.uploadUrl) {
        const bytes = await fs.readFile(path.join(directory, job.input));
        job.uploadUrl = await this.adapter.upload(new File([bytes], job.input, { type: job.mime }));
        await this.save(job);
      }
      if (this.closed) return;
      job.phase = 'SUBMIT'; job.status = 'SUBMITTING'; await this.save(job);
      const requestModel = job.model || model;
      const options = requestModel === model
        ? { num_images: 1, aspect_ratio: 'auto', output_format: 'png', safety_tolerance: '4', limit_generations: true }
        : requestModel === 'openai/gpt-image-2.5/flare/edit'
        ? { num_images: 1, image_size: 'auto', background: 'auto', quality: 'high', output_format: 'png' }
        : { num_images: 1, aspect_ratio: 'auto', output_format: 'png', safety_tolerance: '4', resolution: '1K', limit_generations: true };
      job.requestId = await this.adapter.submit({ image_urls: [job.uploadUrl], prompt: job.prompt, ...options }, requestModel);
      job.status = 'QUEUED'; await this.save(job);
    }
    job.phase = 'POLL';
    const deadline = Date.now() + this.maxWaitMs;
    while (!this.closed) {
      if (Date.now() > deadline) throw new Error('AI_WAIT_TIMEOUT');
      const state = await this.adapter.status(job.requestId, job.model || model);
      if (state.status === 'COMPLETED') break;
      if (!['IN_QUEUE', 'IN_PROGRESS'].includes(state.status)) throw new Error('AI_PROVIDER_FAILED');
      job.status = state.status; await this.save(job);
      await pause(this.pollMs);
    }
    if (this.closed) return;
    job.phase = 'RESULT';
    const result = await this.adapter.result(job.requestId, job.model || model);
    const url = new URL(resultUrl(result));
    if (url.protocol !== 'https:' || url.username || url.password || /^(localhost|127\.|0\.|10\.|192\.168\.|\[|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(url.hostname)) throw new Error('AI_RESULT_URL_INVALID');
    job.status = 'DOWNLOADING'; await this.save(job);
    const response = await this.fetchResult(url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error('AI_RESULT_DOWNLOAD_FAILED');
    const chunks = []; let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 32 * 1024 * 1024) { await response.body.cancel().catch(() => {}); throw new Error('AI_RESULT_TOO_LARGE'); }
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    const type = imageType(bytes);
    job.resultFile = `result.${type.extension}`; job.resultMime = type.mime;
    await fs.writeFile(path.join(directory, job.resultFile), bytes);
    job.status = 'DONE'; job.phase = 'DONE'; await this.save(job);
  }
}
