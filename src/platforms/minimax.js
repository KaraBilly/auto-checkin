/**
 * MiniMax Code —— 设备码授权（RFC 8628 + PKCE）/ 令牌轮换续期 / 每日签到。
 *
 * 登录走官方 OAuth 设备码流程（account.minimax.cn|io），拿到的是一条独立的
 * refresh token 链，不与本机 MiniMax Code 客户端共用凭据，所以容器里自己续期
 * 不会把本机客户端的登录态挤掉。
 *
 * 签到接口与官方客户端 /checkin 用同一套路径与请求签名：
 *   GET  /minimax-cloud/api/v1/signin/status
 *   POST /minimax-cloud/api/v1/signin/claim
 */

import { createHash } from 'node:crypto';
import { classifyToken, jwtExpMs, normalizeExpiryMs, warnDaysOf } from '../token-expiry.js';

const Minimax = (() => {
const CLIENT_ID = 'mcode-public';
const SCOPE = 'agent.default';
const AUDIENCE = 'agent-backend';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';

/* 账号中心（OAuth）与签到网关（agent）分属不同域名，国内 / 国际各一套 */
const ACCOUNT_HOST = { cn: 'https://account.minimax.cn', io: 'https://account.minimax.io' };
const AGENT_HOST = {
  cn: ['https://agent.minimaxi.com', 'https://agent.minimax.cn'],
  io: ['https://agent.minimax.io'],
};
const REGION_NAME = { cn: '国内版', io: '国际版' };

const STATUS_PATH = '/minimax-cloud/api/v1/signin/status';
const CLAIM_PATH = '/minimax-cloud/api/v1/signin/claim';

const DEFAULT_DESKTOP_VERSION = '0.8.7';
const REQUEST_TIMEOUT = 15000;
const LOGIN_TTL = 900;
const COOLDOWN_MIN = 30;

/* 签到面板的枚举，与官方客户端一致 */
const DAY = { UPCOMING: 1, CLAIMABLE: 2, CLAIMED: 3, DISABLED: 4 };
const CLAIM = { CREDITED: 1, ALREADY: 2 };

/* ------------------------------------------------------------------ */
/* 编码工具                                                            */
/* ------------------------------------------------------------------ */

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64encode(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function b64decode(str) {
  const bin = atob(String(str).replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlEncode(buf) {
  return b64encode(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomId(bytes = 12) {
  return b64urlEncode(crypto.getRandomValues(new Uint8Array(bytes)));
}

function randomHex(bytes = 16) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  let s = '';
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, '0');
  return s;
}

function timingSafeEqual(a, b) {
  const x = enc.encode(String(a ?? ''));
  const y = enc.encode(String(b ?? ''));
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

const md5 = (text) => createHash('md5').update(text).digest('hex');
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/* ------------------------------------------------------------------ */
/* 加密：AES-256-GCM + 每条记录随机 salt，密钥由主密钥 HKDF 派生        */
/* ------------------------------------------------------------------ */

async function deriveKey(env, salt) {
  const raw = env.MINIMAX_MASTER_KEY;
  if (!raw) throw new Error('缺少 MASTER_KEY');

  let master;
  try {
    master = b64decode(raw.trim());
  } catch {
    throw new Error('MASTER_KEY 不是合法 base64');
  }
  if (master.length !== 32) throw new Error('MASTER_KEY 必须是 32 字节（base64 后 44 字符）');

  const base = await crypto.subtle.importKey('raw', master, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('minimax-signin/v1/account') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function sealRecord(env, obj) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(env, salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return JSON.stringify({ v: 1, s: b64encode(salt), i: b64encode(iv), d: b64encode(ct) });
}

async function openRecord(env, text) {
  const box = JSON.parse(text);
  if (box.v !== 1) throw new Error('不认识的记录版本');
  const key = await deriveKey(env, b64decode(box.s));
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64decode(box.i) }, key, b64decode(box.d));
  return JSON.parse(dec.decode(pt));
}

/* ------------------------------------------------------------------ */
/* 账号存取                                                            */
/* ------------------------------------------------------------------ */

const INDEX_KEY = 'index:accounts';
const acctKey = (id) => 'acct:' + id;
const loginKey = (nonce) => 'login:' + nonce;

async function listAccounts(env) {
  const raw = await env.MINIMAX_KV.get(INDEX_KEY);
  return raw ? JSON.parse(raw) : [];
}

async function saveIndex(env, list) {
  await env.MINIMAX_KV.put(INDEX_KEY, JSON.stringify(list));
}

async function getAccount(env, id) {
  const raw = await env.MINIMAX_KV.get(acctKey(id));
  if (!raw) return null;
  return openRecord(env, raw);
}

async function putAccount(env, acct) {
  await env.MINIMAX_KV.put(acctKey(acct.id), await sealRecord(env, acct));
}

const bjDay = (ms = Date.now()) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);

/* ------------------------------------------------------------------ */
/* OAuth：设备码登录与令牌续期                                          */
/* ------------------------------------------------------------------ */

const deviceEndpoint = (region) => `${ACCOUNT_HOST[region] || ACCOUNT_HOST.cn}/oauth2/device/code`;
const tokenEndpoint = (region) => `${ACCOUNT_HOST[region] || ACCOUNT_HOST.cn}/oauth2/token`;

async function postForm(url, form) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json: json && typeof json === 'object' ? json : {} };
  } finally {
    clearTimeout(timer);
  }
}

function jwtClaims(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const payload = b64decode(parts[1].replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (parts[1].length % 4)) % 4));
    const claims = JSON.parse(dec.decode(payload));
    return claims && typeof claims === 'object' ? claims : null;
  } catch {
    return null;
  }
}

