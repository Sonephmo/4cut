import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';

/** One native process owns the camera. A timed-out shutter is never resent. */
export class SonyCamera {
  constructor(executable) {
    this.executable = executable;
    this.process = null;
    this.pending = null;
    this.tail = Promise.resolve();
    this.connected = false;
    this.model = '';
    this.lastError = '';
    this.sequence = 0;
    this.closing = Promise.resolve();
  }

  start() {
    if (this.process) return;
    const child = spawn(this.executable, [], {
      cwd: path.dirname(this.executable), windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.process = child;
    const fail = (message) => {
      if (this.process !== child) return;
      this.connected = false;
      this.process = null;
      this.lastError = message;
      this.pending?.reject(new Error(message));
      this.pending = null;
    };
    child.on('error', (error) => fail(`SONY_BRIDGE_START: ${error.message}. Windows 실행 차단 정책과 Sony 런타임을 확인하세요.`));
    child.on('exit', (code) => fail(`SONY_BRIDGE_EXIT: ${code}. 카메라 연결과 SDK 런타임을 확인하세요.`));
    // Native property diagnostics belong in server-error.log. A diagnostic line
    // is not a failed camera command and must not replace its actual error.
    child.stderr.on('data', (data) => { console.error(String(data).trimEnd()); });
    createInterface({ input: child.stdout }).on('line', (line) => {
      let reply;
      try { reply = JSON.parse(line); } catch { return; }
      if (reply.event === 'disconnected') {
        this.connected = false;
        this.lastError = '카메라 연결이 끊어졌습니다.';
      }
      if (!this.pending || reply.id !== this.pending.id) return;
      const pending = this.pending;
      this.pending = null;
      if (reply.ok) pending.resolve(reply);
      else { this.lastError = reply.error || 'SONY_CAMERA_ERROR'; pending.reject(new Error(this.lastError)); }
    });
  }

  command(command, args = [], timeout = 15000) {
    const run = async () => {
      await this.closing;
      this.start();
      const id = String(++this.sequence);
      for (const value of args) {
        if (/[\t\r\n]/.test(value)) throw new Error('INVALID_CAMERA_ARGUMENT');
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending = null;
          this.connected = false;
          this.process?.kill();
          reject(new Error('CAMERA_TIMEOUT: 촬영 여부를 확인한 뒤 운영자에게 재촬영을 요청하세요.'));
        }, timeout);
        this.pending = {
          id,
          resolve: (value) => { clearTimeout(timer); resolve(value); },
          reject: (error) => { clearTimeout(timer); reject(error); },
        };
        this.process.stdin.write([id, command, ...args].join('\t') + '\n', (error) => {
          if (error && this.pending?.id === id) this.pending.reject(error);
        });
      });
    };
    const task = this.tail.then(run, run);
    this.tail = task.catch(() => undefined);
    return task;
  }

  async connect() {
    const reply = await this.command('connect', [], 60000);
    this.connected = true;
    this.model = reply.model;
    this.lastError = '';
    return this.status();
  }
  status() { return { connected: this.connected, model: this.model, error: this.lastError }; }
  async capture(directory) {
    if (!this.connected) throw new Error('CAMERA_NOT_CONNECTED');
    try { return await this.command('capture', [directory], 60000); }
    catch (error) { this.close(); this.lastError = error.message; throw error; }
  }
  async liveview(file) {
    if (!this.connected) throw new Error('CAMERA_NOT_CONNECTED');
    return this.command('liveview', [file], 5000);
  }
  close() {
    const child = this.process;
    this.process = null;
    this.connected = false;
    const pending = this.pending;
    this.pending = null;
    pending?.reject(new Error('CAMERA_CLOSED'));
    if (!child) return this.closing;
    // EOF lets the native bridge call Disconnect/Release before it exits.
    // Killing it immediately can leave the camera's USB session open (0x8210).
    this.closing = new Promise((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) { resolve(); return; }
      const timer = setTimeout(() => { child.kill(); }, 3000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
      child.stdin.end();
    });
    return this.closing;
  }
}
