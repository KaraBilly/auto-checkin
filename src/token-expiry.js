/**
 * 令牌过期提醒的公共工具：解析 JWT 过期时间、判定预警等级、格式化提醒文本。
 *
 * 各平台账号真正会导致「需要重新登录」的是 refresh token 的过期时间
 * （access token 由服务在签到前自动续期）。所以平台侧优先取 refresh token
 * 的 JWT exp / 服务端返回的 refreshExpiresIn，只有没有 refresh token 时才退回
 * access token 的过期时间。
 */

export const DAY_MS = 24 * 3600 * 1000;
export const HOUR_MS = 3600 * 1000;
export const DEFAULT_WARN_DAYS = 7;

export const PLATFORM_NAMES = {
  trae: 'Trae',
  wb: 'WorkBuddy',
  qoder: 'Qoder',
  minimax: 'MiniMax Code',
};

/** 允许用 TOKEN_EXPIRY_WARN_DAYS 覆盖提前几天提醒，默认 7 天 */
export function warnDaysOf(env) {
  const raw = String(env?.TOKEN_EXPIRY_WARN_DAYS ?? '').trim();
  if (!raw) return DEFAULT_WARN_DAYS;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_WARN_DAYS;
}

function decodeJwtPayload(token) {
  const parts = String(token || '').split('.');
  if (parts.length < 2 || !parts[1]) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const json = JSON.parse(new TextDecoder().decode(bytes));
    return json && typeof json === 'object' ? json : null;
  } catch {
    return null;
  }
}

/**
 * 从 JWT 里取过期时间并统一成毫秒。只用于读出显示/提醒，不校验签名。
 * 兼容 exp、TokenExpireAt、expires_at；秒和毫秒都接受。
 */
export function jwtExpMs(token) {
  const claims = decodeJwtPayload(token);
  if (!claims) return 0;
  const raw = claims.exp ?? claims.TokenExpireAt ?? claims.expires_at ?? 0;
  return normalizeExpiryMs(raw);
}

/** 把秒级时间戳或毫秒级时间戳统一成毫秒；无效值返回 0 */
export function normalizeExpiryMs(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  // 1e12 毫秒约等于 2001 年，比它小的都按秒处理
  return n > 1e12 ? Math.round(n) : Math.round(n * 1000);
}

/**
 * 判定令牌状态：
 *   unknown  没有可用的过期时间
 *   ok       离过期还早
 *   expiring 进入提醒窗口（warn / urgent）
 *   expired  已过期，或账号本身已被标成 token_dead
 */
export function classifyToken({ expiresAt, dead = false, now = Date.now(), warnDays = DEFAULT_WARN_DAYS } = {}) {
  const exp = normalizeExpiryMs(expiresAt) || 0;
  if (dead) {
    return {
      tokenState: 'expired',
      tokenLevel: 'expired',
      tokenExpiresAt: exp || null,
      tokenRemainingMs: 0,
    };
  }
  if (!exp) {
    return {
      tokenState: 'unknown',
      tokenLevel: '',
      tokenExpiresAt: null,
      tokenRemainingMs: null,
    };
  }
  const left = exp - now;
  if (left <= 0) {
    return {
      tokenState: 'expired',
      tokenLevel: 'expired',
      tokenExpiresAt: exp,
      tokenRemainingMs: 0,
    };
  }
  const days = Number.isFinite(Number(warnDays)) && Number(warnDays) > 0 ? Number(warnDays) : DEFAULT_WARN_DAYS;
  if (left <= DAY_MS) {
    return {
      tokenState: 'expiring',
      tokenLevel: 'urgent',
      tokenExpiresAt: exp,
      tokenRemainingMs: left,
    };
  }
  if (left <= days * DAY_MS) {
    return {
      tokenState: 'expiring',
      tokenLevel: 'warn',
      tokenExpiresAt: exp,
      tokenRemainingMs: left,
    };
  }
  return {
    tokenState: 'ok',
    tokenLevel: '',
    tokenExpiresAt: exp,
    tokenRemainingMs: left,
  };
}

const bjTime = (ms) => new Date(Number(ms) + 8 * 3600e3).toISOString().slice(5, 16).replace('T', ' ');

function remainingText(ms, now) {
  const left = Number(ms) - now;
  if (left <= 0) return '已过期';
  if (left < HOUR_MS) return '不足 1 小时';
  if (left < DAY_MS) return '约 ' + Math.ceil(left / HOUR_MS) + ' 小时';
  return '约 ' + Math.ceil(left / DAY_MS) + ' 天';
}

/**
 * 把待提醒的账号格式化成一条飞书/Telegram/QQ 都能直接发的纯文本。
 * alerts 里每一项来自各平台列表接口或 collectTokenAlerts()。
 */
export function formatTokenAlerts(alerts, atMs = Date.now()) {
  const list = Array.isArray(alerts) ? alerts : [];
  const lines = ['⏰ 令牌过期提醒 · ' + bjTime(atMs)];
  lines.push('以下账号的登录令牌已失效或即将过期，请尽快到控制台重新添加对应账号：');
  const order = ['trae', 'wb', 'qoder', 'minimax'];
  const keys = [...new Set(list.map((a) => String(a.platform || '')))].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  for (const key of keys) {
    const rows = list.filter((a) => String(a.platform || '') === key);
    if (!rows.length) continue;
    lines.push((PLATFORM_NAMES[key] || rows[0].platformName || key) + '');
    for (const a of rows) {
      const label = String(a.label || a.id || '账号');
      const exp = normalizeExpiryMs(a.tokenExpiresAt) || 0;
      let detail;
      if (a.lastState === 'token_dead' || a.tokenState === 'expired') {
        detail = exp ? '已过期（' + bjTime(exp) + '）' : (a.lastMsg ? String(a.lastMsg).slice(0, 80) : '令牌失效，请重新添加账号');
      } else if (a.tokenState === 'expiring') {
        detail = (a.tokenLevel === 'urgent' ? '即将过期（' : '将在 ') +
          remainingText(exp, atMs) +
          (a.tokenLevel === 'urgent' ? '）' : '后过期') +
          '（' + bjTime(exp) + '）';
      } else {
        detail = '令牌状态异常';
      }
      lines.push('   · ' + label + '：' + detail);
    }
  }
  return lines.join('\n');
}