function scopeList(value) {
  if (typeof value === 'string') return value.split(/\s+/).filter(Boolean);
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return value;
  return [];
}

/** 令牌响应校验照官方客户端：access/refresh/bearer/expires_in 齐全，scope 必须含 agent.default */
function parseTokenResponse(body, previousRefresh) {
  const accessToken = str(body.access_token);
  const refreshToken = str(body.refresh_token) || previousRefresh;
  const tokenType = str(body.token_type).toLowerCase();
  const expiresIn = num(body.expires_in);
  const refreshExpiresIn = num(body.refresh_expires_in) || num(body.refreshExpiresIn);
  const refreshExpiresAt = normalizeExpiryMs(
    body.refresh_token_expires_at ?? body.refresh_expires_at ?? body.refreshExpiresAt ?? 0
  );
  const claims = jwtClaims(accessToken);
  const scopes = scopeList(body.scope ?? claims?.scope ?? claims?.scp);
  if (!accessToken || !refreshToken || tokenType !== 'bearer' || !expiresIn || !scopes.includes(SCOPE)) {
    throw new Error('令牌响应不完整');
  }
  return {
    accessToken,
    refreshToken,
    expiresIn,
    refreshExpiresIn,
    refreshExpiresAt,
    subject: str(claims?.sub) || str(claims?.account_id),
  };
}

/** refresh token 一次性轮换：换到的新令牌必须立刻落盘，否则下次续期必然失效 */
async function refreshTokens(env, acct) {
  const refreshToken = str(acct.refreshToken);
  if (!refreshToken) throw new Error('账号缺少 refreshToken，请删掉后重新添加');

  const r = await postForm(tokenEndpoint(acct.region), {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: CLIENT_ID,
    scope: SCOPE,
    audience: AUDIENCE,
  });

  const error = str(r.json?.error);
  if (!r.ok || error) {
    const detail = str(r.json?.error_description);
    if (error === 'invalid_grant' || /refresh token/i.test(detail)) {
      throw new Error('refreshToken 已失效（可能在本机客户端被轮换过），请删掉账号重新添加');
    }
    throw new Error('令牌续期失败：' + (detail || error || `HTTP ${r.status}`));
  }

  const t = parseTokenResponse(r.json, refreshToken);
  acct.accessToken = t.accessToken;
  acct.refreshToken = t.refreshToken;
  acct.expiresAtMs = Date.now() + t.expiresIn * 1000;
  if (t.refreshExpiresAt) acct.tokenExpiresAt = t.refreshExpiresAt;
  else if (t.refreshExpiresIn > 0) acct.tokenExpiresAt = Date.now() + t.refreshExpiresIn * 1000;
  else {
    const exp = jwtExpMs(t.refreshToken);
    if (exp) acct.tokenExpiresAt = exp;
  }
  if (t.subject) acct.subject = t.subject;
  acct.tokenRefreshedAt = Date.now();
  await putAccount(env, acct);
  return acct.accessToken;
}

