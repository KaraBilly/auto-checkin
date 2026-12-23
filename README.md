# Auto Checkin —— Trae / WorkBuddy / Qoder / MiniMax Code 每日签到

自托管的每日签到服务：把四个 AI 编程平台的每日签到搬到自己的服务器上跑，**不用开电脑、不用装客户端、不用守时间**。各平台扫码登录一次把账号托管进去，之后服务自己续期令牌、按时签到，并可推送结果通知。

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg)](package.json)
[![Docker](https://img.shields.io/badge/docker-ready-blue.svg)](Dockerfile)
[![Cloudflare Workers](https://img.shields.io/badge/cloudflare_workers-ready-orange.svg)](wrangler.toml.example)

- **零依赖**：只用 Node 22+ 内置能力（`fetch` / `crypto.subtle` / `node:http`），不需要 `npm install`
- **数据自持**：令牌与通知配置以 AES-256-GCM 加密存在 `DATA_DIR/kv.json`
- **自带定时**：内置 cron 调度，也支持外部调度器打 `/cron`
- **通知可选**：Telegram / QQ 官方机器人 / 飞书机器人

## 支持的平台

| | Trae | WorkBuddy | Qoder | MiniMax Code |
| --- | --- | --- | --- | --- |
| 加账号 | 抖音扫码 | 微信扫码 | 官网设备授权（国内版 / 国际版） | 官方 OAuth 设备码（国内版 / 国际版） |
| 签到内容 | 每日积分领取 | 每日签到 | 每日活动领取（credits） | 每日签到积分 |
| 列表额外信息 | 余额、本次到账 | 连签天数、本期累计 | 本次到账、累计领取 | 连签天数、本次到账、累计领取 |

## 部署

### Docker Compose（推荐）

```bash
git clone https://github.com/KaraBilly/auto-checkin.git
cd auto-checkin
cp .env.example .env
# 编辑 .env，生成并填入两个必填密钥
openssl rand -base64 32   # → MASTER_KEY（44 字符，以 = 结尾）
openssl rand -hex 24      # → ADMIN_TOKEN（控制台登录密码）
docker compose up -d
```

打开 `http://<你的机器 IP>:8787`，输入 `ADMIN_TOKEN` 登录，然后在控制台里添加账号。

> `MASTER_KEY` 是加密所有令牌的根密钥，丢了就只能重新扫码登录——**存进密码管理器**。
> `data/kv.json` 里虽然是密文，也不要提交到仓库（已在 `.gitignore` 里）。

### 直接 docker run

```bash
docker build -t auto-checkin .
docker run -d --name auto-checkin --restart unless-stopped \
  -p 8787:8787 \
  -v "$PWD/data:/data" \
  -e MASTER_KEY="$(openssl rand -base64 32)" \
  -e ADMIN_TOKEN="$(openssl rand -hex 24)" \
  -e TZ=Asia/Shanghai \
  auto-checkin
```

### 不用 Docker

```bash
node --version   # 需要 >= 22
MASTER_KEY="$(openssl rand -base64 32)" ADMIN_TOKEN="$(openssl rand -hex 24)" node src/server.js
```

### 一键发到远端主机（deploy.sh）

仓库自带 [deploy.sh](deploy.sh)：同步代码 → 准备 `.env` → 构建启动 → 健康检查，全部通过 SSH 完成。先在 `~/.ssh/config` 里配好目标主机，然后：

```bash
DEPLOY_HOST=my-server ./deploy.sh
DEPLOY_HOST=my-server DEPLOY_DIR=apps/checkin PORT=9000 ./deploy.sh
```

`DEPLOY_HOST` 必填（SSH 别名或 `user@host`）。首次部署会在远端生成 `.env`（`MASTER_KEY` / `ADMIN_TOKEN` / `CRON_SECRET`，权限 600）；之后每次部署都保留远端已有的 `.env` 和 `data/`，只更新代码。

```bash
ssh my-server "grep ^ADMIN_TOKEN ~/daily-checkin/.env"           # 拿登录密码
ssh my-server "docker logs -f daily-checkin"                     # 看日志
ssh my-server "cd ~/daily-checkin && docker compose restart"     # 重启
ssh my-server "cp ~/daily-checkin/data/kv.json ~/kv-backup.json" # 备份（密文）
```

### Cloudflare Workers

项目本体就是 Worker 形态（`src/app.js` 即入口，数据走 KV、定时走 Cron Triggers），不想养服务器可以直接发到 Cloudflare Workers：

1. 安装 wrangler（`npm i -g wrangler`，或全程用 `npx wrangler`）
2. 建 KV 命名空间，把输出的 id 填进配置：

   ```bash
   npx wrangler kv namespace create KV
   cp wrangler.toml.example wrangler.toml   # 编辑，把 KV id 填进去
   ```

3. 设置密钥（每条命令都是「粘贴一行、回车」）：

   ```bash
   npx wrangler secret put MASTER_KEY    # openssl rand -base64 32 的输出
   npx wrangler secret put ADMIN_TOKEN   # openssl rand -hex 24 的输出，控制台登录密码
   npx wrangler secret put CRON_SECRET
   ```

4. 部署并打开控制台：

   ```bash
   npx wrangler deploy
   # 控制台形如 https://auto-checkin.<你的子域>.workers.dev/
   ```

注意事项：

- 定时来自 `wrangler.toml` 的 `[triggers] crons`（**UTC 时间**，`10 0 * * *` = 北京时间 08:10）；`CRON_SCHEDULE` / `RUN_ON_START` / `PORT` / `HOST` / `DATA_DIR` 是自托管专属，在 Worker 上不生效
- 控制台「自动签到」的开关和时间存在 KV 里，Worker 上同样生效：关掉后 Cron Triggers 到点也不会执行签到
- 数据存在 KV 命名空间（绑定名 `KV`），同样用 `MASTER_KEY` 加密；免费版每天 1000 次写 / 10 万次读，几个账号的日常签到绰绰有余
- 配置里已开 `nodejs_compat`（MiniMax 适配层用到 `node:crypto` 的 md5）
- 也可以照旧用外部定时器打 `POST /cron`（带 `X-Cron-Secret`）

## 环境变量

| 变量 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- |
| `MASTER_KEY` | ✅ | — | 32 字节 base64，派生所有加密密钥 |
| `ADMIN_TOKEN` | ✅ | — | 控制台登录密码 |
| `CRON_SECRET` | | 回退 `ADMIN_TOKEN` | 外部调度器调 `/cron` 的口令 |
| `CRON_SCHEDULE` | | `10 8 * * *` | 5 段 cron，**按 `TZ` 解释**，多条用逗号分隔 |
| `TZ` | | `Asia/Shanghai` | 定时任务时区；各平台「今天」按北京时间（UTC+8）判定，与平台服务器口径一致 |
| `RUN_ON_START` | | `0` | 置 `1` 则启动时立刻跑一轮 |
| `PORT` / `HOST` | | `8787` / `0.0.0.0` | 监听地址 |
| `DATA_DIR` | | `./data`（容器内 `/data`） | 数据目录 |
| `TG_BOT_TOKEN` / `TG_CHAT_ID` | | — | Telegram 通知（也可在控制台填） |
| `QQ_APP_ID` / `QQ_APP_SECRET` / `QQ_OPENID` / `QQ_SANDBOX` | | — | QQ 官方机器人通知 |
| `FEISHU_WEBHOOK` / `FEISHU_SECRET` | | — | 飞书机器人通知 |
| `QODER_MACHINE_TOKEN` / `QODER_MACHINE_CODE` / `QODER_MACHINE_TYPE` | | — | Qoder 设备通行证（UMID 三件套），**国际版必需**，见下文 |
| `MINIMAX_DESKTOP_VERSION` | | `0.8.7` | MiniMax Code 客户端版本号，接口升级后可跟着调 |
| `TOKEN_EXPIRY_WARN_DAYS` | | `7` | 令牌过期提前几天提醒（网页横幅 + 通知渠道） |
| `CREDIT_EXPIRY_WARN_DAYS` | | 沿用 `TOKEN_EXPIRY_WARN_DAYS`（默认 `7`） | 积分过期提前几天提醒（网页汇总条 + 通知渠道） |

## 使用

登录后就是控制台，四个平台的账号、定时签到和通知都在这一页管理：

![签到控制台](docs/screenshots/console.png)

### 添加账号

登录控制台后按标签页添加，四个平台的登录方式各不相同。

**Trae：抖音扫码** —— 点「添加账号」→ 抖音扫码确认 → 浏览器会跳到一个**打不开的** `127.0.0.1` 页面（正常现象）→ 复制地址栏整段链接，回控制台粘到输入框（粘贴即生效）。

> 粘的是扫码之后那个 `127.0.0.1:17388/...` 的地址，不是前面授权页的地址。

**WorkBuddy：微信扫码** —— 点「添加账号」→ 新窗口打开官方登录页 → 微信扫码确认 → 账号自动出现，窗口自动关闭。二维码约 5–6 分钟有效。

**Qoder：设备授权** —— 点「添加账号（国内版 / 国际版）」→ 在新窗口登录并确认授权 → 服务轮询到结果后自动入库。两边是独立的账号体系，需要分别添加：

| | 授权页 | 接口 |
| --- | --- | --- |
| 国内版 | `qoder.com.cn` | `openapi.qoder.com.cn` |
| 国际版 | `qoder.com` | `openapi.qoder.sh` |

> 国际版必须配置 UMID 三件套（`QODER_MACHINE_TOKEN` / `QODER_MACHINE_CODE` / `QODER_MACHINE_TYPE`）：缺了它服务端不报错，只会静默退化成只下发营销卡，`claimable` 变 `false`，拿不到每日 credits。国内版目前更宽松，留空也能领。三件套取自本机 Qoder 客户端的 `~/.qoder/umid-cache.json`（或 `~/.qoder-cn/umid-cache.json`），三者必须配套，缺一个就不发；客户端重装或 UMID 轮换后需要同步更新。账号列表里会显示「国际版」小标。

**MiniMax Code：设备码登录** —— 点「添加账号（国内版 / 国际版）」→ 页面显示一串授权码，并在新窗口打开官方授权页 → 登录并确认 → 本页自动保存账号。设备码约 5 分钟有效。

走的是官方 OAuth 设备码流程（`/oauth2/device/code` + PKCE），拿到的是**一条独立的 refresh token 链**，不会顶掉本机 MiniMax Code 客户端的登录态。access token 约 1 小时过期，服务会在到期前自动用 refresh token 换新并立刻落盘。

### 控制台

顶栏「今日已签」是四个平台合计；「全部签到」四个平台一起跑；「自动签到」设置每天定时的时间和总开关；标签页分别管理，标签上的数字是当日已签数。

| 标签 | 含义 |
| --- | --- |
| 已签 | 今天签上了，下方显示到账金额 |
| 今日未签 | 还没跑，或还没到定时时间 |
| 无可领 | 接口通了但没有可领项，下方一行写明接口返回了什么 |
| 限流 N 分钟 | 服务端限流，已按账号冷却，到点自动重试 |
| 待确认 | 提交成功但没收到回执，下一轮再查 |
| 签到失败 | 请求出错，下方显示原因 |
| 令牌失效 | 登录态失效（改过密码、在别处登出），删掉重新添加 |

> 备注名优先取账号昵称，取不到时是 `Trae-xxxx` 这类占位名。点名字或右边的铅笔可以就地改名。
>
> 「累计」是本工具自己记的领取量，不是官网余额（这些接口不返回余额）。

### 定时签到

**内置调度（推荐）**：`CRON_SCHEDULE` 按 **`TZ` 时区**解释，默认 `10 8 * * *` 即每天 08:10（`TZ=Asia/Shanghai`）。多条用逗号分隔，例如 `10 8 * * *,30 12 * * *`。

控制台右上角「自动签到」里可以选一个每天的时间，也可以把整个自动签到**关掉**：保存后立即生效（不用重启），存在数据文件里，此后以页面设置为准，环境变量 `CRON_SCHEDULE` 不再起作用。关闭后内置调度、`/cron` 入口和启动补签都不会再自动跑，顶栏「签到全部账号」等手动操作不受影响。时间不填、只关开关也可以保存，之后再打开开关时间还在。

> **Qoder 的每日 credits 每天 10:00（UTC+8）刷新**：一轮的窗口是当天 10:00 → 次日 09:59，漏领不补。定时时间早于 10:00（比如默认的 08:10）时，领到的是**上一轮**——签到确实成功、credits 也真到账，但 10:00 之后新一轮又开了，白天打开客户端看到的永远是「还能领」。所以自动签到时间建议设在 10:00 之后（例如 10:10），这样每天领的是当天那一轮，还留出近 24 小时的补签余量。

**外部定时器**：

```bash
curl -X POST http://127.0.0.1:8787/cron -H "X-Cron-Secret: 你的CRON_SECRET"
# 或者用 URL 参数（适合不方便自定义请求头的面板）
curl -X POST "http://127.0.0.1:8787/cron?key=你的CRON_SECRET"
```

- **不会重复加分**：签到接口幂等，多调几次只是多跑几遍流程，已经领过的会显示「今日已签」。
- `/cron` 走 `force=false`：账号在冷却期内、或今天已签，会直接跳过。想强制重试用控制台的「全部签到」按钮（`force=1`）。
- 口令错了返回 401；没配任何口令返回 500。
- 配了通知渠道时，发送失败会多一个 `notifyError` 字段。

### 结果通知

点顶栏「通知设置」打开配置，下拉框切换渠道，每个渠道**默认未启用**：填全必填项、勾选「启用这个渠道」后才能保存，填完点「发测试消息」就能立刻验证。也可以直接用环境变量配（控制台保存后会改存进数据文件）。

![通知设置](docs/screenshots/notify.png)

- **Telegram**：找 [@BotFather](https://t.me/BotFather) 发 `/newbot` 拿 Bot Token；先给 bot 发一条消息，再打开 `https://api.telegram.org/bot<token>/getUpdates` 取 `chat.id`。
- **QQ 官方机器人**：到 [q.qq.com](https://q.qq.com) 创建机器人拿 AppID / AppSecret。**OpenID 用一个本机脚本拿**，不需要域名、不需要备案：

  ```bash
  curl -O http://你的地址:8787/qq/openid-helper.mjs && node openid-helper.mjs <AppID> <AppSecret>
  ```

  脚本连上 QQ 的 WebSocket 网关等 60 秒，这期间用手机 QQ 给机器人发一条私聊消息，它会把 `user_openid` 打印出来然后自己退出。
- **飞书机器人**：在飞书群里「设置 → 群机器人 → 添加机器人 → 自定义机器人」拿 Webhook 地址。机器人开了「签名校验」就把加签密钥一起填上（算法 `base64(HMAC-SHA256(timestamp+"\n"+secret))`，已按官方实现）。

通知长这样：

```
📋 签到完成 · 12-09 08:10
Trae  ✅ 1/1
   · 我的号 领取成功 +50 积分
WorkBuddy  ✅ 0/1 · 已签 1
Qoder  ⚠️ 1/2 · 失败 1
   · 备用号 没有可领取的活动
MiniMax Code  ✅ 1/1
   · 示例号 签到成功 +100 积分（第 3 天）
```

通道全部失败不影响签到结果，错误只会记在接口返回的 `notifyError` 里。

### 令牌过期提醒

除签到结果外，服务还会检查四个平台每个账号的登录令牌（refresh token）过期时间：

- **网页**：每个平台标签页的账号卡片里都有一行「7 天内令牌到期」汇总（即将过期 / 已过期 / 未识别到期时间，另列 access token 到期数并显示该平台最近 access / refresh 到期时间，可用 `?days=N` 调整天数）；有临期或失效账号时卡片里还会出现提醒横幅，账号行里也会显示「令牌即将过期 / 令牌已失效」小标。
- 各平台过期时间来源：Trae 取刷新接口的 `RefreshExpireAt` / `TokenExpireAt`；Qoder 取刷新/授权接口的 `refresh_token_expires_at` / `expires_at`（ISO 时间）；WorkBuddy 取 refresh token JWT 的 `exp`；MiniMax 取刷新响应的 `expires_in`（access token，约 12 小时，会自动续期），其 refresh token 为不透明字符串且接口不返回到期时间，因此只显示 access token 到期、refresh 到期标为未识别，不会误报。
- **通知渠道**（飞书 / Telegram / QQ 机器人）：「签到全部账号」、定时签到和 `/cron` 跑完后，若存在已失效或即将过期的账号，会按已启用的渠道再发一条「⏰ 令牌过期提醒」，写明平台、账号、剩余时间和过期时间。
- 提前提醒天数由 `TOKEN_EXPIRY_WARN_DAYS` 控制（默认 7 天，最后 1 天标为紧急）；同一账号同一天同一级别只提醒一次，级别升级（即将过期 → 已失效）当天会再提醒一次。
- 各平台续期时拿到新的 refresh token 会同步更新过期时间；如果响应里没有可读的过期时间，则该账号不显示过期时间、也不会误报。
- 也可以直接查询 `GET /api/token-alerts?days=7`，返回 `summary`（每个平台的 `expiringWithinDays` / `expired` / `unknown` / `accessExpiringWithinDays` / `nextRefreshExpiresAt` / `nextAccessExpiresAt` / `total`）、`totals` 和 `alerts` 列表。

### 积分过期提醒

「7 天内有多少积分要过期」按平台汇总，和登录令牌是两套数据（取各平台真实的积分包到期时间）：

- **网页**：每个平台标签页的账号卡片里都有一行「7 天内积分到期」汇总（即将过期积分数 / 已过期积分 / 余额 / 最近到期时间，可用 `?days=N` 调整天数），四个平台共用同一套卡片结构、标签页文案和渲染逻辑。
- **通知渠道**（飞书 / Telegram / QQ 机器人）：「签到全部账号」、定时签到和 `/cron` 跑完后，若存在 N 天内即将过期或已过期的积分，会按已启用的渠道发一条「🪙 积分过期提醒」，写明每个账号的剩余积分、笔数和最近到期时间；同一天同一份汇总只发一次，内容变化会重新提醒。
- 各平台积分到期来源：
  - **Trae**：`user_current_entitlement_list` 的 `user_entitlement_pack_list`，每个积分包取 `quota.credits_limit - usage.credits_amount` 作为剩余、`expire_time` / `end_time` 作为到期时间。
  - **WorkBuddy**：先取 `get-user-resource-summary` 的包列表，再按包代码查 `get-user-resource-free-packages` / `paid-packages`，按 `CapacityRemainPrecise`（或 `CycleCapacityRemainPrecise`）和 `DeductionEndTime` / `ExpiredTime` / `CycleEndTime` 计算；月套餐的 `CycleEndTime` 为到期时间。
  - **MiniMax Code**：`/minimax-cloud/api/v1/credit/details` 的 `remaining_amount` 与 `expire_at_ms`（签到积分 30 天过期）。
  - **Qoder**：`/sash/api/v2/me/usage` 只返回总额度和剩余，没有逐包到期时间（`expiresAt` 为 9999 哨兵），因此汇总里显示「无到期信息」并给出余额，不误报。
- 也可以直接查询 `GET /api/credit-expiry?days=7`，返回 `summary`（每个平台的 `expiringCredits` / `expiringPackages` / `expiredCredits` / `expiredPackages` / `totalRemaining` / `noExpiryCredits` / `nextExpiresAt` / `hasExpiry` / `accounts` / `errors`）、`totals` 和 `expiring` 明细。

## API 概览

| 路径 | 鉴权 | 说明 |
| --- | --- | --- |
| `/` | — | 控制台页面 |
| `POST /cron` | `X-Cron-Secret` / `?key=` | 触发一轮签到（四平台依次）；自动签到关闭时返回 `{"skipped":true,"reason":"自动签到已关闭"}` |
| `GET` `POST /api/settings` | admin | 自动签到开关与时间读写（保存后热生效） |
| `GET` `POST /api/notify` | admin | 通知配置读写 |
| `GET /api/token-alerts` | admin | 当前已失效 / 即将过期的令牌列表 |
| `GET /api/credit-expiry` | admin | 按平台汇总 N 天内即将过期 / 已过期的积分 |
| `POST /api/notify/test` | admin | 按当前配置发测试通知 |
| `POST /api/run-all` | admin | 四个平台一起签到（`?force=1` 强制） |
| `/trae` `/wb` `/qoder` `/minimax` + `/api/*` | admin | 各平台账号管理（列表 / 登录 / 改名 / 删除 / 签到） |
| `GET /qq/openid-helper.mjs` | — | 下载 QQ OpenID 抓取脚本 |
| `GET /qoder/api/inspect?id=…` | admin | Qoder 诊断：看活动接口的原始返回 |

`/cron` 返回示例：

```json
{
  "at": "2026-12-09T19:50:49.951 +08:00",
  "trae":    { "accounts": 1, "checked": 1, "already": 0, "failed": 0, "results": [] },
  "wb":      { "accounts": 1, "checked": 0, "already": 1, "failed": 0, "results": [] },
  "qoder":   { "accounts": 1, "checked": 1, "already": 0, "failed": 0, "results": [] },
  "minimax": { "accounts": 1, "checked": 1, "already": 0, "failed": 0, "cooling": 0, "results": [] }
}
```

## 开发

```bash
node --test "test/*.test.js"   # 冒烟测试
node src/server.js             # 本地起服务
```

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 启动报 `缺少 MASTER_KEY` / `MASTER_KEY 必须是 32 字节` | 用 `openssl rand -base64 32` 重新生成，确认 44 字符且以 `=` 结尾 |
| 启动报 `TZ 不是有效的时区名` | 用 IANA 时区名，例如 `Asia/Shanghai` |
| 控制台提示「登录密码不正确」 | 检查 `ADMIN_TOKEN`，请求头是 `X-Admin-Token` |
| 列表是空的 | 还没加账号，或定时还没到点 |
| Trae 扫码后停在「无法访问此网站」 | 正常，官网只回送 `127.0.0.1`，复制地址栏整段链接回来粘 |
| 粘贴后报「没找到 authCodeInfo」 | 复制时漏了 `?` 后面的部分，重新全选地址栏 |
| Trae / MiniMax 显示「限流 N 分钟」 | 服务端限流，等冷却结束自动重试；多加一条 cron 更容易补上 |
| MiniMax 显示「令牌失效」 | refresh token 失效（可能在本机客户端被轮换过），删掉账号重新添加 |
| MiniMax 一直停在授权页没反应 | 确认授权页里填的授权码和页面显示的一致；设备码约 5 分钟过期，过期重开一个 |
| Qoder 显示「领取成功 +100」，但客户端里那条每日 credits 还是「可领取」 | 定时早于 10:00（UTC+8），领到的是上一轮；把自动签到时间改到 10:00 之后 |
| 删掉账号重新添加却直接是「已绑定」 | 点「解除绑定」/ 删除后重来 |
| 令牌失效 | 改过密码或在别处登出，删掉账号重新添加 |

排障时可以看容器日志（`docker logs -f daily-checkin`）；Qoder 的细节用 `GET /qoder/api/inspect?id=<账号id>` 看。

## 参考项目

- [ggzhzc/workbuddy-trae-checkin](https://github.com/ggzhzc/workbuddy-trae-checkin) —— Cloudflare Worker 版签到，本项目的 Trae / WorkBuddy / Qoder 适配逻辑移植自它（上游未声明许可证）
- [Origin-XiChen/AutoCredit](https://github.com/Origin-XiChen/AutoCredit)（GPL-3.0）—— MiniMax Code 签到思路参考

## 安全与免责声明

**安全**：令牌在数据文件里是 AES-256-GCM 密文（每条记录独立 salt + IV，密钥由 `MASTER_KEY` 经 HKDF 派生）；接口不返回任何令牌；登录密码和账号令牌分离，泄露密码不等于丢号。边界是：令牌在进程内存里必然有一刻是明文。公网暴露时请套一层 HTTPS 反代（Caddy / Nginx），并考虑加 IP 白名单。

**限制**：四个平台的接口都是逆向得到的，客户端升级可能需要跟进适配；只做签到，没做成长任务/兑换那套；扫码依赖官方登录页。

**风险**：本项目为非官方工具，与 Trae、WorkBuddy、Qoder、MiniMax Code 官方无关。使用风险自负，建议只给自己的账号用；多账号大规模刷积分更容易触发风控。

## License

[MIT](LICENSE) © 2026 [KaraBilly](https://github.com/KaraBilly)
