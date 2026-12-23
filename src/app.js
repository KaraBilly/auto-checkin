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
  notifyTokenAlerts,
  notifyCreditAlerts,
  saveNotifyConfig,
} from './notify.js';
import { DEFAULT_WARN_DAYS, summarizeTokenAlerts, warnDaysOf } from './token-expiry.js';
import { creditWarnDaysOf, summarizeCreditExpiry } from './credit-expiry.js';

/* ---------------- 绑定适配 ---------------- */

function traeEnv(env) {
  return {
    TRAE_KV: kvFor(env, 'trae:'),
    TRAE_MASTER_KEY: env.MASTER_KEY,
    ADMIN_TOKEN: env.ADMIN_TOKEN,
    CRON_SECRET: env.CRON_SECRET,
    TOKEN_EXPIRY_WARN_DAYS: env.TOKEN_EXPIRY_WARN_DAYS,
    CREDIT_EXPIRY_WARN_DAYS: env.CREDIT_EXPIRY_WARN_DAYS,
  };
}

function wbEnv(env) {
  return {
    WB_KV: kvFor(env, 'wb:'),
    WB_MASTER_KEY: env.MASTER_KEY,
    ADMIN_TOKEN: env.ADMIN_TOKEN,
    CRON_SECRET: env.CRON_SECRET,
    TOKEN_EXPIRY_WARN_DAYS: env.TOKEN_EXPIRY_WARN_DAYS,
    CREDIT_EXPIRY_WARN_DAYS: env.CREDIT_EXPIRY_WARN_DAYS,
  };
}

