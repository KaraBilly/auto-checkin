/**
 * 签到结果通知：provider 架构。
 *
 * 每个渠道（Telegram / QQ 机器人 / 飞书机器人）是一个 provider：
 * 字段、提示、环境变量默认值、可用性判断、发送逻辑都挂在它身上，
 * 页面和 /api/notify 都从 PROVIDERS 生成，加新渠道不用改页面。
 *
 * 配置存文件 KV（notify: 前缀，加密），环境变量只作为「还没在页面配过」时的默认值。
 */

import { kvFor } from "./kvscope.js";
import { formatTokenAlerts } from "./token-expiry.js";
import { formatCreditAlerts } from "./credit-expiry.js";

const NOTIFY_TIMEOUT = 12000;

/* 本机抓 openid 的脚本，从 /qq/openid-helper.mjs 下载 */
const QQ_OPENID_HELPER = `#!/usr/bin/env node
/**
 * 取 QQ 机器人给你的 user_openid
 *
 * 用法： node openid-helper.mjs <AppID> <AppSecret>
 *
 * 原理：WebSocket 是客户端主动往外连，不需要域名、不需要备案。
 * 连上后用 intents(1<<25) 订阅「私聊 / 群里 @」事件，你给机器人发一条消息，
 * 脚本从事件里取出 author.user_openid 打印出来，然后自己退出。
 *
 * 只依赖 Node 18+（内置 fetch 和 WebSocket）。
 */
const [appId, secret] = process.argv.slice(2);

if (!appId || !secret) {
  console.error('用法: node openid-helper.mjs <AppID> <AppSecret>');
  process.exit(1);
}

const TOKEN_URL = 'https://bots.qq.com/app/getAppAccessToken';
const API = 'https://api.sgroup.qq.com';
const INTENTS_GROUP_AND_C2C = 1 << 25;

async function main() {
  console.log('1/3 换取 access_token…');
  const tr = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ appId, clientSecret: secret }),
  });
  const tj = await tr.json().catch(() => ({}));
  if (!tj.access_token) {
    console.error('✗ 换取 token 失败：' + JSON.stringify(tj));
    console.error('  检查 AppID / AppSecret 是否正确。');
    process.exit(1);
  }

  console.log('2/3 获取 WebSocket 网关…');
  const gr = await fetch(API + '/gateway', {
    headers: { authorization: 'QQBot ' + tj.access_token },
  });
  const gj = await gr.json().catch(() => ({}));
  if (!gj.url) {
    console.error('✗ 获取网关失败：' + JSON.stringify(gj));
    process.exit(1);
  }

  console.log('3/3 已连接，请现在用手机 QQ 给机器人发一条私聊消息…');
  console.log('    （60 秒内有效，收到后脚本会自己退出）');
  console.log('');

  const ws = new WebSocket(gj.url);
  let seq = null;
  let heartbeat = null;
  const timer = setTimeout(() => {
    console.error('✗ 超时：60 秒内没收到消息。');
    console.error('  确认机器人已开通「私聊消息」权限，并且是直接私聊它。');
    cleanup(1);
  }, 60000);

  function cleanup(code) {
    clearTimeout(timer);
    if (heartbeat) clearInterval(heartbeat);
    try { ws.close(); } catch (e) {}
    setTimeout(() => process.exit(code), 80);
  }

  ws.onopen = () => console.log('   连接已建立，等待鉴权…');

  ws.onmessage = (ev) => {
    let p2;
    try { p2 = JSON.parse(ev.data); } catch (e) { return; }
    if (p2.s) seq = p2.s;

    if (p2.op === 10) {
      ws.send(JSON.stringify({
        op: 2,
        d: {
          token: 'QQBot ' + tj.access_token,
          intents: INTENTS_GROUP_AND_C2C,
          shard: [0, 1],
          properties: { $os: 'linux', $browser: 'node', $device: 'node' },
        },
      }));
      heartbeat = setInterval(() => {
        try { ws.send(JSON.stringify({ op: 1, d: seq })); } catch (e) {}
      }, 40000);
      return;
    }

    if (p2.op === 9) {
      console.error('✗ 鉴权失败：intents 没权限。去 q.qq.com 确认机器人开通了「私聊消息」事件。');
      cleanup(1);
      return;
    }

    if (p2.op !== 0 || !p2.t) return;

    if (p2.t === 'READY') {
      console.log('   鉴权通过，正在等你发消息…');
      return;
    }

    const d = p2.d || {};
    const author = d.author || {};
    const oid = author.user_openid || author.member_openid || d.user_openid || '';
    if (oid) {
      console.log('');
      console.log('==============================================');
      console.log('✅ 拿到了 OpenID：');
      console.log('');
      console.log('   ' + oid);
      console.log('');
      console.log('事件类型: ' + p2.t);
      console.log('==============================================');
      console.log('');
      console.log('把上面这串填进签到控制台 → 通知 → QQ 机器人的「OpenID」，保存即可。');
      cleanup(0);
      return;
    }

    console.log('   收到事件 ' + p2.t + '，不是消息事件，继续等…');
  };

  ws.onerror = () => console.error('   连接异常，继续等待…');
}

main().catch((e) => {
  console.error('✗ ' + (e && e.message ? e.message : e));
  process.exit(1);
});
`;

