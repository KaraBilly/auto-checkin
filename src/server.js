/**
 * 进程入口：Node HTTP 服务 + 内置定时任务。
 *
 * 平台模块是按 Cloudflare Worker 的 fetch(request, env, ctx) 写的，
 * 这里负责把 node:http 的请求转成 Request、把 Response 写回去。
 */

import { createServer } from 'node:http';
import { loadConfig } from './config.js';
import { FileKV } from './kv.js';
import { Scheduler } from './scheduler.js';
import { loadAutoEnabled, loadCronSetting } from './settings.js';
import app, { runAll } from './app.js';

const MAX_BODY = 1024 * 1024;

const { server: cfg, env } = loadConfig();
process.env.TZ = cfg.timezone;

const kv = new FileKV(cfg.kvFile);
await kv.ready();
const runtimeEnv = { ...env, KV: kv };

// 页面保存过时间就以它为准，否则用环境变量；页面开关关掉自动签到就整段清空
const savedCron = await loadCronSetting(runtimeEnv);
const autoEnabled = (await loadAutoEnabled(runtimeEnv)) !== '0';
const schedules = autoEnabled ? (savedCron ? [savedCron] : cfg.schedules) : [];

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function toRequest(req) {
  const url = `http://${req.headers.host || `${cfg.host}:${cfg.port}`}${req.url}`;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (key === 'content-length' || key === 'transfer-encoding') continue;
    if (Array.isArray(value)) value.forEach((item) => headers.append(key, item));
    else if (value !== undefined) headers.set(key, value);
  }

  const init = { method: req.method, headers };
  if (req.method !== 'GET' && req.method !== 'HEAD') init.body = await readBody(req);
  return new Request(url, init);
}

async function writeResponse(res, response) {
  const headers = {};
  response.headers.forEach((value, key) => {
    headers[key] = value;
  });
  const body = Buffer.from(await response.arrayBuffer());
  res.writeHead(response.status, headers);
  res.end(body);
}

const ctx = {
  waitUntil(promise) {
    Promise.resolve(promise).catch((err) => console.error('[waitUntil]', err.message || err));
  },
};

const server = createServer(async (req, res) => {
  try {
    const response = await app.fetch(await toRequest(req), runtimeEnv, ctx);
    await writeResponse(res, response);
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('[http]', err.message || err);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: String(err.message || err) }));
  }
});

const origin = `http://127.0.0.1:${cfg.port}`;

function summarize(result) {
  const lines = [];
  for (const key of ['trae', 'wb', 'qoder', 'minimax']) {
    const data = result[key];
    if (!data) continue;
    if (data.error) {
      lines.push(`[cron] ${key}: ${data.error}`);
      continue;
    }
    const results = Array.isArray(data.results) ? data.results : [];
    const count = (state) => results.filter((r) => r.state === state).length;
    lines.push(
      `[cron] ${key}: 账号 ${results.length}，新签 ${count('checked')}，已签 ${count('already') + count('skipped')}，失败 ${count('error') + count('token_dead')}`
    );
  }
  if (result.notifyError) lines.push(`[cron] 通知发送失败：${result.notifyError.join('；')}`);
  return lines.join('\n');
}

let running = false;

async function runScheduled(reason) {
  if (running) {
    console.log(`[cron] ${reason} 触发，但上一轮还没跑完，跳过`);
    return;
  }
  running = true;
  console.log(`[cron] ${reason} 触发，开始签到`);
  try {
    console.log(summarize(await runAll(runtimeEnv, origin, false)));
  } catch (err) {
    console.error('[cron] 签到失败：', err.message || err);
  } finally {
    running = false;
  }
}

const scheduler = new Scheduler({
  schedules,
  timezone: cfg.timezone,
  onTick: (expression) => runScheduled(expression),
});
runtimeEnv.SCHEDULER = { timezone: cfg.timezone, update: (list) => scheduler.setSchedules(list) };

server.listen(cfg.port, cfg.host, () => {
  console.log(`签到服务已启动：http://${cfg.host === '0.0.0.0' ? 'localhost' : cfg.host}:${cfg.port}`);
  console.log(`数据目录：${cfg.dataDir}`);
  console.log(
    `时区：${cfg.timezone}，定时：${
      autoEnabled
        ? schedules.join(' | ') + (savedCron ? '（来自页面设置）' : '')
        : '自动签到已关闭（页面开关）'
    }`
  );
  scheduler.start();
  if (cfg.runOnStart && autoEnabled) runScheduled('启动补签');
  else if (cfg.runOnStart) console.log('[cron] 自动签到已关闭，跳过启动补签');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    scheduler.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
