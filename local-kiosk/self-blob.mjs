import crypto from 'node:crypto';
import * as vercel from '@vercel/blob';
import { FRAME_ID, MAX_UPLOAD, boardPage, decodeFrame, frameName, renderFrame } from './self-frames.mjs';

const index = 'self-frames/board.json';
const paths = id => [`self-frames/${id}/frame.png`, `self-frames/${id}/thumb.png`];
const validId = id => typeof id === 'string' && FRAME_ID.test(id);
const unavailable = () => new Error('SELF_FRAME_STORAGE_UNAVAILABLE');

// Server-only. Clients receive public board IDs, names and sanitized image bytes,
// never a Blob URL, a write token or an unrestricted pathname.
export class BlobFrameStore {
  #token;
  #provider;
  #pending = Promise.resolve();

  constructor({ token = process.env.BLOB_READ_WRITE_TOKEN, provider = vercel,
    maxFrames = 1000, maxBytes = 512 * 1024 * 1024 } = {}) {
    this.#token = token;
    this.#provider = provider;
    this.maxFrames = maxFrames;
    this.maxBytes = maxBytes;
  }

  close() { return this.#pending; }

  async #run(work) {
    if (!this.#token) throw unavailable();
    try { return await work(); }
    catch (error) {
      if (/^SELF_FRAME_(FULL|NAME_INVALID|INVALID)$/.test(error.message)) throw error;
      throw unavailable();
    }
  }

  #write(work) {
    const result = this.#pending.then(() => this.#run(work));
    this.#pending = result.catch(() => {});
    return result;
  }

  async #get(key, limit) {
    const result = await this.#provider.get(key, { token: this.#token, access: 'private', useCache: false });
    if (!result) return null;
    if (result.statusCode !== 200 || result.blob.size > limit) throw unavailable();
    const bytes = Buffer.from(await new Response(result.stream).arrayBuffer());
    if (bytes.length > limit) throw unavailable();
    return { bytes, etag: result.blob.etag };
  }

  #put(key, bytes, etag) {
    return this.#provider.put(key, bytes, {
      token: this.#token, access: 'private', addRandomSuffix: false,
      contentType: key === index ? 'application/json' : 'image/png',
      ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
    });
  }

  async #board() {
    const stored = await this.#get(index, 1024 * 1024);
    if (!stored) return { frames: [], removing: [] };
    const { frames, removing } = JSON.parse(stored.bytes.toString('utf8'));
    if (!stored.etag || !Array.isArray(frames) || !Array.isArray(removing) ||
        !removing.every(validId) || !frames.every(({ id, name, size }) =>
          validId(id) && frameName(name) === name && Number.isSafeInteger(size) && size > 0)) {
      throw unavailable();
    }
    return { frames, removing, etag: stored.etag };
  }

  // Other serverless instances can update the same board. Retry against their
  // latest revision without overwriting an intervening upload or operator clear.
  async #change(update) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const state = await this.#board();
      const result = update(state);
      if (!result) return result;
      try {
        await this.#put(index, JSON.stringify({ frames: state.frames, removing: state.removing }), state.etag);
        return result;
      } catch (error) {
        if (error instanceof vercel.BlobPreconditionFailedError) continue;
        if (!state.etag && (await this.#board()).etag) continue;
        throw error;
      }
    }
    throw unavailable();
  }

  async save(png, title) {
    const name = frameName(title);
    if (!Buffer.isBuffer(png) || png.length > MAX_UPLOAD) throw new Error('SELF_FRAME_INVALID');
    const bytes = Buffer.from(png);
    return this.#write(async () => {
      const { full, thumb } = renderFrame(bytes);
      const size = full.length + thumb.length;
      const id = crypto.randomUUID();
      const [original, thumbnail] = paths(id);
      try {
        await this.#put(original, full);
        await this.#put(thumbnail, thumb);
        await this.#change(state => {
          if (state.frames.some(item => item.id === id)) return false;
          if (state.frames.length >= this.maxFrames ||
              state.frames.reduce((sum, item) => sum + item.size, size) > this.maxBytes) {
            throw new Error('SELF_FRAME_FULL');
          }
          state.frames.unshift({ id, name, size });
          return true;
        });
      } catch (error) {
        // A connection may have dropped after the index write actually committed.
        const board = await this.#board();
        if (!board.frames.some(item => item.id === id)) {
          await this.#provider.del(paths(id), { token: this.#token });
          throw error;
        }
      }
      return { id, name };
    });
  }

  list(query = '', page = 0) {
    return this.#run(async () => boardPage((await this.#board()).frames, query, page));
  }

  lookup(id, thumbnail = false) {
    return this.#run(async () => {
      if (!validId(id) || !(await this.#board()).frames.some(item => item.id === id)) return null;
      const file = await this.#get(paths(id)[thumbnail ? 1 : 0], MAX_UPLOAD);
      return file && decodeFrame(file.bytes, thumbnail) ? file.bytes : null;
    });
  }

  clear(onlyId) {
    return this.#write(async () => {
      if (onlyId !== undefined && !validId(onlyId)) return 0;
      const selected = id => onlyId === undefined || id === onlyId;
      // Unpublish first. Retain a retry list until private image deletion succeeds.
      const batch = await this.#change(state => {
        const targets = state.frames.filter(item => selected(item.id));
        state.removing.push(...targets.map(item => item.id));
        const ids = state.removing.filter(selected);
        if (!ids.length) return null;
        state.frames = state.frames.filter(item => !selected(item.id));
        return { count: targets.length, ids };
      });
      if (!batch) return 0;
      const done = new Set(batch.ids);
      const files = batch.ids.flatMap(paths);
      for (let i = 0; i < files.length; i += 100) {
        await this.#provider.del(files.slice(i, i + 100), { token: this.#token });
      }
      await this.#change(state => {
        state.removing = state.removing.filter(id => !done.has(id));
        return true;
      });
      return batch.count;
    });
  }
}
