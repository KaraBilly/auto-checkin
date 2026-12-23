import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import app from '../src/app.js';
import { FileKV } from '../src/kv.js';
import { kvScope } from '../src/kvscope.js';
import { feishuSign } from '../src/notify.js';
import { classifyToken, formatTokenAlerts, jwtExpMs, normalizeExpiryMs, summarizeTokenAlerts } from '../src/token-expiry.js';
import { formatCreditAlerts, normalizeCreditExpiry, summarizeCreditExpiry } from '../src/credit-expiry.js';
import { matches, parseCron, Scheduler } from '../src/scheduler.js';
import { PAGE } from '../src/console.js';
import Minimax from '../src/platforms/minimax.js';
import Qoder from '../src/platforms/qoder.js';
import Trae from '../src/platforms/trae.js';
import WorkBuddy from '../src/platforms/workbuddy.js';

const MASTER_KEY = Buffer.alloc(32, 7).toString('base64');
const ADMIN_TOKEN = 'test-admin-token';

async function withEnv(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'checkin-test-'));
  const kv = new FileKV(join(dir, 'kv.json'));
  await kv.ready();
  const env = { KV: kv, MASTER_KEY, ADMIN_TOKEN, CRON_SECRET: 'test-cron' };
  try {
    await fn(env, kv);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const call = (env, path, init = {}) =>
  app.fetch(
    new Request('http://checkin.local' + path, {
      ...init,
      headers: { 'X-Admin-Token': ADMIN_TOKEN, ...(init.headers || {}) },
    }),
    env,
    { waitUntil() {} }
  );

test('四个平台模块都能加载且暴露 fetch / scheduled', () => {
  for (const mod of [Trae, WorkBuddy, Qoder, Minimax]) {
    assert.equal(typeof mod.fetch, 'function');
    assert.equal(typeof mod.scheduled, 'function');
  }
});

test('FileKV：读写、删除、TTL、前缀 list', async () => {
  await withEnv(async (_env, kv) => {
    assert.equal(await kv.get('missing'), null);

    await kv.put('a', '1');
    assert.equal(await kv.get('a'), '1');

    await kv.put('ttl', 'x', { expirationTtl: 60 });
    assert.equal(await kv.get('ttl'), 'x');

    // 手动把过期时间拨到过去，验证读的时候会被过滤掉
    kv.data.ttl = { v: 'x', e: Date.now() - 1 };
    assert.equal(await kv.get('ttl'), null);

    await assert.rejects(() => kv.put('bad', 'x', { expirationTtl: 5 }), /至少 60 秒/);

    await kv.put('trae:one', '1');
    await kv.put('wb:one', '2');
    const scoped = kvScope(kv, 'trae:');
    assert.deepEqual((await scoped.list()).keys, [{ name: 'one' }]);
    assert.equal(await scoped.get('one'), '1');

    await kv.delete('a');
    assert.equal(await kv.get('a'), null);
  });
});

test('控制台页面与鉴权', async () => {
  await withEnv(async (env) => {
    const page = await app.fetch(new Request('http://checkin.local/'), env, { waitUntil() {} });
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /MiniMax Code/);
    assert.match(html, /id="panel-minimax"/);

    const denied = await app.fetch(new Request('http://checkin.local/api/ping'), env, { waitUntil() {} });
    assert.equal(denied.status, 401);

    const ok = await call(env, '/api/ping');
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true });
  });
});

test('四个平台的账号列表与 /cron 都通', async () => {
  await withEnv(async (env) => {
    for (const key of ['trae', 'wb', 'qoder', 'minimax']) {
      const res = await call(env, `/${key}/api/list`);
      assert.equal(res.status, 200, key);
      const data = await res.json();
      assert.equal(data.accounts.length, 0, key);
    }

    const cron = await app.fetch(
      new Request('http://checkin.local/cron', { method: 'POST', headers: { 'X-Cron-Secret': 'test-cron' } }),
      env,
      { waitUntil() {} }
    );
    assert.equal(cron.status, 200);
    const body = await cron.json();
    for (const key of ['trae', 'wb', 'qoder', 'minimax']) {
      assert.ok(body[key], key);
    }

    const wrong = await app.fetch(
      new Request('http://checkin.local/cron', { method: 'POST', headers: { 'X-Cron-Secret': 'nope' } }),
      env,
      { waitUntil() {} }
    );
    assert.equal(wrong.status, 401);
  });
});