const str = (v) => String(v || '').trim();

/* ---------------- provider 注册表 ---------------- */

const PROVIDERS = [
  {
    key: 'telegram',
    name: 'Telegram',
    fields: [
      { id: 'token', label: 'Bot Token', placeholder: '123456:ABC-DEF...', secret: true },
      { id: 'chatId', label: 'Chat ID', placeholder: '123456789' },
    ],
    tip: '找 <b>@BotFather</b> 发 <code>/newbot</code> 拿 Token；先给 bot 发条消息，再访问 <code>api.telegram.org/bot&lt;token&gt;/getUpdates</code> 取 chat id。',
    env(s) {
      return s('TG_BOT_TOKEN') || s('TG_CHAT_ID')
        ? { enabled: true, token: s('TG_BOT_TOKEN'), chatId: s('TG_CHAT_ID') }
        : null;
    },
    channel(cfg) {
      const t = cfg.telegram || {};
      return t.enabled === true && str(t.token) && str(t.chatId)
        ? { token: str(t.token), chatId: str(t.chatId) }
        : null;
    },
    async send(c, text) {
      const r = await notifyFetch('https://api.telegram.org/bot' + c.token + '/sendMessage', {
        headers: { 'content-type': 'application/json' },
        body: { chat_id: c.chatId, text, disable_web_page_preview: true },
      });
      if (r.status >= 400 || r.json.ok === false) {
        throw new Error('Telegram HTTP ' + r.status + '：' + (r.json.description || r.text.slice(0, 120)));
      }
    },
  },
  {
    key: 'qq',
    name: 'QQ 机器人',
    fields: [
      { id: 'appId', label: 'AppID', placeholder: 'q.qq.com 创建机器人后获得' },
      { id: 'secret', label: 'AppSecret', placeholder: '同一页面的 AppSecret', secret: true },
      { id: 'openid', label: 'OpenID', placeholder: 'user_openid，不是 QQ 号' },
    ],
    tip: '官方对「主动消息」有频次限制，超了会返回错误码。QQ 用户需要在 QQ 客户端机器人设置里打开「允许主动发送消息」。',
    helper: true,
    booleans: ['sandbox'],
    env(s) {
      return s('QQ_APP_ID') || s('QQ_OPENID')
        ? {
            enabled: true,
            appId: s('QQ_APP_ID'),
            secret: s('QQ_APP_SECRET'),
            openid: s('QQ_OPENID'),
            sandbox: /^(1|true|yes)$/i.test(s('QQ_SANDBOX')),
          }
        : null;
    },
    channel(cfg) {
      const q = cfg.qq || {};
      return q.enabled === true && str(q.appId) && str(q.secret) && str(q.openid)
        ? { appId: str(q.appId), secret: str(q.secret), openid: str(q.openid), sandbox: !!q.sandbox }
        : null;
    },
    async send(c, text) {
      const token = await qqAccessToken(c);
      const base = c.sandbox ? 'https://sandbox.api.sgroup.qq.com' : 'https://api.sgroup.qq.com';
      const r = await notifyFetch(base + '/v2/users/' + encodeURIComponent(c.openid) + '/messages', {
        headers: { 'content-type': 'application/json', authorization: 'QQBot ' + token },
        body: { content: text, msg_type: 0 },
      });
      if (r.status >= 400) {
        throw new Error('QQ 发送失败 HTTP ' + r.status + '：' + (r.json.message || r.text.slice(0, 140)));
      }
    },
  },
  {
    key: 'feishu',
    name: '飞书机器人',
    fields: [
      { id: 'webhook', label: 'Webhook 地址', placeholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/…' },
      { id: 'secret', label: '签名密钥', placeholder: '机器人安全设置里的加签密钥（可选）', secret: true, optional: true },
    ],
    tip: '在飞书群里添加自定义机器人，把 Webhook 地址贴进来；机器人开了「签名校验」就把加签密钥一起填上。',
    env(s) {
      return s('FEISHU_WEBHOOK')
        ? { enabled: true, webhook: s('FEISHU_WEBHOOK'), secret: s('FEISHU_SECRET') }
        : null;
    },
    channel(cfg) {
      const f = cfg.feishu || {};
      return f.enabled === true && str(f.webhook)
        ? { webhook: str(f.webhook), secret: str(f.secret) }
        : null;
    },
    async send(c, text) {
      const body = { msg_type: 'text', content: { text } };
      if (c.secret) {
        body.timestamp = String(Math.floor(Date.now() / 1000));
        body.sign = await feishuSign(c.secret, body.timestamp);
      }
      const r = await notifyFetch(c.webhook, { body });
      const code = typeof r.json?.code === 'number' ? r.json.code : r.status >= 400 ? r.status : 0;
      if (code !== 0) {
        throw new Error('飞书 HTTP ' + r.status + '：' + (r.json.msg || r.text.slice(0, 120)));
      }
    },
  },
];

/* ---------------- 配置存取 ---------------- */

/* 通知配置存在 KV 里（加密），环境变量只作为「还没在页面配过」时的默认值 */
const NOTIFY_KEY = 'config';

function envNotifyDefaults(env) {
  const s = (k) => str(env?.[k]);
  const cfg = {};
  for (const p of PROVIDERS) {
    const fromEnv = p.env(s);
    if (fromEnv) cfg[p.key] = fromEnv;
  }
  return cfg;
}

/* 通知配置自带一套加解密：sealRecord 定义在 Trae 模块内部，顶层拿不到，
   而且这里用独立的 HKDF info，和账号记录互不影响。 */
function nvB64(buf) {
  const b = new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < b.length; i++) out += String.fromCharCode(b[i]);
  return btoa(out);
}

