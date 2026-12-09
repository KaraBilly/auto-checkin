/**
 * 文件版 KV：接口与 Cloudflare KV 的 get / put / delete / list 对齐，
 * 好让平台模块原样运行。数据落在 DATA_DIR/kv.json，写入走临时文件 + rename。
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export class FileKV {
  constructor(file) {
    this.file = file;
    this.data = null;
    this.queue = Promise.resolve();
  }

  async ready() {
    if (this.data) return this.data;
    try {
      const text = await readFile(this.file, 'utf8');
      const parsed = JSON.parse(text);
      this.data = parsed && typeof parsed === 'object' ? parsed : {};
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      this.data = {};
    }
    return this.data;
  }

  /** 串行化所有写操作，避免并发请求互相覆盖 */
  write(fn) {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {});
    return next;
  }

  async flush() {
    const snapshot = JSON.stringify(this.data ?? {}, null, 2);
    const tmp = `${this.file}.tmp`;
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(tmp, snapshot, { mode: 0o600 });
    await rename(tmp, this.file);
  }

  live(entry, now) {
    if (!entry) return null;
    if (entry.e && entry.e <= now) return null;
    return entry;
  }

  async get(key) {
    const data = await this.ready();
    const entry = this.live(data[key], Date.now());
    return entry ? String(entry.v) : null;
  }

  async put(key, value, options = {}) {
    const ttl = Number(options?.expirationTtl || 0);
    if (ttl && !(ttl >= 60)) {
      throw new Error('expirationTtl 至少 60 秒');
    }
    return this.write(async () => {
      await this.ready();
      this.data[key] = { v: String(value), e: ttl ? Date.now() + ttl * 1000 : 0 };
      await this.flush();
    });
  }

  async delete(key) {
    return this.write(async () => {
      await this.ready();
      if (key in this.data) {
        delete this.data[key];
        await this.flush();
      }
    });
  }

  async list(options = {}) {
    const data = await this.ready();
    const prefix = String(options?.prefix || '');
    const now = Date.now();
    const keys = Object.keys(data)
      .filter((key) => key.startsWith(prefix) && this.live(data[key], now))
      .sort()
      .map((name) => ({ name }));
    return { keys, list_complete: true };
  }
}