test('MiniMax 管理接口：改名 / 删除的入参校验', async () => {
  await withEnv(async (env) => {
    const bad = await call(env, '/minimax/api/rename', {
      method: 'POST',
      body: JSON.stringify({ id: 'nope', label: 'x' }),
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(bad.status, 404);

    const missing = await call(env, '/minimax/api/remove', {
      method: 'POST',
      body: JSON.stringify({}),
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(missing.status, 400);
  });
});

test('自动签到设置：默认开启、保存时间、开关关闭', async () => {
  await withEnv(async (env, kv) => {
    const first = await (await call(env, '/api/settings')).json();
    assert.equal(first.time, '08:10');
    assert.equal(first.fromPage, false);
    assert.equal(first.auto, true);

    const bad = await call(env, '/api/settings', {
      method: 'POST',
      body: JSON.stringify({ time: '25:00', auto: true }),
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(bad.status, 400);

    // 开着但没给时间 → 拒绝
    const noTime = await call(env, '/api/settings', {
      method: 'POST',
      body: JSON.stringify({ auto: true }),
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(noTime.status, 400);

    const ok = await call(env, '/api/settings', {
      method: 'POST',
      body: JSON.stringify({ time: '23:05', auto: true }),
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true, auto: true, cron: '05 23 * * *', time: '23:05', timezone: 'Asia/Shanghai' });
    assert.equal(await kv.get('settings:cron'), '05 23 * * *');
    assert.equal(await kv.get('settings:auto'), '1');

    // 关掉开关：不用给时间，之前的时间保留
    const off = await call(env, '/api/settings', {
      method: 'POST',
      body: JSON.stringify({ auto: false }),
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(off.status, 200);
    const offBody = await off.json();
    assert.equal(offBody.auto, false);
    assert.equal(offBody.time, '23:05');
    assert.equal(await kv.get('settings:auto'), '0');

    const again = await (await call(env, '/api/settings')).json();
    assert.equal(again.auto, false);
    assert.equal(again.time, '23:05');
    assert.equal(again.fromPage, true);

    // 关着时 /cron 直接跳过，不跑签到
    const cron = await app.fetch(
      new Request('http://checkin.local/cron', { method: 'POST', headers: { 'X-Cron-Secret': 'test-cron' } }),
      env,
      { waitUntil() {} }
    );
    assert.equal(cron.status, 200);
    assert.deepEqual(await cron.json(), { skipped: true, reason: '自动签到已关闭' });

    // 重新打开即恢复
    const on = await call(env, '/api/settings', {
      method: 'POST',
      body: JSON.stringify({ time: '06:30', auto: true }),
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(on.status, 200);
    const onBody = await on.json();
    assert.equal(onBody.auto, true);
    assert.equal(onBody.time, '06:30');
    assert.equal(await kv.get('settings:auto'), '1');
  });
});

test('调度器热更新：换时间即生效，同计划不重复触发', () => {
  const fired = [];
  const s = new Scheduler({ schedules: ['10 8 * * *'], timezone: 'Asia/Shanghai', onTick: (e) => fired.push(e) });
  s.setSchedules(['30 9 * * *']);
  s.tick(new Date('2026-12-09T01:30:00Z'));
  assert.deepEqual(fired, ['30 9 * * *']);
  s.tick(new Date('2026-12-09T01:30:40Z'));
  assert.equal(fired.length, 1);
  s.setSchedules(['30 9 * * *']);
  s.tick(new Date('2026-12-09T01:30:20Z'));
  assert.equal(fired.length, 1);
  // 关掉自动签到 = 清空计划，任何时刻都不再触发
  s.setSchedules([]);
  s.tick(new Date('2026-12-09T01:30:00Z'));
  assert.equal(fired.length, 1);
});

test('通知配置读写（provider 形状）', async () => {
  await withEnv(async (env) => {
    const save = await call(env, '/api/notify', {
      method: 'POST',
      body: JSON.stringify({
        telegram: { enabled: true, token: '123:abc', chatId: '42' },
        qq: { enabled: false, appId: '', secret: '', openid: '' },
        feishu: { enabled: true, webhook: 'https://open.feishu.cn/open-apis/bot/v2/hook/abc', secret: 'signed' },
      }),
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(save.status, 200);
    const saved = await save.json();
    assert.deepEqual(saved.channels.sort(), ['feishu', 'telegram']);

    const read = await call(env, '/api/notify');
    const cfg = await read.json();
    assert.deepEqual(cfg.providers.map((p) => p.key), ['telegram', 'qq', 'feishu']);

    const field = (key, id) => cfg.providers.find((p) => p.key === key).fields.find((f) => f.id === id);
    assert.equal(field('telegram', 'chatId').value, '42');
    assert.equal(field('telegram', 'token').value, '123:abc');
    assert.equal(cfg.providers.find((p) => p.key === 'telegram').enabled, true);
    assert.equal(cfg.providers.find((p) => p.key === 'qq').enabled, false);
    assert.equal(field('feishu', 'webhook').value, 'https://open.feishu.cn/open-apis/bot/v2/hook/abc');
    assert.equal(field('feishu', 'secret').value, 'signed');
    assert.equal(cfg.providers.find((p) => p.key === 'qq').helper, true);
    assert.equal(cfg.fromEnv, false);

    // 秘密字段留空沿用旧值，普通字段留空即清空
    const save2 = await call(env, '/api/notify', {
      method: 'POST',
      body: JSON.stringify({
        telegram: { enabled: true, token: '', chatId: '43' },
        qq: { enabled: false },
        feishu: { enabled: false, webhook: '', secret: '' },
      }),
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(save2.status, 200);
    const cfg2 = await (await call(env, '/api/notify')).json();
    assert.equal(field2(cfg2, 'telegram', 'token').value, '123:abc');
    assert.equal(field2(cfg2, 'telegram', 'chatId').value, '43');
    assert.equal(field2(cfg2, 'feishu', 'webhook').value, '');
    assert.equal(field2(cfg2, 'feishu', 'secret').value, 'signed');
    assert.equal(cfg2.providers.find((p) => p.key === 'feishu').enabled, false);

    // 启用但必填项没填全 → 拒绝保存
    const badSave = await call(env, '/api/notify', {
      method: 'POST',
      body: JSON.stringify({ feishu: { enabled: true, webhook: '', secret: '' } }),
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(badSave.status, 400);
    assert.match((await badSave.json()).error, /还没填全/);

    function field2(c, key, id) {
      return c.providers.find((p) => p.key === key).fields.find((f) => f.id === id);
    }
  });
});

test('通知渠道默认全部未启用', async () => {
  await withEnv(async (env) => {
    const cfg = await (await call(env, '/api/notify')).json();
    for (const p of cfg.providers) {
      assert.equal(p.enabled, false, p.key);
    }
  });
});

test('飞书加签：base64(HMAC-SHA256(timestamp+"\\n"+secret))', async () => {
  const ts = '1690000000';
  const secret = 'test-secret';
  const expect = createHmac('sha256', ts + '\n' + secret).update('').digest('base64');
  assert.equal(await feishuSign(secret, ts), expect);
});

test('Qoder 登录按区域给出不同的授权页', async () => {
  await withEnv(async (env) => {
    const start = async (region) => {
      const res = await call(env, '/qoder/api/login/start', {
        method: 'POST',
        body: JSON.stringify({ region }),
        headers: { 'Content-Type': 'application/json' },
      });
      assert.equal(res.status, 200);
      return res.json();
    };

    const cn = await start('cn');
    assert.equal(cn.region, 'cn');
    assert.equal(cn.regionName, '国内版');
    assert.ok(cn.authUrl.startsWith('https://qoder.com.cn/device/selectAccounts?'), cn.authUrl);

    const intl = await start('intl');
    assert.equal(intl.region, 'intl');
    assert.equal(intl.regionName, '国际版');
    assert.ok(intl.authUrl.startsWith('https://qoder.com/device/selectAccounts?'), intl.authUrl);

    // 授权参数一个都不能少，少了服务端会拒绝
    for (const d of [cn, intl]) {
      for (const key of ['challenge=', 'challenge_method=S256', 'machine_id=', 'nonce=']) {
        assert.ok(d.authUrl.includes(key), `${d.region} 缺 ${key}`);
      }
    }

    // 认不出的区域按国内版处理
    const unknown = await start('whatever');
    assert.equal(unknown.region, 'cn');
  });
});

test('cron 解析与匹配', () => {
  const daily = parseCron('10 8 * * *');
  assert.ok(matches(daily, { minute: 10, hour: 8, dom: 1, month: 1, dow: 3 }));
  assert.ok(!matches(daily, { minute: 11, hour: 8, dom: 1, month: 1, dow: 3 }));

  const step = parseCron('*/15 * * * *');
  assert.ok(matches(step, { minute: 0, hour: 3, dom: 1, month: 1, dow: 0 }));
  assert.ok(matches(step, { minute: 45, hour: 3, dom: 1, month: 1, dow: 0 }));
  assert.ok(!matches(step, { minute: 46, hour: 3, dom: 1, month: 1, dow: 0 }));

  // 日与周同时限定时取并集
  const both = parseCron('0 0 1 * 1');
  assert.ok(matches(both, { minute: 0, hour: 0, dom: 1, month: 5, dow: 3 }));
  assert.ok(matches(both, { minute: 0, hour: 0, dom: 9, month: 5, dow: 1 }));
  assert.ok(!matches(both, { minute: 0, hour: 0, dom: 9, month: 5, dow: 3 }));

  assert.throws(() => parseCron('10 8 * *'), /5 段/);
  assert.throws(() => parseCron('70 8 * * *'), /超出范围/);
});

test('调度器按分钟去重', () => {
  const fired = [];
  const scheduler = new Scheduler({
    schedules: ['10 8 * * *'],
    timezone: 'Asia/Shanghai',
    onTick: (expr) => fired.push(expr),
  });

  const at = new Date('2026-01-01T00:10:00Z'); // Asia/Shanghai 08:10
  scheduler.tick(at);
  scheduler.tick(new Date(at.getTime() + 15_000));
  assert.deepEqual(fired, ['10 8 * * *']);

  scheduler.tick(new Date(at.getTime() + 60_000));
  assert.equal(fired.length, 1);
});


test('令牌过期时间解析与分级', () => {
  const now = Date.UTC(2026, 11, 23, 0, 0, 0);
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const jwt = (exp) => b64({ alg: 'none' }) + '.' + b64({ exp }) + '.sig';
  const sec = Math.floor((now + 3 * 86400e3) / 1000);

  assert.equal(jwtExpMs(jwt(sec)), sec * 1000);
  assert.equal(jwtExpMs('not-a-jwt'), 0);
  assert.equal(normalizeExpiryMs(sec), sec * 1000);
  assert.equal(normalizeExpiryMs(sec * 1000), sec * 1000);
  // Qoder 返回 ISO 时间字符串；Trae 返回毫秒整数
  assert.equal(normalizeExpiryMs('2027-12-18T13:41:56Z'), Date.parse('2027-12-18T13:41:56Z'));
  assert.equal(normalizeExpiryMs('1813585338709'), 1813585338709);

  // 超过提醒窗口
  assert.equal(classifyToken({ expiresAt: now + 20 * 86400e3, now }).tokenState, 'ok');
  // 7 天内
  const warn = classifyToken({ expiresAt: now + 3 * 86400e3, now, warnDays: 7 });
  assert.equal(warn.tokenState, 'expiring');
  assert.equal(warn.tokenLevel, 'warn');
  // 最后 1 天
  const urgent = classifyToken({ expiresAt: now + 5 * 3600e3, now, warnDays: 7 });
  assert.equal(urgent.tokenState, 'expiring');
  assert.equal(urgent.tokenLevel, 'urgent');
  // 已过期 / 被服务端判失效
  assert.equal(classifyToken({ expiresAt: now - 1, now }).tokenState, 'expired');
  assert.equal(classifyToken({ expiresAt: 0, dead: true, now }).tokenState, 'expired');
  // 没有过期时间不误报
  assert.equal(classifyToken({ expiresAt: 0, now }).tokenState, 'unknown');

  const text = formatTokenAlerts([
    { platform: 'qoder', id: '1', label: '备用号', tokenState: 'expired', tokenLevel: 'expired', tokenExpiresAt: now - 86400e3 },
    { platform: 'trae', id: '2', label: '主号', tokenState: 'expiring', tokenLevel: 'warn', tokenExpiresAt: now + 2 * 86400e3 },
  ], now);
  assert.match(text, /令牌过期提醒/);
  assert.match(text, /Trae/);
  assert.match(text, /主号/);
  assert.match(text, /Qoder/);
  assert.match(text, /备用号/);
  assert.match(text, /已过期/);
});

test('令牌过期提醒接口：无账号时为空', async () => {
  await withEnv(async (env) => {
    const res = await call(env, '/api/token-alerts');
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.deepEqual(data.alerts, []);
    assert.equal(data.warningDays, 7);

    // 没有账号也没配渠道时，签到后的提醒检查安静跳过
    const cron = await app.fetch(
      new Request('http://checkin.local/cron', { method: 'POST', headers: { 'X-Cron-Secret': 'test-cron' } }),
      env,
      { waitUntil() {} }
    );
    assert.equal(cron.status, 200);
    const body = await cron.json();
    assert.equal(body.tokenAlerts, undefined);
    assert.equal(body.tokenNotifyError, undefined);
  });
});


test('按平台汇总 N 天内令牌到期数量', () => {
  const now = Date.UTC(2026, 11, 23, 0, 0, 0);
  const summary = summarizeTokenAlerts([
    { platform: 'trae', id: '1', tokenState: 'ok', tokenExpiresAt: now + 2 * 86400e3 },
    { platform: 'trae', id: '2', tokenState: 'expiring', tokenExpiresAt: now + 6 * 3600e3 },
    { platform: 'wb', id: '3', tokenState: 'ok', tokenExpiresAt: now + 30 * 86400e3 },
    { platform: 'wb', id: '4', tokenState: 'expired', lastState: 'token_dead' },
    { platform: 'qoder', id: '5', tokenState: 'unknown' },
    { platform: 'minimax', id: '6', tokenState: 'ok', tokenExpiresAt: now + 8 * 86400e3, accessExpiresAt: now + 12 * 3600e3 },
  ], { days: 7, now });
  const row = (k) => summary.platforms.find((p) => p.platform === k);
  assert.equal(row('trae').expiringWithinDays, 2);
  assert.equal(row('wb').expired, 1);
  assert.equal(row('qoder').unknown, 1);
  assert.equal(row('minimax').expiringWithinDays, 0);
  // access token 单独计数：会自动续期，但不和 refresh token 混在一起
  assert.equal(row('minimax').accessExpiringWithinDays, 1);
  assert.equal(row('minimax').nextAccessExpiresAt, now + 12 * 3600e3);
  assert.equal(summary.totals.expiringWithinDays, 2);
  assert.equal(summary.totals.expired, 1);
  assert.equal(summary.totals.unknown, 1);
  assert.equal(summary.totals.accessExpiringWithinDays, 1);

  const text = formatTokenAlerts([
    { platform: 'trae', id: '1', label: '主号', tokenState: 'expiring', tokenLevel: 'warn', tokenExpiresAt: now + 2 * 86400e3 },
  ], now, { days: 7, summary: summary.platforms });
  assert.match(text, /7 天内令牌过期情况/);
  assert.match(text, /Trae 即将过期 2/);
  assert.match(text, /WorkBuddy 已过期 1/);
});

test('令牌过期提醒接口返回按平台汇总', async () => {
  await withEnv(async (env) => {
    const res = await call(env, '/api/token-alerts?days=7');
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.days, 7);
    assert.equal(data.summary.length, 4);
    for (const p of data.summary) {
      assert.equal(p.expiringWithinDays, 0);
      assert.equal(p.expired, 0);
      assert.equal(p.total, 0);
    }
    assert.equal(data.totals.total, 0);
  });
});

test('积分过期汇总：按平台统计 N 天内到期的积分', () => {
  const now = Date.UTC(2026, 11, 23, 0, 0, 0);
  const summary = summarizeCreditExpiry([
    {
      platform: 'trae',
      id: 't1',
      label: '主号',
      packs: [
        { remaining: 50, expiresAt: now + 2 * 86400e3 },
        { remaining: 100, expiresAt: now + 30 * 86400e3 },
        { remaining: 30, expiresAt: now - 86400e3 },
      ],
    },
    {
      platform: 'wb',
      id: 'w1',
      label: '新号',
      packs: [
        { remaining: 100, expiresAt: now + 6 * 86400e3 },
        { remaining: 500, expiresAt: 0 },
      ],
    },
    { platform: 'qoder', id: 'q1', label: 'Q', packs: [{ remaining: 206, expiresAt: 0 }] },
    { platform: 'minimax', id: 'm1', label: 'M', packs: [{ remaining: 400, expiresAt: now + 10 * 86400e3 }] },
  ], { days: 7, now });
  const row = (k) => summary.platforms.find((p) => p.platform === k);
  assert.equal(row('trae').expiringCredits, 50);
  assert.equal(row('trae').expiringPackages, 1);
  assert.equal(row('trae').expiredCredits, 30);
  assert.equal(row('trae').totalRemaining, 180);
  assert.equal(row('wb').expiringCredits, 100);
  assert.equal(row('wb').noExpiryCredits, 500);
  assert.equal(row('wb').nextExpiresAt, now + 6 * 86400e3);
  assert.equal(row('qoder').hasExpiry, false);
  assert.equal(row('qoder').noExpiryCredits, 206);
  assert.equal(row('qoder').expiringCredits, 0);
  assert.equal(row('minimax').expiringCredits, 0);
  assert.equal(row('minimax').totalRemaining, 400);
  assert.equal(summary.totals.expiringCredits, 150);
  assert.equal(summary.totals.expiredCredits, 30);
  assert.equal(summary.totals.noExpiryCredits, 706);
  assert.equal(summary.expiring.length, 2);

  // WorkBuddy 的北京时间字符串也能解析
  const ms = normalizeCreditExpiry('2027-01-10 16:47:26');
  assert.equal(ms, Date.parse('2027-01-10T16:47:26+08:00'));
  assert.equal(normalizeCreditExpiry('9999-12-31T00:00:00Z') > Date.now() + 100 * 365 * 86400e3, true);

  const text = formatCreditAlerts([
    { platform: 'trae', id: 't1', label: '主号', packs: [{ remaining: 50, expiresAt: now + 2 * 86400e3 }] },
    { platform: 'qoder', id: 'q1', label: 'Q', packs: [{ remaining: 206, expiresAt: 0 }] },
  ], now, { days: 7 });
  assert.match(text, /积分过期提醒/);
  assert.match(text, /7 天内积分过期情况/);
  assert.match(text, /Trae 50 积分/);
  assert.match(text, /Qoder 无到期信息/);
  assert.match(text, /主号：50 积分/);
});

test('积分过期接口：无账号时各平台为空', async () => {
  await withEnv(async (env) => {
    const res = await call(env, '/api/credit-expiry?days=7');
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.days, 7);
    assert.equal(data.summary.length, 4);
    assert.equal(data.totals.expiringCredits, 0);
    assert.equal(data.totals.totalRemaining, 0);
    assert.deepEqual(data.expiring, []);

    // 没有账号也没配渠道时，签到后的积分提醒安静跳过
    const cron = await app.fetch(
      new Request('http://checkin.local/cron', { method: 'POST', headers: { 'X-Cron-Secret': 'test-cron' } }),
      env,
      { waitUntil() {} }
    );
    assert.equal(cron.status, 200);
    const body = await cron.json();
    assert.equal(body.creditAlerts, undefined);
    assert.equal(body.creditNotifyError, undefined);
  });
});


test('控制台脚本：四个平台共用渲染，WorkBuddy 有账号时正常显示', () => {
  const scripts = [...PAGE.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(scripts.length >= 1);
  const code = scripts[0];

  // 最小 DOM 桩：够让脚本在 Node 里跑完顶层绑定，并能验证 renderPlatform 不报错
  const makeEl = (id = '') => {
    const el = {
      id,
      dataset: {},
      hidden: false,
      innerHTML: '',
      textContent: '',
      value: '',
      checked: false,
      disabled: false,
      style: { setProperty() {} },
      classList: { add() {}, remove() {}, toggle() {} },
      addEventListener() {},
      setAttribute() {},
      insertBefore() {},
      focus() {},
      select() {},
      closest() { return null; },
      querySelector() { return makeEl(); },
      querySelectorAll() { return []; },
      get offsetWidth() { return 100; },
      get offsetHeight() { return 40; },
    };
    return el;
  };
  const byId = new Map();
  const byCard = new Map();
  const getById = (id) => {
    const key = id.replace(/^#/, '');
    if (!byId.has(key)) byId.set(key, makeEl(key));
    return byId.get(key);
  };
  const doc = {
    querySelector(sel) {
      const card = /^\[data-accounts-card="([^"]+)"\]$/.exec(sel);
      if (card) {
        if (!byCard.has(card[1])) byCard.set(card[1], makeEl());
        return byCard.get(card[1]);
      }
      if (sel.startsWith('#')) return getById(sel);
      return makeEl();
    },
    querySelectorAll() { return []; },
    getElementById(id) { return getById(id); },
    createElement() { return makeEl(); },
    addEventListener() {},
  };
  const win = {
    addEventListener() {},
    matchMedia() { return { matches: false }; },
    open() { return null; },
  };
  const ctx = {
    document: doc,
    window: win,
    location: { origin: 'http://localhost' },
    navigator: { platform: 'MacIntel' },
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    fetch: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    setInterval: () => 0,
    clearInterval: () => {},
    setTimeout: (fn) => 0,
    clearTimeout: () => {},
    console,
    Promise,
    Date,
    Number,
    String,
    Array,
    Object,
    JSON,
    Math,
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(code, ctx);

  assert.equal(typeof ctx.bjToday, 'function');
  assert.equal(typeof ctx.renderPlatform, 'function');

  // WorkBuddy：列表渲染 + 按北京时间补 signedToday / ranToday
  const wb = {
    accounts: [
      {
        id: 'a1', label: 'Aureliano', lastState: 'checked', lastMsg: '+100 积分',
        lastRun: ctx.bjToday() + 'T15:59:07.969 +08:00', lastOkDate: ctx.bjToday(),
        streak: 17, total: 1700, tokenState: 'ok',
      },
    ],
  };
  ctx.renderPlatform('wb', wb);
  assert.equal(wb.accounts[0].signedToday, true);
  assert.equal(wb.accounts[0].ranToday, true);
  const html = byId.get('list-wb').innerHTML;
  assert.match(html, /Aureliano/);
  assert.match(html, /已签/);
  assert.match(html, /17 天/);
  assert.match(html, /1700/);
  assert.equal(byId.get('cnt-wb').textContent, '1/1');

  // 其余平台同样走 renderPlatform，不应抛错
  for (const [key, acc] of [
    ['trae', { id: 't1', label: 'T', lastState: 'checked', lastCredit: 50, credits: 400, signedToday: true }],
    ['qoder', { id: 'q1', label: 'Q', lastState: 'checked', lastCredit: 100, totalCredit: 700, region: 'intl', signedToday: true }],
    ['minimax', { id: 'm1', label: 'M', lastState: 'checked', lastCredit: 400, totalCredit: 7000, streak: 2, region: 'cn', signedToday: true }],
  ]) {
    ctx.renderPlatform(key, { accounts: [acc] });
    assert.match(byId.get('list-' + key).innerHTML, /已签/, key);
  }

  // 空账号列表也正常给出提示
  ctx.renderPlatform('wb', { accounts: [] });
  assert.match(byId.get('list-wb').innerHTML, /还没有账号/);

  // 过期汇总按平台渲染成两张卡片（积分 + 令牌）
  ctx.state.creditSummary = {
    days: 7,
    summary: [{ platform: 'wb', accounts: 2, expiringCredits: 0, expiredCredits: 0, totalRemaining: 3282.79, hasExpiry: true, nextExpiresAt: 1798732799000, errors: 0 }],
  };
  ctx.state.tokenSummary = {
    days: 7,
    summary: [{ platform: 'wb', total: 2, expiringWithinDays: 0, expired: 0, unknown: 0, accessExpiringWithinDays: 0, nextRefreshExpiresAt: 1800628406658 }],
    alerts: [],
  };
  ctx.renderPlatformSummary('wb');
  const sum = byId.get('platform-summary-wb').innerHTML;
  assert.match(sum, /class="expiry"/);
  assert.equal((sum.match(/class="exp-card"/g) || []).length, 2);
  assert.match(sum, /7 天内积分到期/);
  assert.match(sum, /7 天内令牌到期/);
  assert.match(sum, /余额 3282\.79/);
  assert.match(sum, /最近到期/);
  assert.ok(!sum.includes('toksum'));
});

test('控制台四个平台面板结构一致（同为两栏，MiniMax 不特殊占满整行）', () => {
  const panels = [...PAGE.matchAll(/<section class="panel" id="panel-([a-z]+)"[\s\S]*?<\/section>/g)];
  assert.equal(panels.length, 4);
  for (const [, key] of panels) {
    assert.ok(PAGE.includes(`data-accounts-card="${key}"`), key);
  }
  assert.ok(!PAGE.includes('cols--wide'), '不应再有给 MiniMax 单独占满整行的 cols--wide');
  const minimaxPanel = panels.find((m) => /data-accounts-card="minimax"/.test(m[0]))[0];
  assert.match(minimaxPanel, /<div class="cols">\s*<div class="card" data-accounts-card="minimax">/);
});


test('控制台过期汇总改为结构化卡片布局', () => {
  assert.match(PAGE, /\.expiry\{display:grid/);
  assert.match(PAGE, /\.exp-card/);
  assert.match(PAGE, /function creditSummaryCardHtml/);
  assert.match(PAGE, /function tokenSummaryCardHtml/);
  assert.ok(!PAGE.includes('class="toksum"'), '不应再输出旧的单行 toksum');
  // 表格有最小宽度和状态列最小宽度，窄卡片下不会把状态挤成一列
  assert.match(PAGE, /\.list table\{width:100%;min-width:560px/);
  assert.match(PAGE, /\.list td\.st\{min-width:110px\}/);
});