function nvUnb64(input) {
  const bin = atob(input);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function nvKey(env, salt) {
  const raw = String(env.MASTER_KEY || '').trim();
  if (!raw) throw new Error('缺少 MASTER_KEY');
  const master = nvUnb64(raw);
  if (master.length !== 32) throw new Error('MASTER_KEY 必须是 32 字节');
  const base = await crypto.subtle.importKey('raw', master, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: new TextEncoder().encode('notify/v1/config') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function nvSeal(env, obj) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await nvKey(env, salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return JSON.stringify({ v: 1, s: nvB64(salt), i: nvB64(iv), d: nvB64(ct) });
}

async function nvOpen(env, text) {
  const box = JSON.parse(text);
  const key = await nvKey(env, nvUnb64(box.s));
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nvUnb64(box.i) }, key, nvUnb64(box.d));
  return JSON.parse(new TextDecoder().decode(pt));
}

async function loadNotifyConfig(env) {
  try {
    const raw = await kvFor(env, 'notify:').get(NOTIFY_KEY);
    if (raw) return await nvOpen(env, raw);
  } catch {
    /* 解不开就当没配过 */
  }
  return envNotifyDefaults(env);
}

async function saveNotifyConfig(env, cfg) {
  await kvFor(env, 'notify:').put(NOTIFY_KEY, await nvSeal(env, cfg));
}

/** POST 的 body → 全量配置：秘密字段留空沿用旧值，普通字段以提交为准 */
function normalizeNotifyBody(body, prev) {
  const out = {};
  for (const p of PROVIDERS) {
    const input = body?.[p.key] || {};
    const old = prev[p.key] || {};
    const cfg = { enabled: input.enabled === true };
    for (const f of p.fields) {
      const v = str(input[f.id]);
      cfg[f.id] = v || (f.secret ? str(old[f.id]) : '');
    }
    for (const b of p.booleans || []) cfg[b] = !!input[b];
    out[p.key] = cfg;
  }
  return out;
}

/** 把配置收敛成「能直接发」的渠道对象 */
async function notifyChannels(env) {
  const cfg = await loadNotifyConfig(env);
  const ch = {};
  for (const p of PROVIDERS) {
    const c = p.channel(cfg);
    if (c) ch[p.key] = c;
  }
  return ch;
}

/** 给前端看：按 provider 描述渲染表单，密码类字段明文回显（接口要 admin token） */
async function notifyConfigForUi(env) {
  const cfg = await loadNotifyConfig(env);
  const providers = PROVIDERS.map((p) => {
    const saved = cfg[p.key] || {};
    return {
      key: p.key,
      name: p.name,
      enabled: saved.enabled === true,
      fields: p.fields.map((f) => {
        const v = saved[f.id];
        return { id: f.id, label: f.label, placeholder: f.placeholder, secret: !!f.secret, value: v ? String(v) : '' };
      }),
      tip: p.tip,
      helper: !!p.helper,
    };
  });
  return { providers, fromEnv: !(await kvFor(env, 'notify:').get(NOTIFY_KEY)) };
}

/* ---------------- 网络与发送 ---------------- */

async function notifyFetch(url, { method = 'POST', headers = {}, body, timeout = NOTIFY_TIMEOUT } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, {
      method,
      headers: { accept: 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await r.text();
    let json = {};
    try { json = text ? JSON.parse(text) : {}; } catch { json = {}; }
    return { status: r.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

/* ---- QQ 官方机器人（HTTP 主动消息，不走 WebSocket） ---- */
let qqToken = null;

async function qqAccessToken(cfg) {
  if (qqToken && qqToken.appId === cfg.appId && qqToken.exp > Date.now()) return qqToken.token;
  const r = await notifyFetch('https://bots.qq.com/app/getAppAccessToken', {
    headers: { 'content-type': 'application/json' },
    body: { appId: cfg.appId, clientSecret: cfg.secret },
  });
  const token = r.json.access_token || r.json.accessToken;
  if (r.status >= 400 || !token) {
    throw new Error('QQ 换 access_token 失败 HTTP ' + r.status + '：' + r.text.slice(0, 140));
  }
  const ttl = Number(r.json.expires_in || r.json.expiresIn || 7200);
  qqToken = { appId: cfg.appId, token, exp: Date.now() + Math.max(60, ttl - 120) * 1000 };
  return token;
}

/* ---- 飞书自定义机器人签名：base64(HMAC-SHA256(key=timestamp+"\n"+secret, msg="")) ---- */
async function feishuSign(secret, ts) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(ts) + '\n' + secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(''));
  return nvB64(sig);
}

/* ---------------- 汇总文本与统一入口 ---------------- */
const PLATFORM_LABEL = { trae: 'Trae', wb: 'WorkBuddy', qoder: 'Qoder', minimax: 'MiniMax Code' };

function tally(d) {
  const rs = Array.isArray(d?.results) ? d.results : [];
  let ok = 0, skip = 0, bad = 0;
  for (const r of rs) {
    if (r.state === 'checked') ok++;
    else if (r.state === 'skipped' || r.state === 'already') skip++;
    else bad++;
  }
  return { ok, skip, bad, total: rs.length };
}

function formatReport(result) {
  const lines = [];
  const at = String(result.at || '').replace(' +08:00', '');
  lines.push('📋 签到完成 · ' + (at ? at.slice(5, 16) : ''));

  let anyBad = false;
  for (const key of ['trae', 'wb', 'qoder', 'minimax']) {
    const d = result[key];
    const name = PLATFORM_LABEL[key];
    if (!d) continue;
    if (d.error) {
      lines.push(`${name}  ❌ ${String(d.error).slice(0, 90)}`);
      anyBad = true;
      continue;
    }
    const t = tally(d);
    if (!t.total) { lines.push(`${name}  — 没有账号`); continue; }
    const mark = t.bad ? '⚠️' : '✅';
    if (t.bad) anyBad = true;
    // 分子用「已处理」= 新签 + 今日已签；否则全是已签时会显示成 0/1，看着像失败
    const done = t.ok + t.skip;
    const extra = [];
    if (t.ok) extra.push(`新签 ${t.ok}`);
    if (t.skip) extra.push(`已签 ${t.skip}`);
    if (t.bad) extra.push(`失败 ${t.bad}`);
    // 只有「全部是新签」时才不写后缀，其余情况都说明清楚
    const suffix = extra.length > 1 || t.skip || t.bad ? ' · ' + extra.join(' · ') : '';
    lines.push(`${name}  ${mark} ${done}/${t.total}${suffix}`);
    for (const r of (d.results || []).slice(0, 6)) {
      if (r.state === 'checked' && r.msg) lines.push('   · ' + r.label + ' ' + String(r.msg).slice(0, 60));
      else if (r.state !== 'checked' && r.state !== 'skipped' && r.msg) {
        lines.push('   · ' + r.label + ' ' + String(r.msg).slice(0, 60));
      }
    }
    if ((d.results || []).length > 6) lines.push('   · …还有 ' + (d.results.length - 6) + ' 个');
  }
  if (anyBad) lines.push('', '需要处理的部分可以打开控制台看一眼。');
  return lines.join('\n');
}

/** 把一段文本发给所有已启用的渠道，返回统一结果形状 */
async function notifyText(env, text) {
  const ch = await notifyChannels(env);
  const jobs = [];
  for (const p of PROVIDERS) {
    const c = ch[p.key];
    if (!c) continue;
    jobs.push(
      Promise.resolve()
        .then(() => p.send(c, text))
        .then(() => null, (e) => p.name + '：' + (e.message || e))
    );
  }
  if (!jobs.length) return { skipped: true };

  const errors = (await Promise.all(jobs)).filter(Boolean);
  return errors.length ? { errors } : { ok: true, channels: Object.keys(ch) };
}

async function notifyRun(env, result) {
  return notifyText(env, formatReport(result));
}

/** 令牌过期 / 即将过期提醒：同一条签到结果通知渠道（含飞书） */
async function notifyTokenAlerts(env, alerts, opts = {}) {
  const list = Array.isArray(alerts) ? alerts : [];
  if (!list.length) return { skipped: true, reason: '没有需要提醒的令牌' };
  return notifyText(env, formatTokenAlerts(list, Date.now(), opts));
}

/** 积分即将过期提醒：同一条签到结果通知渠道（含飞书） */
async function notifyCreditAlerts(env, accounts, opts = {}) {
  const list = Array.isArray(accounts) ? accounts : [];
  return notifyText(env, formatCreditAlerts(list, Date.now(), opts));
}

export {
  QQ_OPENID_HELPER,
  PROVIDERS,
  feishuSign,
  loadNotifyConfig,
  saveNotifyConfig,
  normalizeNotifyBody,
  notifyChannels,
  notifyConfigForUi,
  notifyRun,
  notifyTokenAlerts,
  notifyCreditAlerts,
};
