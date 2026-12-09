/**
 * 极简 cron 调度：5 段表达式（分 时 日 月 周），按配置时区解释。
 * 每 20 秒看一眼当前分钟，命中且这一分钟还没跑过就触发一次。
 */

const RANGES = [
  [0, 59], // 分
  [0, 23], // 时
  [1, 31], // 日
  [1, 12], // 月
  [0, 6], // 周（0 = 周日）
];

const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function parseField(field, [min, max], name) {
  const values = new Set();
  for (const part of field.split(',')) {
    const [range, stepText] = part.split('/');
    const step = stepText === undefined ? 1 : Number(stepText);
    if (!Number.isInteger(step) || step < 1) throw new Error(`cron ${name} 段步长不合法：${part}`);

    let from = min;
    let to = max;
    if (range !== '*') {
      const [a, b] = range.split('-');
      from = Number(a);
      to = b === undefined ? from : Number(b);
      if (!Number.isInteger(from) || !Number.isInteger(to)) throw new Error(`cron ${name} 段不合法：${part}`);
      if (name === '周' && from === 7) from = 0;
      if (name === '周' && to === 7) to = 6;
    }
    if (from < min || to > max || from > to) throw new Error(`cron ${name} 段超出范围：${part}`);
    for (let v = from; v <= to; v += step) values.add(v);
  }
  return values;
}

export function parseCron(expression) {
  const fields = String(expression).trim().split(/\s+/);
  if (fields.length !== 5) throw new Error(`cron 表达式需要 5 段：${expression}`);
  const names = ['分', '时', '日', '月', '周'];
  const sets = fields.map((field, i) => parseField(field, RANGES[i], names[i]));
  return {
    expression,
    minute: sets[0],
    hour: sets[1],
    dom: sets[2],
    month: sets[3],
    dow: sets[4],
    domRestricted: fields[2] !== '*',
    dowRestricted: fields[4] !== '*',
  };
}

const formatterCache = new Map();

function partsOf(date, timezone) {
  let formatter = formatterCache.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
    });
    formatterCache.set(timezone, formatter);
  }
  const out = {};
  for (const { type, value } of formatter.formatToParts(date)) out[type] = value;
  return {
    key: `${out.year}-${out.month}-${out.day} ${out.hour}:${out.minute}`,
    minute: Number(out.minute),
    hour: Number(out.hour),
    dom: Number(out.day),
    month: Number(out.month),
    dow: WEEKDAYS[out.weekday],
  };
}

export function matches(cron, parts) {
  if (!cron.minute.has(parts.minute)) return false;
  if (!cron.hour.has(parts.hour)) return false;
  if (!cron.month.has(parts.month)) return false;
  const domOk = cron.dom.has(parts.dom);
  const dowOk = cron.dow.has(parts.dow);
  // 日与周同时被限定时，Vixie cron 的语义是「命中任意一个」
  if (cron.domRestricted && cron.dowRestricted) return domOk || dowOk;
  return domOk && dowOk;
}

export class Scheduler {
  constructor({ schedules, timezone, onTick, intervalMs = 20_000 }) {
    this.crons = schedules.map(parseCron);
    this.timezone = timezone;
    this.onTick = onTick;
    this.intervalMs = intervalMs;
    this.fired = new Map();
    this.timer = null;
  }

  /** 运行时换计划：新表达式即时生效；仍存在的表达式保留今天已触发记录，不重复跑 */
  setSchedules(schedules) {
    const next = schedules.map(parseCron);
    const kept = new Set(next.map((cron) => cron.expression));
    for (const expression of this.fired.keys()) {
      if (!kept.has(expression)) this.fired.delete(expression);
    }
    this.crons = next;
  }

  tick(now = new Date()) {
    const parts = partsOf(now, this.timezone);
    for (const cron of this.crons) {
      if (!matches(cron, parts)) continue;
      if (this.fired.get(cron.expression) === parts.key) continue;
      this.fired.set(cron.expression, parts.key);
      this.onTick(cron.expression);
    }
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      try {
        this.tick();
      } catch (err) {
        console.error('[cron] 调度出错：', err.message || err);
      }
    }, this.intervalMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
