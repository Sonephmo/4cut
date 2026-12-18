import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export async function atomicJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(value, null, 2), 'utf8');
  // Windows can briefly deny replacement while a status reader/scanner has
  // the previous file open. Retry only the atomic rename, never the operation
  // (AI submission or physical print) whose result is being recorded.
  for (let attempt = 0; ; attempt++) {
    try { await fs.rename(temporary, file); break; }
    catch (error) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 8) {
        await fs.unlink(temporary).catch(() => {});
        throw error;
      }
      await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
}

export class LocalStore {
  constructor(root, printImage) {
    this.root = root;
    this.printImage = printImage;
    this.jobs = new Map();
    this.settings = { printerDeviceName: 'Canon SELPHY CP1500', paperName: '', landscape: false };
    this.running = false;
    this.closed = false;
    this.busy = new Set();
  }
  async init() {
    await fs.mkdir(path.join(this.root, 'sessions'), { recursive: true });
    await fs.mkdir(path.join(this.root, 'jobs'), { recursive: true });
    try { Object.assign(this.settings, JSON.parse(await fs.readFile(path.join(this.root, 'settings.json'), 'utf8'))); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    for (const name of await fs.readdir(path.join(this.root, 'jobs'))) {
      if (!name.endsWith('.json')) continue;
      const job = JSON.parse(await fs.readFile(path.join(this.root, 'jobs', name), 'utf8'));
      // A driver may have accepted a page before the application stopped.
      if (job.status === 'PRINTING') {
        job.status = 'FAILED_PRINT';
        job.uncertain = true;
        job.errorMessage = 'PRINT_INTERRUPTED: 출력 여부를 확인하세요. 자동으로 재인쇄하지 않습니다.';
        await this.saveJob(job);
      }
      this.jobs.set(job.uuid, job);
    }
    void this.drain();
  }
  sessionDir(uuid) { return path.join(this.root, 'sessions', uuid); }
  async createSession(frameId, copies) {
    const session = { uuid: crypto.randomUUID(), frameId, copies, createdAt: new Date().toISOString() };
    await atomicJson(path.join(this.sessionDir(session.uuid), 'session.json'), session);
    return session;
  }
  async session(uuid) {
    return JSON.parse(await fs.readFile(path.join(this.sessionDir(uuid), 'session.json'), 'utf8'));
  }
  async saveSettings(patch) {
    this.settings = { ...this.settings, ...patch };
    await atomicJson(path.join(this.root, 'settings.json'), this.settings);
    return this.settings;
  }
  async saveJob(job) {
    job.updatedAt = new Date().toISOString();
    await atomicJson(path.join(this.root, 'jobs', `${job.uuid}.json`), job);
  }
  async enqueue(uuid, image, copies) {
    if (this.busy.has(uuid)) throw new Error('JOB_SUBMITTING');
    const existing = this.jobs.get(uuid);
    if (existing) return existing; // Session UUID is the print idempotency key.
    this.busy.add(uuid);
    try {
      const session = await this.session(uuid);
      const file = path.join(this.sessionDir(uuid), 'final.png');
      try { await fs.writeFile(file, image, { flag: 'wx' }); }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        // A shutdown between saving the image and committing its job is recoverable.
        const saved = await fs.readFile(file);
        if (!saved.equals(image)) throw new Error('SESSION_IMAGE_ALREADY_EXISTS');
      }
      const job = {
        uuid, frameId: session.frameId, copies, acceptedCopies: 0,
        printerDeviceName: this.settings.printerDeviceName, paperName: this.settings.paperName,
        landscape: this.settings.landscape, status: 'QUEUED', progress: 45,
        uncertain: false, errorMessage: null, file, createdAt: new Date().toISOString(),
      };
      await this.saveJob(job);
      this.jobs.set(uuid, job);
      void this.drain();
      return job;
    } finally { this.busy.delete(uuid); }
  }
  async retry(uuid, confirmed) {
    const job = this.jobs.get(uuid);
    if (!job || job.status !== 'FAILED_PRINT') throw new Error('JOB_NOT_FAILED');
    if (job.uncertain && !confirmed) throw new Error('PRINT_CONFIRMATION_REQUIRED');
    job.status = 'QUEUED';
    job.uncertain = false;
    job.errorMessage = null;
    await this.saveJob(job);
    void this.drain();
    return job;
  }
  async drain() {
    if (this.running || this.closed) return;
    this.running = true;
    try {
      for (;;) {
        if (this.closed) break;
        const job = [...this.jobs.values()].find((item) => item.status === 'QUEUED');
        if (!job) break;
        job.status = 'PRINTING';
        job.progress = 75;
        await this.saveJob(job); // Persist before calling the driver.
        try {
          for (; job.acceptedCopies < job.copies;) {
            await this.printImage(job);
            job.acceptedCopies++;
            await this.saveJob(job);
          }
          job.status = 'DONE';
          job.progress = 100;
        } catch (error) {
          job.status = 'FAILED_PRINT';
          job.progress = 100;
          job.uncertain = true;
          job.errorMessage = `${error.message} · 이미 출력된 사진을 확인한 뒤 재시도하세요.`;
        }
        await this.saveJob(job);
      }
    } finally { this.running = false; }
  }
}
