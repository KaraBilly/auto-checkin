/**
 * 外壳：把共享 KV 翻译成各平台认识的 env，按路径前缀分发请求，渲染控制台。
 *
 * 路由：
 *   /                     控制台（Trae / WorkBuddy / Qoder / MiniMax Code 四个标签页）
 *   /cron                 定时入口，四个平台依次签到
 *   /api/ping             密码校验
 *   /api/run-all          四个平台一起签
 *   /api/settings         自动签到时间读写（保存后热生效）
 *   /api/notify           通知配置读写
 *   /trae/api/*           Trae 的管理接口
 *   /wb/api/*             WorkBuddy 的管理接口
 *   /qoder/api/*          Qoder 的管理接口
 *   /minimax/api/*        MiniMax Code 的管理接口
 *   /oauth/callback       Trae 扫码回调（授权链接里写死这个路径，必须在根）
 */

import Trae from './platforms/trae.js';
import WorkBuddy from './platforms/workbuddy.js';
import Qoder from './platforms/qoder.js';
import Minimax from './platforms/minimax.js';
import { kvFor } from './kvscope.js';
import { PAGE } from './console.js';
import { cronFromTime, loadAutoEnabled, loadCronSetting, saveAutoEnabled, saveCronSetting, timeFromCron } from './settings.js';
import {
  PROVIDERS,
  QQ_OPENID_HELPER,
  loadNotifyConfig,
  normalizeNotifyBody,
  notifyChannels,
  notifyConfigForUi,
  notifyRun,
  saveNotifyConfig,
} from './notify.js';

/* ---------------- 绑定适配 ---------------- */

function traeEnv(env) {
  return {
    TRAE_KV: kvFor(env, 'trae:'),
    TRAE_MASTER_KEY: env.MASTER_KEY,
    ADMIN_TOKEN: env.ADMIN_TOKEN,
    CRON_SECRET: env.CRON_SECRET,
  };
}

function wbEnv(env) {
  return {
    WB_KV: kvFor(env, 'wb:'),
    WB_MASTER_KEY: env.MASTER_KEY,
    ADMIN_TOKEN: env.ADMIN_TOKEN,
    CRON_SECRET: env.CRON_SECRET,
  };
}

function qoderEnv(env) {
  return {
    QODER_KV: kvFor(env, 'qoder:'),
    QODER_MASTER_KEY: env.MASTER_KEY,
    ADMIN_TOKEN: env.ADMIN_TOKEN,
    CRON_SECRET: env.CRON_SECRET,
    // UMID 三件套（可选）：让请求看起来来自一台真实客户端。
    // 由本机 Qoder 客户端 / qodercli 的 runtime-info 组件生成，服务端造不出来。
    QODER_MACHINE_TOKEN: env.QODER_MACHINE_TOKEN,
    QODER_MACHINE_CODE: env.QODER_MACHINE_CODE,
    QODER_MACHINE_TYPE: env.QODER_MACHINE_TYPE,
  };
}

function minimaxEnv(env) {
  return {
    MINIMAX_KV: kvFor(env, 'minimax:'),
    MINIMAX_MASTER_KEY: env.MASTER_KEY,
    ADMIN_TOKEN: env.ADMIN_TOKEN,
    CRON_SECRET: env.CRON_SECRET,
    MINIMAX_DESKTOP_VERSION: env.MINIMAX_DESKTOP_VERSION,
  };
}

const PLATFORMS = [
  ['trae', Trae, traeEnv],
  ['wb', WorkBuddy, wbEnv],
  ['qoder', Qoder, qoderEnv],
  ['minimax', Minimax, minimaxEnv],
];