async function ensureToken(env, acct, force) {
  const expiresAtMs = Number(acct.expiresAtMs || 0);
  if (!force && str(acct.accessToken) && expiresAtMs - Date.now() > 120000) return acct.accessToken;
  return refreshTokens(env, acct);
}

/* ------------------------------------------------------------------ */
/* 签到接口                                                            */
/* ------------------------------------------------------------------ */

/** 服务端要 IANA 时区名；容器里由 TZ 决定，读不到就按中国时区 */
function timezoneId() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
  } catch {
    return 'Asia/Shanghai';
  }
}

const appVersionOf = (env) => str(env?.MINIMAX_DESKTOP_VERSION) || DEFAULT_DESKTOP_VERSION;

/**
 * 官方客户端的请求构造：固定查询串 + 三个签名头（yy / x-timestamp / x-signature）。
 * 签名与查询串强绑定，所以参数顺序和编码方式必须和客户端一致。
 */
function buildSignedRequest({ host, path, method, token, subject, region, appVersion, body }) {
  const nowMs = Date.now();
  const url = new URL(host + path);
  const lang = region === 'cn' ? 'zh' : 'en';
  url.search = new URLSearchParams({
    device_platform: 'web',
    biz_id: '3',
    app_id: '3001',
    version_code: '22201',
    is_desktop: '1',
    desktop_version: appVersion,
    unix: String(nowMs),
    timezone_offset: String(new Date(nowMs).getTimezoneOffset() * -60),
    sys_language: lang,
    lang,
    device_id: '0',
    os_name: process.platform,
    browser_name: 'mcode',
    user_id: subject || '0',
    client: 'mcode',
    timezone_id: timezoneId(),
  }).toString();

  const raw = body ?? '';
  const forYy = body ?? '{}';
  const sec = Math.floor(nowMs / 1000);
  return {
    url,
    method,
    body,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'MiniMaxCode',
      Authorization: `Bearer ${token}`,
      yy: md5(`${encodeURIComponent(url.pathname + url.search)}_${forYy}${md5(String(nowMs))}ooui`),
      'x-timestamp': String(sec),
      'x-signature': md5(`${sec}I*7Cf%WZ#S&%1RlZJ&C2${raw}`),
    },
  };
}

/** 精简请求：只带 Bearer 与 timezone_id（AutoCredit 验证过可用），签名版被拒时兜底 */
function buildPlainRequest({ host, path, method, token, body }) {
  const url = new URL(host + path);
  url.searchParams.set('timezone_id', timezoneId());
  return {
    url,
    method,
    body,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'MiniMaxCode',
      Authorization: `Bearer ${token}`,
    },
  };
}

async function send(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT);
  try {
    const res = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body === undefined ? undefined : req.body,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json: json && typeof json === 'object' ? json : null };
  } finally {
    clearTimeout(timer);
  }
}

async function callApi(opts) {
  const problems = [];
  let auth = false;
  let rate = false;

  for (const host of AGENT_HOST[opts.region] || AGENT_HOST.cn) {
    for (const mode of ['signed', 'plain']) {
      const build = mode === 'signed' ? buildSignedRequest : buildPlainRequest;
      let r;
      try {
        r = await send(build({ ...opts, host }));
      } catch (err) {
        problems.push(`${mode}: ${err.message}`);
        break;
      }

      if (r.status === 401 || r.status === 403) {
        auth = true;
        problems.push(`${mode}: HTTP ${r.status}`);
        continue;
      }
      if (r.status === 429 || r.status >= 500) {
        rate = true;
        problems.push(`${mode}: HTTP ${r.status}`);
        break;
      }
      if (r.status >= 400 || !r.json) {
        problems.push(`${mode}: HTTP ${r.status}`);
        break;
      }

      const base = r.json.base_resp;
      const code = base ? num(base.status_code) : 0;
      if (code !== 0) {
        const msg = str(base?.status_msg) || `status_code=${code}`;
        problems.push(`${mode}: ${msg}`);
        if (/登录|授权|令牌|token/i.test(msg)) auth = true;
        break;
      }
      return r.json;
    }
  }

  const err = new Error(problems.join('；') || '请求失败');
  err.auth = auth;
  err.rate = rate;
  throw err;
}

function parsePanel(json) {
  const days = json?.data?.days;
  if (!Array.isArray(days)) throw new Error('签到状态缺少 days 字段');
  return { days, today: days.find((day) => day && day.is_today === true) || null };
}

