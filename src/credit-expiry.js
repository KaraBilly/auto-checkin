/**
 * 积分（credits）过期提醒的公共工具。
 *
 * 各平台接口返回的积分包/额度颗粒度不同，平台模块统一整理成：
 *   { remaining: number, expiresAt: number, name?: string }[]
 * 其中 expiresAt=0 表示接口没有给出到期时间（例如 Qoder 的余额）。
 * 这里负责按平台汇总「N 天内有多少积分会过期」并生成通知文本。
 */

import { DAY_MS, HOUR_MS, PLATFORM_NAMES, normalizeExpiryMs } from './token-expiry.js';

export const DEFAULT_CREDIT_WARN_DAYS = 7;

/** 允许用 CREDIT_EXPIRY_WARN_DAYS 覆盖提前几天提醒；没配则沿用 TOKEN_EXPIRY_WARN_DAYS，默认 7 天 */
export function creditWarnDaysOf(env) {
  const raw = String(env?.CREDIT_EXPIRY_WARN_DAYS ?? env?.TOKEN_EXPIRY_WARN_DAYS ?? '').trim();
  if (!raw) return DEFAULT_CREDIT_WARN_DAYS;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_CREDIT_WARN_DAYS;
}

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

/** 把秒/毫秒时间戳、ISO 字符串、或 WorkBuddy 的北京时间字符串 "YYYY-MM-DD HH:mm:ss" 统一成毫秒 */
export function normalizeCreditExpiry(value) {
  if (typeof value === 'string') {
    const text = value.trim();
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text)) {
      const ms = Date.parse(text.replace(' ', 'T') + '+08:00');
      return Number.isFinite(ms) && ms > 0 ? ms : 0;
    }
    if (!text) return 0;
  }
  return normalizeExpiryMs(value);
}

/** 9999-12-31 这种哨兵时间当作「没有过期时间」处理 */
function usableExpiry(ms, now) {
  if (!ms || !Number.isFinite(ms)) return 0;
  return ms < now + 100 * 365 * DAY_MS ? ms : 0;
}

/** 整理单个积分包，剩余 <= 0 的忽略 */
export function normalizeCreditPack(pack, now = Date.now()) {
  if (!pack || typeof pack !== 'object') return null;
  const remaining = Number(pack.remaining ?? 0);
  if (!Number.isFinite(remaining) || remaining <= 0) return null;
  const expiresAt = usableExpiry(
    normalizeCreditExpiry(pack.expiresAt ?? pack.expireAt ?? pack.expire_time ?? pack.expire_at_ms),
    now
  );
  return {
    remaining: round2(remaining),
    expiresAt,
    name: String(pack.name || pack.label || '').trim(),
  };
}

/**
 * 按平台汇总积分到期情况。
 * accounts: [{ platform, id, label, packs: [{remaining, expiresAt, name}], error? }]
 */
export function summarizeCreditExpiry(accounts, { days = DEFAULT_CREDIT_WARN_DAYS, now = Date.now() } = {}) {
  const n = Number.isFinite(Number(days)) && Number(days) > 0 ? Number(days) : DEFAULT_CREDIT_WARN_DAYS;
  const windowMs = n * DAY_MS;
  const per = {};
  for (const key of Object.keys(PLATFORM_NAMES)) {
    per[key] = {
      platform: key,
      name: PLATFORM_NAMES[key],
      accounts: 0,
      errors: 0,
      expiringCredits: 0,
      expiringPackages: 0,
      expiredCredits: 0,
      expiredPackages: 0,
      totalRemaining: 0,
      noExpiryCredits: 0,
      nextExpiresAt: null,
      hasExpiry: false,
    };
  }
  const expiring = [];
  for (const a of Array.isArray(accounts) ? accounts : []) {
    const key = String(a?.platform || '');
    if (!per[key]) continue;
    const row = per[key];
    row.accounts += 1;
    if (a.error) row.errors += 1;
    for (const raw of Array.isArray(a.packs) ? a.packs : []) {
      const p = normalizeCreditPack(raw, now);
      if (!p) continue;
      row.totalRemaining = round2(row.totalRemaining + p.remaining);
      if (!p.expiresAt) {
        row.noExpiryCredits = round2(row.noExpiryCredits + p.remaining);
        continue;
      }
      row.hasExpiry = true;
      if (p.expiresAt <= now) {
        row.expiredCredits = round2(row.expiredCredits + p.remaining);
        row.expiredPackages += 1;
        continue;
      }
      if (!row.nextExpiresAt || p.expiresAt < row.nextExpiresAt) row.nextExpiresAt = p.expiresAt;
      if (p.expiresAt - now <= windowMs) {
        row.expiringCredits = round2(row.expiringCredits + p.remaining);
        row.expiringPackages += 1;
        expiring.push({
          platform: key,
          id: a.id || '',
          label: a.label || a.id || '账号',
          remaining: p.remaining,
          expiresAt: p.expiresAt,
          name: p.name || '',
        });
      }
    }
  }
  const platforms = Object.values(per);
  const totals = platforms.reduce(
    (acc, r) => {
      acc.accounts += r.accounts;
      acc.errors += r.errors;
      acc.expiringCredits = round2(acc.expiringCredits + r.expiringCredits);
      acc.expiringPackages += r.expiringPackages;
      acc.expiredCredits = round2(acc.expiredCredits + r.expiredCredits);
      acc.expiredPackages += r.expiredPackages;
      acc.totalRemaining = round2(acc.totalRemaining + r.totalRemaining);
      acc.noExpiryCredits = round2(acc.noExpiryCredits + r.noExpiryCredits);
      return acc;
    },
    {
      accounts: 0,
      errors: 0,
      expiringCredits: 0,
      expiringPackages: 0,
      expiredCredits: 0,
      expiredPackages: 0,
      totalRemaining: 0,
      noExpiryCredits: 0,
    }
  );
  return { days: n, now, platforms, totals, expiring };
}

