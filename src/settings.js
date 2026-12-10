/**
 * 自动签到设置：页面可以把「每天几点签到」和开关存进 KV。
 * 时间优先级高于环境变量 CRON_SCHEDULE，只支持每天一次（HH:MM），存成 5 段 cron 的「分 时 * * *」；
 * 开关存 '1' / '0'，没存过默认开启。
 */

import { kvFor } from './kvscope.js';

const SCOPE = 'settings:';
const KEY = 'cron';
const KEY_AUTO = 'auto';

export async function loadCronSetting(env) {
  return kvFor(env, SCOPE).get(KEY);
}

export async function saveCronSetting(env, cron) {
  await kvFor(env, SCOPE).put(KEY, cron);
}

/** 返回 null（没存过，默认开启）或 '1' / '0' */
export async function loadAutoEnabled(env) {
  return kvFor(env, SCOPE).get(KEY_AUTO);
}

export async function saveAutoEnabled(env, enabled) {
  await kvFor(env, SCOPE).put(KEY_AUTO, enabled ? '1' : '0');
}

/** 把「每天单次」的 cron 转回 HH:MM；不是这种形状（多条、带日期段）返回 null */
export function timeFromCron(cron) {
  const m = String(cron || '').trim().match(/^(\d{1,2}) (\d{1,2}) \* \* \*$/);
  if (!m) return null;
  const minute = Number(m[1]);
  const hour = Number(m[2]);
  if (minute > 59 || hour > 23) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** HH:MM → cron；不合法抛错，由调用方转成 400 */
export function cronFromTime(time) {
  const m = String(time || '').trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!m) throw new Error('时间格式应为 HH:MM（24 小时制）');
  return `${m[2]} ${m[1]} * * *`;
}