/** 积分明细：每笔签到/购买积分各自带 expire_at_ms，用来统计 N 天内会过期多少 */
function parseCreditDetails(json) {
  const details = Array.isArray(json?.details) ? json.details : [];
  const out = [];
  for (const d of details) {
    const remaining = Number(d?.remaining_amount || 0);
    if (!Number.isFinite(remaining) || remaining <= 0) continue;
    const expiresAt = Number(d?.expire_at_ms || 0);
    out.push({
      remaining,
      expiresAt: Number.isFinite(expiresAt) && expiresAt > 0 ? expiresAt : 0,
      // 客户端里 credit_type 非 Purchased 的都是签到赠送积分
      name: Number(d?.credit_type) === 1 ? '购买积分' : '签到积分',
    });
  }
  return out;
}

async function handleCredits(request, env) {
  const list = await listAccounts(env);
  const accounts = [];
  for (const meta of list) {
    const a = await getAccount(env, meta.id);
    if (!a) continue;
    const item = { id: a.id, label: a.label, packs: [] };
    try {
      let token = await ensureToken(env, a, false);
      const call = (t) =>
        callApi({
          region: a.region,
          path: '/minimax-cloud/api/v1/credit/details',
          method: 'GET',
          token: t,
          subject: a.subject,
          appVersion: appVersionOf(env),
        });
      let json;
      try {
        json = await call(token);
      } catch (e) {
        if (!e.auth) throw e;
        token = await ensureToken(env, a, true);
        json = await call(token);
      }
      item.packs = parseCreditDetails(json);
    } catch (e) {
      item.error = e.message || String(e);
    }
    accounts.push(item);
  }
  return json({ count: accounts.length, accounts });
}

function parseClaim(json) {
  const data = json?.data;
  if (!data || typeof data !== 'object') throw new Error('签到结果缺少 data 字段');
  return {
    result: num(data.claim_result),
    dayNo: num(data.day_no),
    points: num(data.points) + num(data.bonus_points),
  };
}

/** 连签天数：从今天往回数连续已签的天数（今天还没签就从昨天起算） */
function streakOf(days) {
  const sorted = [...days].filter(Boolean).sort((a, b) => num(a.day_no) - num(b.day_no));
  const index = sorted.findIndex((day) => day.is_today === true);
  if (index < 0) return 0;
  const status = num(sorted[index].status);
  let cursor = status === DAY.CLAIMED ? index : status === DAY.CLAIMABLE ? index - 1 : -1;
  let streak = 0;
  while (cursor >= 0 && num(sorted[cursor].status) === DAY.CLAIMED) {
    streak += 1;
    cursor -= 1;
  }
  return streak;
}

/* ------------------------------------------------------------------ */
/* 单个账号的完整签到流程                                               */
/* ------------------------------------------------------------------ */

