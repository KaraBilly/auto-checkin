/**
 * 启动配置：全部来自环境变量，缺关键项直接报错退出。
 */

import { join } from 'node:path';

const bool = (value, fallback = false) => {
  const text = String(value ?? '').trim();
  if (!text) return fallback;
  return /^(1|true|yes|on)$/i.test(text);
};

const text = (value) => String(value ?? '').trim();

export function loadConfig(source = process.env) {
  const masterKey = text(source.MASTER_KEY);
  if (!masterKey) {
    throw new Error('缺少 MASTER_KEY：生成方式 openssl rand -base64 32');
  }
  let masterBytes;
  try {
    masterBytes = Buffer.from(masterKey, 'base64');
  } catch {
    masterBytes = Buffer.alloc(0);
  }
  if (masterBytes.length !== 32) {
    throw new Error('MASTER_KEY 必须是 32 字节的 base64（44 个字符、以 = 结尾）：openssl rand -base64 32');
  }

  const adminToken = text(source.ADMIN_TOKEN);
  if (!adminToken) {
    throw new Error('缺少 ADMIN_TOKEN：控制台登录密码，生成方式 openssl rand -hex 24');
  }

  const timezone = text(source.TZ) || 'Asia/Shanghai';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
  } catch {
    throw new Error(`TZ 不是有效的时区名：${timezone}`);
  }

  const schedules = (text(source.CRON_SCHEDULE) || '10 8 * * *')
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter(Boolean);

  const dataDir = text(source.DATA_DIR) || './data';

  const server = {
    host: text(source.HOST) || '0.0.0.0',
    port: Number(text(source.PORT) || 8787),
    dataDir,
    kvFile: join(dataDir, 'kv.json'),
    timezone,
    schedules,
    runOnStart: bool(source.RUN_ON_START),
  };

  if (!Number.isInteger(server.port) || server.port < 1 || server.port > 65535) {
    throw new Error(`PORT 不是合法端口：${source.PORT}`);
  }

  const env = {
    MASTER_KEY: masterKey,
    ADMIN_TOKEN: adminToken,
    CRON_SECRET: text(source.CRON_SECRET),
    CRON_SCHEDULE: text(source.CRON_SCHEDULE),
    TZ: timezone,
    TG_BOT_TOKEN: text(source.TG_BOT_TOKEN),
    TG_CHAT_ID: text(source.TG_CHAT_ID),
    QQ_APP_ID: text(source.QQ_APP_ID),
    QQ_APP_SECRET: text(source.QQ_APP_SECRET),
    QQ_OPENID: text(source.QQ_OPENID),
    QQ_SANDBOX: bool(source.QQ_SANDBOX) ? '1' : '',
    FEISHU_WEBHOOK: text(source.FEISHU_WEBHOOK),
    FEISHU_SECRET: text(source.FEISHU_SECRET),
    QODER_MACHINE_TOKEN: text(source.QODER_MACHINE_TOKEN),
    QODER_MACHINE_CODE: text(source.QODER_MACHINE_CODE),
    QODER_MACHINE_TYPE: text(source.QODER_MACHINE_TYPE),
    MINIMAX_DESKTOP_VERSION: text(source.MINIMAX_DESKTOP_VERSION),
    TOKEN_EXPIRY_WARN_DAYS: text(source.TOKEN_EXPIRY_WARN_DAYS),
    CREDIT_EXPIRY_WARN_DAYS: text(source.CREDIT_EXPIRY_WARN_DAYS),
  };

  return { server, env };
}
