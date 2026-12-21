import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { PNG } from './fal-runtime.bundle.mjs';

export const MAX_UPLOAD = 8 * 1024 * 1024;
const WIDTH = 1148, HEIGHT = 1728;
const PAGE_SIZE = 12;
export const FRAME_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function clean(value) {
  return typeof value === 'string'
    ? value.normalize('NFC').replace(/[\s\p{Cc}\p{Cf}\p{Cs}<>]+/gu, ' ').trim()
    : '';
}

export function frameName(title) {
  const name = clean(title);
  if (!name || [...name].length > 30) throw new Error('SELF_FRAME_NAME_INVALID');
  return name;
}

export function boardPage(records, query, page) {
  const term = clean(query).toLowerCase();
  const start = Number.isSafeInteger(page) && page > 0 ? page * PAGE_SIZE : 0;
  const matches = records.filter(({ name }) => name.toLowerCase().includes(term));
  return {
    frames: matches.slice(start, start + PAGE_SIZE).map(({ id, name }) => ({ id, name })),
    more: start + PAGE_SIZE < matches.length,
  };
}

export function decodeFrame(bytes, thumbnail = false) {
  const width = thumbnail ? WIDTH / 4 : WIDTH;
  const height = thumbnail ? HEIGHT / 4 : HEIGHT;
  if (!Buffer.isBuffer(bytes) || bytes.length < 45 || bytes.length > MAX_UPLOAD ||
      bytes.readUInt32BE(8) !== 13 || bytes.readUInt32BE(16) !== width ||
      bytes.readUInt32BE(20) !== height) return null;
  try {
    // Bound allocation before decoding. Reject replacement headers and animation.
    const interlaced = bytes[28] === 1;
    const parts = [];
    for (let i = 8; i < bytes.length;) {
      const size = bytes.readUInt32BE(i);
      const type = bytes.toString('latin1', i + 4, i + 8);
      if ((type === 'IHDR') !== (i === 8) || type === 'acTL' || size > bytes.length - i - 12) return null;
      if (interlaced && type === 'IDAT') parts.push(bytes.subarray(i + 8, i + 8 + size));
      i += size + 12;
    }
    // pngjs bounds ordinary scanlines but uses an unbounded inflate for Adam7.
    if (interlaced) inflateSync(Buffer.concat(parts), { maxOutputLength: 16 * 1024 * 1024 });
    const { data } = PNG.sync.read(bytes);
    const scale = thumbnail ? 1 : 4;
    // Stickers may cross a photo window. Reject an entirely obscured window
    // using the same averaged alpha as the board thumbnail.
    for (const left of [10, 148]) {
      for (const [top, bottom] of [[9, 149], [158, 297]]) {
        let visible = false;
        for (let y = top * scale; y < bottom * scale && !visible; y+=scale) {
          for (let x = left * scale; x < (left+129) * scale; x+=scale) {
            let alpha = 0;
            for (let row = y; row < y+scale; row++) {
              const start = (row * width + x) * 4 + 3;
              for (let i = start; i < start + scale * 4; i += 4) alpha += data[i];
            }
            if (Math.round(alpha / (scale * scale)) < 128) { visible = true; break; }
          }
        }
        if (!visible) return null;
      }
    }
    return data;
  } catch {
    return null;
  }
}

export function renderFrame(bytes) {
  const data = decodeFrame(bytes);
  if (!data) throw new Error('SELF_FRAME_INVALID');
  const small = Buffer.alloc(WIDTH / 4 * (HEIGHT / 4) * 4);
  // Average premultiplied colours so transparent edges stay clean on the board.
  let dest = 0;
  for (let y = 0; y < HEIGHT; y += 4) {
    for (let x = 0; x < WIDTH; x += 4) {
      let r = 0, g = 0, b = 0, alpha = 0;
      for (let row = y; row < y + 4; row++) {
        const start = (row * WIDTH + x) * 4;
        for (let i = start; i < start + 16; i += 4) {
          const a = data[i + 3];
          if (!a) data[i] = data[i + 1] = data[i + 2] = 0;
          r += a * data[i]; g += a * data[i + 1]; b += a * data[i + 2]; alpha += a;
        }
      }
      if (alpha) {
        small[dest] = Math.round(r / alpha);
        small[dest + 1] = Math.round(g / alpha);
        small[dest + 2] = Math.round(b / alpha);
        small[dest + 3] = Math.round(alpha / 16);
      }
      dest += 4;
    }
  }
  // Publish fresh image data only, without the original metadata or hidden RGB.
  const options = { filterType: 0, deflateLevel: 3 };
  return {
    full: PNG.sync.write({ width: WIDTH, height: HEIGHT, data }, options),
    thumb: PNG.sync.write({ width: WIDTH / 4, height: HEIGHT / 4, data: small }, options),
  };
}

async function regular(file, limit) {
  const info = await fs.lstat(file);
  if (!info.isFile() || info.nlink !== 1 || !info.size || info.size > limit) throw new Error('SELF_FRAME_INVALID');
  return info.size;
}