const bjTime = (ms) => new Date(Number(ms) + 8 * 3600e3).toISOString().slice(5, 16).replace('T', ' ');

function remainingText(ms, now) {
  const left = Number(ms) - now;
  if (left <= 0) return '已过期';
  if (left < HOUR_MS) return '不足 1 小时';
  if (left < DAY_MS) return '约 ' + Math.ceil(left / HOUR_MS) + ' 小时';
  return '约 ' + Math.ceil(left / DAY_MS) + ' 天';
}

/** 把积分到期情况格式化成一条飞书/Telegram/QQ 都能直接发的纯文本 */
export function formatCreditAlerts(accounts, atMs = Date.now(), { days = DEFAULT_CREDIT_WARN_DAYS, summary: provided } = {}) {
  const list = Array.isArray(accounts) ? accounts : [];
  const summary = Array.isArray(provided)
    ? { platforms: provided, expiring: summarizeCreditExpiry(list, { days, now: atMs }).expiring }
    : summarizeCreditExpiry(list, { days, now: atMs });

  const lines = ['🪙 积分过期提醒 · ' + bjTime(atMs)];
  const parts = summary.platforms.map((p) => {
    if (!p.accounts) return p.name + ' 无账号';
    const bits = [];
    if (p.expiringCredits > 0) bits.push(p.expiringCredits + ' 积分（' + p.expiringPackages + ' 笔）');
    else if (!p.hasExpiry && p.totalRemaining > 0) bits.push('无到期信息（余额 ' + p.totalRemaining + '）');
    else bits.push('无即将过期');
    if (p.expiredCredits > 0) bits.push('已过期 ' + p.expiredCredits);
    if (p.errors) bits.push(p.errors + ' 个账号读取失败');
    return p.name + ' ' + bits.join(' / ');
  });
  lines.push(`${days} 天内积分过期情况：` + parts.join('；'));
  lines.push('各平台最近到期：');
  for (const p of summary.platforms) {
    if (!p.accounts) continue;
    let text;
    if (p.nextExpiresAt) text = remainingText(p.nextExpiresAt, atMs) + '（' + bjTime(p.nextExpiresAt) + '）';
    else if (!p.hasExpiry && p.totalRemaining > 0) text = '无到期信息（余额 ' + p.totalRemaining + '）';
    else text = '无即将到期';
    lines.push('   · ' + p.name + '：' + text);
  }
  lines.push('');
  if (!summary.expiring.length) {
    const expiredTotal = summary.platforms.reduce((acc, p) => acc + Number(p.expiredCredits || 0), 0);
    lines.push(`${days} 天内没有积分即将过期。`);
    if (expiredTotal > 0) lines.push(`已有 ${round2(expiredTotal)} 积分过期。`);
    return lines.join('\n');
  }
  lines.push(`以下积分将在 ${days} 天内过期，请尽快使用：`);
  const order = ['trae', 'wb', 'qoder', 'minimax'];
  const keys = [...new Set(summary.expiring.map((x) => x.platform))].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  for (const key of keys) {
    const rows = summary.expiring.filter((x) => x.platform === key);
    const byAccount = new Map();
    for (const x of rows) {
      const k = x.id || x.label;
      const cur = byAccount.get(k) || { label: x.label, credits: 0, packs: 0, nextExpiresAt: 0 };
      cur.credits = round2(cur.credits + x.remaining);
      cur.packs += 1;
      if (!cur.nextExpiresAt || x.expiresAt < cur.nextExpiresAt) cur.nextExpiresAt = x.expiresAt;
      byAccount.set(k, cur);
    }
    lines.push(PLATFORM_NAMES[key] || key);
    for (const cur of byAccount.values()) {
      lines.push(
        `   · ${cur.label}：${cur.credits} 积分（${cur.packs} 笔，最近 ${bjTime(cur.nextExpiresAt)} 到期）`
      );
    }
  }
  return lines.join('\n');
}