async function signinOne(env, acct, { force = false } = {}) {
  const now = Date.now();
  const today = bjDay(now);
  const base = { id: acct.id, label: acct.label };

  if (!force && Number(acct.cooldownUntil || 0) > now) {
    const left = Math.ceil((acct.cooldownUntil - now) / 60000);
    return { ...base, state: 'cooldown', msg: `冷却中，约 ${left} 分钟` };
  }

  if (!force && acct.lastOkDate === today) {
    return { ...base, state: 'skipped', msg: '今日已完成' };
  }

  const finish = async (state, msg, extra = {}) => {
    acct.lastState = state;
    acct.lastMsg = msg;
    acct.lastRun = Date.now();
    await putAccount(env, acct);
    return { ...base, state, msg, ...extra };
  };

  const fail = async (err) => {
    if (err.rate) {
      acct.cooldownUntil = Date.now() + COOLDOWN_MIN * 60000;
      return finish('rate', `接口限流，冷却 ${COOLDOWN_MIN} 分钟（${err.message}）`);
    }
    return finish('error', err.message);
  };

  let token;
  try {
    token = await ensureToken(env, acct, false);
  } catch (e) {
    return finish('token_dead', e.message);
  }

  const call = (path, method, body) =>
    callApi({ region: acct.region, path, method, body, token, subject: acct.subject, appVersion: appVersionOf(env) });

  let panel;
  try {
    panel = parsePanel(await call(STATUS_PATH, 'GET'));
  } catch (e) {
    if (!e.auth) return fail(e);
    try {
      token = await ensureToken(env, acct, true);
      panel = parsePanel(await call(STATUS_PATH, 'GET'));
    } catch (retryError) {
      return retryError.auth ? finish('token_dead', retryError.message) : fail(retryError);
    }
  }

  acct.streak = streakOf(panel.days);
  const today0 = panel.today;
  const status = num(today0?.status);

  if (status === DAY.CLAIMED) {
    const reward = num(today0?.points) + num(today0?.bonus_points);
    acct.lastOkDate = today;
    acct.cooldownUntil = 0;
    return finish('already', `今日已签到（第 ${num(today0?.day_no)} 天）`, { points: reward || null });
  }

  if (!today0) return finish('wait', '签到面板里没有今天');
  if (status === DAY.UPCOMING) return finish('wait', '今日签到尚未开放');
  if (status !== DAY.CLAIMABLE) return finish('wait', '今日暂无可领取的签到奖励');

  let claim;
  try {
    claim = parseClaim(await call(CLAIM_PATH, 'POST', '{}'));
  } catch (e) {
    if (!e.auth) return fail(e);
    try {
      token = await ensureToken(env, acct, true);
      claim = parseClaim(await call(CLAIM_PATH, 'POST', '{}'));
    } catch (retryError) {
      return retryError.auth ? finish('token_dead', retryError.message) : fail(retryError);
    }
  }

  if (claim.result === CLAIM.ALREADY) {
    acct.lastOkDate = today;
    acct.cooldownUntil = 0;
    return finish('already', `今日已签到（第 ${claim.dayNo} 天）`, { points: claim.points || null });
  }

  if (claim.result !== CLAIM.CREDITED) {
    return finish('error', `签到返回未知结果 ${claim.result}`);
  }

  acct.lastOkDate = today;
  acct.lastCredit = claim.points;
  acct.totalCredit = (acct.totalCredit ?? 0) + claim.points;
  acct.totalSigned = (acct.totalSigned ?? 0) + 1;
  acct.cooldownUntil = 0;
  return finish('checked', `签到成功，+${claim.points} 积分（第 ${claim.dayNo} 天）`, { points: claim.points });
}

/* ------------------------------------------------------------------ */
/* 页面与鉴权辅助                                                       */
/* ------------------------------------------------------------------ */

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function requireAdmin(request, env) {
  const url = new URL(request.url);
  const given =
    request.headers.get('X-Admin-Token') ||
    (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '') ||
    url.searchParams.get('token');
  if (!env.ADMIN_TOKEN) return { ok: false, res: json({ error: '未配置 ADMIN_TOKEN' }, 500) };
  if (!timingSafeEqual(given, env.ADMIN_TOKEN)) return { ok: false, res: json({ error: '登录密码不正确' }, 401) };
  return { ok: true };
}