async function removeRecord(directory) {
  if (!(await fs.lstat(directory)).isDirectory()) throw new Error('SELF_FRAME_STORAGE_INVALID');
  for (const file of ['info.json', 'thumb.png', 'frame.png']) {
    try { await fs.unlink(path.join(directory, file)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  // Never remove unexpected files, even if one sits inside a frame directory.
  try { await fs.rmdir(directory); }
  catch (error) { if (error.code !== 'ENOTEMPTY' && error.code !== 'EEXIST') throw error; }
}

export class FrameStore {
  #pending = Promise.resolve();
  #records;

  constructor(dataDir, { maxFrames = 1000, maxBytes = 512 * 1024 * 1024 } = {}) {
    this.dir = path.resolve(dataDir, 'self-frames');
    this.maxFrames = maxFrames;
    this.maxBytes = maxBytes;
  }

  close() { return this.#pending; }

  // Serialize saves and operator clears, and only expose fully committed records.
  #queue(work) {
    const result = this.#pending.then(async () => {
      if (!this.#records) await this.#load();
      if (!(await fs.lstat(this.dir)).isDirectory()) throw new Error('SELF_FRAME_STORAGE_INVALID');
      return work();
    });
    this.#pending = result.catch(() => {});
    return result;
  }

  async #load() {
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    if (!(await fs.lstat(this.dir)).isDirectory()) throw new Error('SELF_FRAME_STORAGE_INVALID');
    const records = new Map();
    for (const entry of await fs.readdir(this.dir, { withFileTypes: true })) {
      const id = entry.name.slice('frame-'.length);
      if (!entry.name.startsWith('frame-') || !FRAME_ID.test(id) || !entry.isDirectory()) continue;
      const folder = path.join(this.dir, entry.name);
      try {
        const meta = path.join(folder, 'info.json');
        const size = await regular(meta, 2048) + await regular(path.join(folder, 'frame.png'), MAX_UPLOAD)
          + await regular(path.join(folder, 'thumb.png'), MAX_UPLOAD);
        const { name, createdAt } = JSON.parse(await fs.readFile(meta, 'utf8')) ?? {};
        if (!name || clean(name) !== name || [...name].length > 30 || !Number.isSafeInteger(createdAt)) continue;
        records.set(id, { id, name, createdAt, size, folder });
      } catch (error) {
        if (!(error instanceof SyntaxError) && error.code !== 'ENOENT' && error.message !== 'SELF_FRAME_INVALID') throw error;
      }
    }
    this.#records = records;
  }

  async save(png, title) {
    const name = frameName(title);
    if (!Buffer.isBuffer(png) || png.length > MAX_UPLOAD) throw new Error('SELF_FRAME_INVALID');
    const bytes = Buffer.from(png);
    return this.#queue(async () => {
      if (this.#records.size >= this.maxFrames) throw new Error('SELF_FRAME_FULL');
      const { full, thumb } = renderFrame(bytes);
      let used = 0, createdAt = Date.now();
      for (const record of this.#records.values()) {
        used += record.size;
        createdAt = Math.max(createdAt, record.createdAt + 1);
      }
      const meta = JSON.stringify({ name, createdAt });
      const size = full.length + thumb.length + Buffer.byteLength(meta);
      if (used + size > this.maxBytes) throw new Error('SELF_FRAME_FULL');
      const id = crypto.randomUUID();
      const folder = path.join(this.dir, 'frame-' + id);
      const temp = folder + '.tmp';
      await fs.mkdir(temp, { mode: 0o700 });
      try {
        await fs.writeFile(path.join(temp, 'frame.png'), full);
        await fs.writeFile(path.join(temp, 'thumb.png'), thumb);
        await fs.writeFile(path.join(temp, 'info.json'), meta);
        await fs.rename(temp, folder);
      } catch (error) {
        await removeRecord(temp);
        throw error;
      }
      this.#records.set(id, { id, name, createdAt, size, folder });
      return { id, name };
    });
  }

  list(query = '', page = 0) {
    return this.#queue(() => {
      const sorted = [...this.#records.values()].sort((a, b) => b.createdAt - a.createdAt);
      return boardPage(sorted, query, page);
    });
  }

  lookup(id, thumbnail = false) {
    return this.#queue(async () => {
      const record = this.#records.get(id);
      if (!record) return null;
      try {
        if (!(await fs.lstat(record.folder)).isDirectory()) return null;
        const file = path.join(record.folder, thumbnail ? 'thumb.png' : 'frame.png');
        await regular(file, MAX_UPLOAD);
        const bytes = await fs.readFile(file);
        return decodeFrame(bytes, thumbnail) ? bytes : null;
      } catch {
        return null;
      }
    });
  }

  clear(onlyId) {
    return this.#queue(async () => {
      let count = 0;
      for (const [id, { folder }] of this.#records) {
        if (onlyId !== undefined && id !== onlyId) continue;
        await removeRecord(folder);
        this.#records.delete(id);
        count++;
      }
      return count;
    });
  }
}