/* ---------------- 通用响应与鉴权 ---------------- */

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function htmlResponse(body, status = 200) {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function safeEqual(a, b) {
  const x = new TextEncoder().encode(String(a ?? ''));
  const y = new TextEncoder().encode(String(b ?? ''));
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function requireAdmin(request, env) {
  const url = new URL(request.url);
  const given =
    request.headers.get('X-Admin-Token') ||
    (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '') ||
    url.searchParams.get('token');
  if (!env.ADMIN_TOKEN) return { ok: false, res: json({ error: '未配置 ADMIN_TOKEN' }, 500) };
  if (!safeEqual(given, env.ADMIN_TOKEN)) return { ok: false, res: json({ error: '登录密码不正确' }, 401) };
  return { ok: true };
}

function requireCron(request, env) {
  const secret = env.CRON_SECRET || env.ADMIN_TOKEN;
  const url = new URL(request.url);
  const given = request.headers.get('X-Cron-Secret') || url.searchParams.get('key');
  if (!secret) return { ok: false, res: json({ error: '未配置 CRON_SECRET / ADMIN_TOKEN' }, 500) };
  if (!safeEqual(given, secret)) return { ok: false, res: json({ error: '口令不对' }, 401) };
  return { ok: true };
}

/** 子模块只认 request.url 上的 path，这里按前缀改写后转发 */
async function repath(request, path) {
  const u = new URL(request.url);
  u.pathname = path || '/';
  const init = { method: request.method, headers: request.headers };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.arrayBuffer();
  }
  return new Request(u.toString(), init);
}

/** 以内部请求的方式驱动某个平台的 /api/run，拿到它的汇总 */
async function runPlatform(mod, env, origin, force) {
  const target = new URL('/api/run' + (force ? '?force=1' : ''), origin);
  const req = new Request(target.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Token': String(env.ADMIN_TOKEN || '') },
    body: '{}',
  });
  const res = await mod.fetch(req, env, { waitUntil() {} });
  const data = await res.json().catch(() => ({ error: 'HTTP ' + res.status }));
  return data;
}

async function runAll(env, origin, force) {
  const out = {};
  for (const [key, mod, toEnv] of PLATFORMS) {
    try {
      out[key] = await runPlatform(mod, toEnv(env), origin, force);
    } catch (err) {
      out[key] = { error: err.message || String(err) };
    }
  }
  const result = {
    at: new Date(Date.now() + 8 * 3600e3).toISOString().replace('Z', ' +08:00'),
    ...out,
  };
  // 通知放在最后：失败只记一笔，不能影响签到结果
  try {
    const n = await notifyRun(env, result);
    if (n && n.errors) result.notifyError = n.errors;
  } catch (err) {
    result.notifyError = [String(err.message || err)];
  }
  return result;
}

export { runAll };