function requireCron(request, env) {
  const secret = env.CRON_SECRET || env.ADMIN_TOKEN;
  const url = new URL(request.url);
  const given = request.headers.get('X-Cron-Secret') || url.searchParams.get('key');
  if (!secret) return { ok: false, res: json({ error: '未配置 CRON_SECRET / ADMIN_TOKEN' }, 500) };
  if (!timingSafeEqual(given, secret)) return { ok: false, res: json({ error: '口令不对' }, 401) };
  return { ok: true };
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

/* ------------------------------------------------------------------ */
/* 管理接口                                                            */
/* ------------------------------------------------------------------ */

async function handleList(request, env) {
  const list = await listAccounts(env);
  const out = [];
  const now = Date.now();
  const today = bjDay(now);

  for (const meta of list) {
    const a = await getAccount(env, meta.id);
    if (!a) continue;
    out.push({
      id: a.id,
      label: a.label,
      region: a.region === 'io' ? 'io' : 'cn',
      lastState: a.lastState,
      lastMsg: a.lastMsg,
      lastRun: a.lastRun ? new Date(a.lastRun + 8 * 3600e3).toISOString().replace('Z', ' +08:00') : null,
      lastOkDate: a.lastOkDate ?? null,
      lastCredit: a.lastCredit ?? null,
      totalCredit: a.totalCredit ?? 0,
      totalSigned: a.totalSigned ?? 0,
      streak: a.streak ?? null,
      cooldownUntil: Number(a.cooldownUntil || 0) > now ? a.cooldownUntil : 0,
      today,
      signedToday: a.lastOkDate === today,
      ranToday: a.lastRun ? bjDay(a.lastRun) === today : false,
      ...classifyToken({
        expiresAt: Number(a.tokenExpiresAt || 0) || jwtExpMs(a.refreshToken),
        accessExpiresAt: Number(a.expiresAtMs || 0),
        dead: a.lastState === 'token_dead',
        warnDays: warnDaysOf(env),
      }),
      // 令牌永不下发
    });
  }
  return json({ count: out.length, today, accounts: out });
}

async function handleRun(request, env, force) {
  const list = await listAccounts(env);
  const results = [];
  for (const meta of list) {
    const a = await getAccount(env, meta.id);
    if (!a) continue;
    try {
      results.push(await signinOne(env, a, { force }));
    } catch (e) {
      results.push({ id: a.id, label: a.label, state: 'error', msg: e.message });
    }
  }
  return json({
    at: new Date(Date.now() + 8 * 3600e3).toISOString().replace('Z', ' +08:00'),
    accounts: results.length,
    checked: results.filter((r) => r.state === 'checked').length,
    already: results.filter((r) => ['already', 'skipped'].includes(r.state)).length,
    failed: results.filter((r) => ['error', 'token_dead'].includes(r.state)).length,
    cooling: results.filter((r) => ['rate', 'cooldown'].includes(r.state)).length,
    results,
  });
}

async function handleRemove(request, env) {
  const body = await readBody(request);
  const id = String(body.id ?? '').trim();
  if (!id) return json({ error: '缺少 id' }, 400);
  await env.MINIMAX_KV.delete(acctKey(id));
  const list = (await listAccounts(env)).filter((x) => x.id !== id);
  await saveIndex(env, list);
  return json({ ok: true, removed: id });
}

async function handleRename(request, env) {
  const body = await readBody(request);
  const id = String(body.id ?? '').trim();
  const label = String(body.label ?? '').trim().slice(0, 40);
  if (!id) return json({ error: '缺少 id' }, 400);
  if (!label) return json({ error: '备注不能为空' }, 400);

  const acct = await getAccount(env, id);
  if (!acct) return json({ error: '账号不存在' }, 404);
  acct.label = label;
  await putAccount(env, acct);

  const list = await listAccounts(env);
  await saveIndex(env, list.map((x) => (x.id === id ? { ...x, label } : x)));
  return json({ ok: true, id, label });
}

/* ------------------------------------------------------------------ */
/* 设备码登录                                                          */
/* ------------------------------------------------------------------ */

async function handleLoginStart(request, env) {
  const body = await readBody(request);
  const region = body.region === 'io' ? 'io' : 'cn';

  const verifier = randomId(32);
  const challenge = b64urlEncode(await crypto.subtle.digest('SHA-256', enc.encode(verifier)));

  const r = await postForm(deviceEndpoint(region), {
    client_id: CLIENT_ID,
    scope: SCOPE,
    audience: AUDIENCE,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });

  const userCode = str(r.json.user_code);
  const deviceCode = str(r.json.device_code);
  const verificationUri = str(r.json.verification_uri) || str(r.json.verification_url);
  const expiresIn = num(r.json.expires_in) || LOGIN_TTL;
  const interval = num(r.json.interval) || 5;

  if (!r.ok || !userCode || !verificationUri) {
    const why = str(r.json.error_description) || str(r.json.error) || `HTTP ${r.status}`;
    return json({ error: '申请设备码失败：' + why }, 502);
  }

  const nonce = randomHex(16);
  await env.MINIMAX_KV.put(
    loginKey(nonce),
    await sealRecord(env, { region, verifier, deviceCode, userCode, at: Date.now() }),
    { expirationTtl: Math.max(60, Math.min(expiresIn, LOGIN_TTL)) }
  );

  return json({
    ok: true,
    nonce,
    region,
    regionName: REGION_NAME[region],
    authUrl: str(r.json.verification_uri_complete) || verificationUri,
    userCode,
    expiresIn,
    interval,
  });
}

async function persistAccount(env, { accessToken, refreshToken, expiresIn, refreshExpiresIn, refreshExpiresAt, subject, region }) {
  const id = randomId(9);
  const claims = jwtClaims(accessToken);
  const name = str(claims?.nickname) || str(claims?.name) || str(claims?.email);
  const label = (name ? name.slice(0, 40) : '') || `MiniMax-${(subject || id).slice(-4)}`;

  const acct = {
    id,
    label,
    region,
    accessToken,
    refreshToken,
    expiresAtMs: Date.now() + expiresIn * 1000,
    tokenExpiresAt: Number(refreshExpiresAt) > 0
      ? Number(refreshExpiresAt)
      : (Number(refreshExpiresIn) > 0
          ? Date.now() + Number(refreshExpiresIn) * 1000
          : (jwtExpMs(refreshToken) || 0)),
    subject: subject || '',
    createdAt: Date.now(),
    lastState: 'new',
    lastMsg: '授权完成，尚未运行',
    totalCredit: 0,
    totalSigned: 0,
    cooldownUntil: 0,
  };

  await putAccount(env, acct);

  const list = await listAccounts(env);
  list.push({ id, label, createdAt: acct.createdAt });
  await saveIndex(env, list);
  return acct;
}

async function handleLoginPoll(request, env) {
  const url = new URL(request.url);
  const nonce = String(url.searchParams.get('nonce') ?? '').trim();
  if (!nonce) return json({ error: '缺少 nonce' }, 400);

  const raw = await env.MINIMAX_KV.get(loginKey(nonce));
  if (!raw) return json({ error: '授权会话已过期，请重新点「添加账号」' }, 400);

  let sess;
  try {
    sess = await openRecord(env, raw);
  } catch {
    return json({ error: '授权会话损坏，请重新点「添加账号」' }, 400);
  }

  const form = { grant_type: DEVICE_GRANT, client_id: CLIENT_ID, code_verifier: sess.verifier };
  if (str(sess.deviceCode)) form.device_code = sess.deviceCode;
  else form.user_code = sess.userCode;

  const r = await postForm(tokenEndpoint(sess.region), form);
  const status = str(r.json.status);
  const error = str(r.json.error);

  if (status === 'pending' || status === 'slow_down' || error === 'authorization_pending' || error === 'slow_down') {
    return json({ status: 'pending' });
  }
  if (status === 'denied' || status === 'access_denied') return json({ error: '授权被拒绝' }, 400);
  if (status === 'expired' || status === 'expired_token') {
    return json({ error: '设备码已过期，请重新点「添加账号」' }, 400);
  }
  if (!r.ok || error) {
    const why = str(r.json.error_description) || error || `HTTP ${r.status}`;
    return json({ error: '授权失败：' + why }, 502);
  }

  let tokens;
  try {
    tokens = parseTokenResponse(r.json, '');
  } catch (e) {
    return json({ error: '授权响应异常：' + e.message }, 502);
  }

  const acct = await persistAccount(env, { ...tokens, region: sess.region });
  await env.MINIMAX_KV.delete(loginKey(nonce));
  return json({ status: 'ok', id: acct.id, label: acct.label, region: acct.region });
}

/* ------------------------------------------------------------------ */
/* 入口                                                                */
/* ------------------------------------------------------------------ */

const __mod = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();

    try {
      // 定时任务入口：口令走 header/query，不需要登录密码
      if (path === '/cron') {
        const c = requireCron(request, env);
        if (!c.ok) return c.res;
        return handleRun(request, env, false);
      }

      if (!path.startsWith('/api/')) return json({ error: 'not found' }, 404);

      const a = requireAdmin(request, env);
      if (!a.ok) return a.res;

      if (path === '/api/list' && method === 'GET') return handleList(request, env);
      if (path === '/api/credits' && method === 'GET') return handleCredits(request, env);
      if (path === '/api/login/start' && method === 'POST') return handleLoginStart(request, env);
      if (path === '/api/login/poll' && method === 'GET') return handleLoginPoll(request, env);
      if (path === '/api/remove' && method === 'POST') return handleRemove(request, env);
      if (path === '/api/rename' && method === 'POST') return handleRename(request, env);
      if (path === '/api/run' && method === 'POST') {
        const force = url.searchParams.get('force') === '1';
        return handleRun(request, env, force);
      }

      return json({ error: 'not found' }, 404);
    } catch (e) {
      return json({ error: e.message || String(e) }, 500);
    }
  },

  /** 定时任务到点自动跑 */
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        const list = await listAccounts(env);
        for (const meta of list) {
          const acct = await getAccount(env, meta.id);
          if (!acct) continue;
          try {
            await signinOne(env, acct, { force: false });
          } catch {
            /* 单账号失败不影响其他账号 */
          }
        }
      })()
    );
  },
};

return { fetch: __mod.fetch, scheduled: __mod.scheduled };
})();

export default Minimax;