function qoderEnv(env) {
  return {
    QODER_KV: kvFor(env, 'qoder:'),
    QODER_MASTER_KEY: env.MASTER_KEY,
    ADMIN_TOKEN: env.ADMIN_TOKEN,
    CRON_SECRET: env.CRON_SECRET,
    TOKEN_EXPIRY_WARN_DAYS: env.TOKEN_EXPIRY_WARN_DAYS,
    CREDIT_EXPIRY_WARN_DAYS: env.CREDIT_EXPIRY_WARN_DAYS,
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
    TOKEN_EXPIRY_WARN_DAYS: env.TOKEN_EXPIRY_WARN_DAYS,
    CREDIT_EXPIRY_WARN_DAYS: env.CREDIT_EXPIRY_WARN_DAYS,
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

/** 以内部请求读某平台的账号列表 */
async function listPlatform(mod, env, origin) {
  const target = new URL('/api/list', origin);
  const req = new Request(target.toString(), {
    method: 'GET',
    headers: { 'X-Admin-Token': String(env.ADMIN_TOKEN || '') },
  });
  const res = await mod.fetch(req, env, { waitUntil() {} });
  const data = await res.json().catch(() => ({ error: 'HTTP ' + res.status }));
  return data;
}

/** 汇总四个平台里令牌已过期 / 即将过期的账号，供网页横幅与飞书通知共用 */
async function collectTokenAlerts(env, origin) {
  const { alerts } = await collectTokenSnapshot(env, origin);
  return alerts;
}

/**
 * 一次读取四个平台的账号，产出：
 *   alerts  需要提醒的账号（已过期 / 已进入提醒窗口）
 *   all     所有账号的令牌摘要（含未识别），用于按平台统计「N 天内多少要过期」
 */
async function collectTokenSnapshot(env, origin) {
  const alerts = [];
  const all = [];
  for (const [key, mod, toEnv] of PLATFORMS) {
    let data;
    try {
      data = await listPlatform(mod, toEnv(env), origin);
    } catch {
      continue;
    }
    for (const a of Array.isArray(data?.accounts) ? data.accounts : []) {
      const dead = a.lastState === 'token_dead' || a.tokenState === 'expired';
      const expiring = a.tokenState === 'expiring';
      const item = {
        platform: key,
        id: a.id,
        label: a.label,
        tokenState: dead ? 'expired' : expiring ? 'expiring' : a.tokenState || 'unknown',
        tokenLevel: dead ? 'expired' : a.tokenLevel || '',
        tokenExpiresAt: a.tokenExpiresAt || null,
        accessExpiresAt: a.accessExpiresAt || null,
        tokenRemainingMs: a.tokenRemainingMs ?? null,
        lastState: a.lastState || '',
        lastMsg: a.lastMsg || '',
      };
      all.push(item);
      if (dead || expiring) alerts.push(item);
    }
  }
  return { alerts, all };
}

/** 按平台统计未来 N 天内会过期的令牌数量（默认 7 天，可由 TOKEN_EXPIRY_WARN_DAYS 覆盖） */
async function collectTokenSummary(env, origin, days) {
  const n = Number(days) > 0 ? Number(days) : warnDaysOf(env);
  const { alerts, all } = await collectTokenSnapshot(env, origin);
  // summary 按所有账号算：已过期 / N 天内即将过期 / 未识别到期时间
  const summary = summarizeTokenAlerts(all, { days: n });
  return { ...summary, alerts };
}

/** 以内部请求读取某平台的积分包（剩余数量 + 到期时间） */
async function creditsPlatform(mod, env, origin) {
  const target = new URL('/api/credits', origin);
  const req = new Request(target.toString(), {
    method: 'GET',
    headers: { 'X-Admin-Token': String(env.ADMIN_TOKEN || '') },
  });
  const res = await mod.fetch(req, env, { waitUntil() {} });
  const data = await res.json().catch(() => ({ error: 'HTTP ' + res.status }));
  if (data?.error) throw new Error(String(data.error));
  return Array.isArray(data?.accounts) ? data.accounts : [];
}

/** 汇总四个平台所有账号的积分包，用于网页汇总条与积分过期通知 */
async function collectCreditSnapshot(env, origin) {
  const accounts = [];
  for (const [key, mod, toEnv] of PLATFORMS) {
    let rows;
    try {
      rows = await creditsPlatform(mod, toEnv(env), origin);
    } catch (e) {
      accounts.push({ platform: key, id: '', label: '', packs: [], error: e.message || String(e) });
      continue;
    }
    for (const a of rows) {
      accounts.push({
        platform: key,
        id: a.id || '',
        label: a.label || a.id || '',
        packs: Array.isArray(a.packs) ? a.packs : [],
        ...(a.error ? { error: a.error } : {}),
      });
    }
  }
  return accounts;
}

/** 按平台统计未来 N 天内会过期的积分（默认 7 天，可由 CREDIT_EXPIRY_WARN_DAYS 覆盖） */
async function collectCreditSummary(env, origin, days) {
  const n = Number(days) > 0 ? Number(days) : creditWarnDaysOf(env);
  const accounts = await collectCreditSnapshot(env, origin);
  return summarizeCreditExpiry(accounts, { days: n });
}

/** 积分即将过期时提醒：同一天同一份汇总只发一次，内容变了（有新增临期积分）会再发 */
async function checkCreditAlerts(env, origin) {
  const days = creditWarnDaysOf(env);
  const accounts = await collectCreditSnapshot(env, origin);
  const summary = summarizeCreditExpiry(accounts, { days });
  const hot = summary.platforms.some((p) => p.expiringCredits > 0 || p.expiredCredits > 0);
  if (!hot) return { skipped: true, summary, notified: 0 };

  const kv = kvFor(env, 'alerts:');
  let sent = {};
  try {
    const raw = await kv.get('credit-sent');
    if (raw) sent = JSON.parse(raw) || {};
  } catch {
    sent = {};
  }
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const sig = summary.platforms
    .map((p) => `${p.platform}:${p.expiringCredits}:${p.expiredCredits}:${p.expiringPackages}`)
    .join('|');
  if (sent.date === today && sent.sig === sig) return { skipped: true, summary, notified: 0 };

  const r = await notifyCreditAlerts(env, accounts, { days, summary: summary.platforms });
  if (!r.skipped && !r.errors) {
    await kv.put('credit-sent', JSON.stringify({ date: today, sig, at: Date.now() }));
  }
  return { ...r, summary, notified: 1 };
}

/** 同一账号同一天、同一级别只提醒一次；级别升级（如即将过期 → 已过期）当天也会再提醒 */
async function checkTokenAlerts(env, origin) {
  const { alerts, all } = await collectTokenSnapshot(env, origin);
  if (!alerts.length) return { skipped: true, alerts: [] };
  const days = warnDaysOf(env);
  const summary = summarizeTokenAlerts(all, { days });

  const kv = kvFor(env, 'alerts:');
  let sent = {};
  try {
    const raw = await kv.get('sent');
    if (raw) sent = JSON.parse(raw) || {};
  } catch {
    sent = {};
  }
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const keyOf = (a) => a.platform + ':' + a.id;
  const fresh = alerts.filter((a) => {
    const prev = sent[keyOf(a)];
    return !prev || prev.date !== today || prev.level !== a.tokenLevel;
  });
  if (!fresh.length) return { skipped: true, alerts, notified: 0 };

  const r = await notifyTokenAlerts(env, fresh, { days, summary: summary.platforms });
  // 没配通知渠道或渠道全失败时先不记账，下次还会再试
  if (!r.skipped && !r.errors) {
    const now = Date.now();
    for (const a of fresh) sent[keyOf(a)] = { date: today, level: a.tokenLevel, at: now };
    // 清理已删除账号的旧记录，避免 KV 越积越大
    const live = new Set(alerts.map(keyOf));
    for (const k of Object.keys(sent)) if (!live.has(k)) delete sent[k];
    await kv.put('sent', JSON.stringify(sent));
  }
  return { ...r, alerts, notified: fresh.length };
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
  // 令牌过期提醒单独走一条：只在有临期/已失效账号时发送，按天去重
  try {
    const t = await checkTokenAlerts(env, origin);
    if (t.alerts?.length) {
      result.tokenAlerts = { count: t.alerts.length, notified: t.notified || 0 };
      if (t.errors) result.tokenNotifyError = t.errors;
    }
  } catch (err) {
    result.tokenNotifyError = [String(err.message || err)];
  }
  // 积分过期提醒：只在有临期/已过期积分时发送，按天去重
  try {
    const c = await checkCreditAlerts(env, origin);
    const total = c.summary?.totals || {};
    if (Number(total.expiringCredits || 0) > 0 || Number(total.expiredCredits || 0) > 0) {
      result.creditAlerts = {
        expiringCredits: total.expiringCredits,
        expiredCredits: total.expiredCredits,
        notified: c.notified || 0,
      };
      if (c.errors) result.creditNotifyError = c.errors;
    }
  } catch (err) {
    result.creditNotifyError = [String(err.message || err)];
  }
  return result;
}

export { runAll, collectTokenAlerts, checkTokenAlerts, collectCreditSnapshot, collectCreditSummary, checkCreditAlerts };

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

      // 当前令牌过期提醒列表（网页横幅与外部查询共用）
      if (path === '/api/token-alerts' && method === 'GET') {
        const a = requireAdmin(request, env);
        if (!a.ok) return a.res;
        const days = Number(url.searchParams.get('days')) || warnDaysOf(env);
        const snap = await collectTokenSummary(env, url.origin, days);
        return json({
          warningDays: warnDaysOf(env),
          days: snap.days,
          summary: snap.platforms,
          totals: snap.totals,
          alerts: snap.alerts,
        });
      }

      // 积分过期汇总（网页汇总条与外部查询共用）：每个平台 N 天内有多少积分会过期
      if (path === '/api/credit-expiry' && method === 'GET') {
        const a = requireAdmin(request, env);
        if (!a.ok) return a.res;
        const days = Number(url.searchParams.get('days')) || creditWarnDaysOf(env);
        const snap = await collectCreditSummary(env, url.origin, days);
        return json({
          warningDays: creditWarnDaysOf(env),
          days: snap.days,
          summary: snap.platforms,
          totals: snap.totals,
          expiring: snap.expiring,
        });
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
        try {
          await checkTokenAlerts(env, 'http://internal');
        } catch {
          /* 提醒失败不影响签到 */
        }
        try {
          await checkCreditAlerts(env, 'http://internal');
        } catch {
          /* 提醒失败不影响签到 */
        }
      })()
    );
  },
};