/* ---------------- 入口 ---------------- */

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();

    try {
      if (path === '/' || path === '/index.html') return htmlResponse(PAGE);

      if (path === '/cron') {
        const c = requireCron(request, env);
        if (!c.ok) return c.res;
        if ((await loadAutoEnabled(env)) === '0') {
          return json({ skipped: true, reason: '自动签到已关闭' });
        }
        return json(await runAll(env, url.origin, false));
      }

      // Trae 的授权链接里回调地址写死为 <origin>/oauth/callback，必须留在根路径
      if (path === '/oauth/callback' && method === 'GET') return await Trae.fetch(request, traeEnv(env), ctx);
      if (path === '/oauth/probe') {
        return new Response('ok', { headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
      }

      if (path === '/api/ping' && method === 'GET') {
        const a = requireAdmin(request, env);
        return a.ok ? json({ ok: true }) : a.res;
      }

      if (path === '/api/run-all' && method === 'POST') {
        const a = requireAdmin(request, env);
        if (!a.ok) return a.res;
        const force = url.searchParams.get('force') === '1';
        return json(await runAll(env, url.origin, force));
      }

      // 本机脚本：用 WebSocket 抓 user_openid（不需要域名/备案）
      if (path === '/qq/openid-helper.mjs' && method === 'GET') {
        return new Response(QQ_OPENID_HELPER, {
          headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' },
        });
      }

      // 自动签到：读当前生效值（时间 + 开关）/ 保存（保存后热更新调度器，重启也保持）
      if (path === '/api/settings' && method === 'GET') {
        const a = requireAdmin(request, env);
        if (!a.ok) return a.res;
        const saved = await loadCronSetting(env);
        const autoSaved = await loadAutoEnabled(env);
        const raw = saved || String(env.CRON_SCHEDULE || '').trim() || '10 8 * * *';
        return json({
          timezone: env.TZ || 'Asia/Shanghai',
          time: timeFromCron(raw),
          cron: raw,
          fromPage: !!saved,
          auto: autoSaved !== '0',
        });
      }

      if (path === '/api/settings' && method === 'POST') {
        const a = requireAdmin(request, env);
        if (!a.ok) return a.res;
        const body = await request.json().catch(() => ({}));
        const auto = body.auto !== false;
        let cron = null;
        if (body.time) {
          try {
            cron = cronFromTime(body.time);
          } catch (err) {
            return json({ error: err.message || String(err) }, 400);
          }
        } else if (auto) {
          return json({ error: '先选一个时间。' }, 400);
        }
        if (cron) await saveCronSetting(env, cron);
        await saveAutoEnabled(env, auto);
        const saved = await loadCronSetting(env);
        const raw = saved || String(env.CRON_SCHEDULE || '').trim() || '10 8 * * *';
        // 关掉就把调度清空，开了按当前生效时间排；Worker 上没有内置调度器，这一步是空操作
        await env.SCHEDULER?.update?.(auto ? [raw] : []);
        return json({ ok: true, auto, cron: raw, time: timeFromCron(raw), timezone: env.TZ || 'Asia/Shanghai' });
      }

      // 通知配置：读（脱敏）/ 写
      if (path === '/api/notify' && method === 'GET') {
        const a = requireAdmin(request, env);
        if (!a.ok) return a.res;
        return json(await notifyConfigForUi(env));
      }

      if (path === '/api/notify' && method === 'POST') {
        const a = requireAdmin(request, env);
        if (!a.ok) return a.res;
        const body = await request.json().catch(() => ({}));
        const cfg = normalizeNotifyBody(body, await loadNotifyConfig(env));
        const missing = PROVIDERS
          .filter((p) => cfg[p.key] && cfg[p.key].enabled !== false && !p.channel(cfg))
          .map((p) => p.name);
        if (missing.length) {
          return json({ error: '还没填全：' + missing.join('、') + '。填全再保存，或取消启用。' }, 400);
        }
        await saveNotifyConfig(env, cfg);

        const ch = await notifyChannels(env);
        return json({ ok: true, channels: Object.keys(ch) });
      }

      // 按当前配置发一条示例通知，用来验证填得对不对（不用等定时任务）
      if (path === '/api/notify/test' && method === 'POST') {
        const a = requireAdmin(request, env);
        if (!a.ok) return a.res;
        const ch = await notifyChannels(env);
        if (!Object.keys(ch).length) {
          return json({ error: '还没有配置通知渠道：先在页面里把 Telegram / QQ 机器人 / 飞书机器人填好' }, 400);
        }
        const demo = {
          at: new Date(Date.now() + 8 * 3600e3).toISOString().replace('Z', ' +08:00'),
          trae: { results: [{ label: '示例账号', state: 'checked', msg: '+50 积分' }] },
          wb: { results: [{ label: '示例主号', state: 'skipped', msg: '今日已完成' }] },
          qoder: { results: [{ label: '示例号', state: 'checked', msg: '领取成功 +100 credits' }] },
          minimax: { results: [{ label: '示例号', state: 'checked', msg: '签到成功，+100 积分（第 3 天）' }] },
        };
        const r = await notifyRun(env, demo);
        return json({ ...r, channels: Object.keys(ch) });
      }

      // 平台命名空间：/<平台>/api/* → 模块内的 /api/*
      const prefixes = { trae: 5, wb: 3, qoder: 6, minimax: 8 };
      for (const [key, mod, toEnv] of PLATFORMS) {
        if (path === '/' + key) return Response.redirect(url.origin + '/', 302);
        if (path.startsWith(`/${key}/`)) {
          return await mod.fetch(await repath(request, path.slice(prefixes[key]) || '/'), toEnv(env), ctx);
        }
      }

      return json({ error: 'not found' }, 404);
    } catch (e) {
      return json({ error: e.message || String(e) }, 500);
    }
  },

  /** 定时任务到点自动跑：四个平台依次签到，互不影响；页面开关关掉时直接跳过 */
  async scheduled(event, env, ctx) {
    if ((await loadAutoEnabled(env)) === '0') return;
    ctx.waitUntil(
      (async () => {
        const pending = [];
        const sink = { waitUntil: (p) => pending.push(p) };
        for (const [, mod, toEnv] of PLATFORMS) {
          try {
            await mod.scheduled({}, toEnv(env), sink);
          } catch {
            /* 一个平台整体失败不影响另一个 */
          }
        }
        await Promise.allSettled(pending);
      })()
    );
  },
};
