# Trae + WorkBuddy + Qoder + MiniMax Code 每日签到 · Docker 自托管版

把四个平台的每日签到搬到自己机器上跑：**不用开电脑、不用装客户端、不用守时间**。各平台登录一次把账号托管进去，之后服务自己续期令牌、按时签到。

本项目参考 [ggzhzc/workbuddy-trae-checkin](https://github.com/ggzhzc/workbuddy-trae-checkin)（Cloudflare Worker 版）移植为 Node.js + Docker 部署，并参考 [Origin-XiChen/AutoCredit](https://github.com/Origin-XiChen/AutoCredit) 增加了 MiniMax Code 签到。

| | Trae | WorkBuddy | Qoder | MiniMax Code |
| --- | --- | --- | --- | --- |
| 加账号 | 抖音扫码 | 微信扫码 | 官网设备授权（国内版 / 国际版） | 官方 OAuth 设备码（国内版 / 国际版） |
| 签到内容 | 每日积分领取 | 每日签到 | 每日活动领取（credits） | 每日签到积分 |
| 列表额外信息 | 余额、本次到账 | 连签天数、本期累计 | 本次到账、累计领取 | 连签天数、本次到账、累计领取 |

- **零依赖**：只用 Node 22+ 内置能力（`fetch` / `crypto.subtle` / `node:http`），不需要 `npm install`
- **数据自持**：KV 换成 `DATA_DIR/kv.json`，令牌 AES-256-GCM 加密存储
- **自带定时**：内置 cron 调度，也可以让外部调度器打 `/cron`

---

## 一、部署

### 一条命令发到远端主机（推荐）

仓库自带 [deploy.sh](deploy.sh)：同步代码 → 准备 `.env` → 构建启动 → 健康检查，全部通过 SSH 完成。

```bash
./deploy.sh          # 或 npm run deploy
```

默认发到 SSH 别名 `kdr` 的 `~/daily-checkin`，监听 8787。可覆盖：

```bash
DEPLOY_HOST=my-server DEPLOY_DIR=apps/checkin PORT=9000 ./deploy.sh
```

首次部署会在远端生成 `.env`（`MASTER_KEY` / `ADMIN_TOKEN` / `CRON_SECRET`，权限 600），之后每次部署都**保留远端已有的 `.env` 和 `data/`**，只更新代码。本机有 `.env` 且远端还没有时，会把本机那份传上去。

拿登录密码：

```bash
ssh kdr "grep ^ADMIN_TOKEN ~/daily-checkin/.env"
```

常用运维：

```bash
ssh kdr "docker logs -f daily-checkin"                    # 看日志
ssh kdr "cd ~/daily-checkin && docker compose restart"    # 重启
ssh kdr "cp ~/daily-checkin/data/kv.json ~/kv-backup.json" # 备份（密文）
```

### Docker Compose（本机部署）

```bash
cp .env.example .env
# 生成两个必填密钥，填进 .env
openssl rand -base64 32   # → MASTER_KEY（44 字符，以 = 结尾）
openssl rand -hex 24      # → ADMIN_TOKEN（控制台登录密码）
docker compose up -d
```

打开 `http://<你的机器 IP>:8787`，输入 `ADMIN_TOKEN` 登录。

### 直接 docker run

```bash
docker run -d --name daily-checkin --restart unless-stopped \
  -p 8787:8787 \
  -v "$PWD/data:/data" \
  -e MASTER_KEY="$(openssl rand -base64 32)" \
  -e ADMIN_TOKEN="$(openssl rand -hex 24)" \
  -e TZ=Asia/Shanghai \
  daily-checkin:latest
```

### 不用 Docker

```bash
node --version   # 需要 >= 22
MASTER_KEY="$(openssl rand -base64 32)" ADMIN_TOKEN="$(openssl rand -hex 24)" node src/server.js
```

> `MASTER_KEY` 丢了 = 数据文件里的令牌全解不开，只能重新扫码登录，**存进密码管理器**。
> `data/kv.json` 已经是密文，但仍然不要提交到仓库（已在 `.gitignore` 里）。

### 环境变量

| 变量 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- |
| `MASTER_KEY` | ✅ | — | 32 字节 base64，派生所有加密密钥 |
| `ADMIN_TOKEN` | ✅ | — | 控制台登录密码 |
| `CRON_SECRET` | | 回退 `ADMIN_TOKEN` | 外部调度器调 `/cron` 的口令 |
| `CRON_SCHEDULE` | | `10 8 * * *` | 5 段 cron，**按 `TZ` 解释**，多条用逗号分隔 |
| `TZ` | | `Asia/Shanghai` | 定时与「今天」的判定时区 |
| `RUN_ON_START` | | `0` | 置 `1` 则启动时立刻跑一轮 |
| `PORT` / `HOST` | | `8787` / `0.0.0.0` | 监听地址 |
| `DATA_DIR` | | `./data`（容器内 `/data`） | 数据目录 |
| `TG_BOT_TOKEN` / `TG_CHAT_ID` | | — | Telegram 通知（也可在控制台填） |
| `QQ_APP_ID` / `QQ_APP_SECRET` / `QQ_OPENID` / `QQ_SANDBOX` | | — | QQ 官方机器人通知 |
| `FEISHU_WEBHOOK` / `FEISHU_SECRET` | | — | 飞书机器人通知 |
| `MINIMAX_DESKTOP_VERSION` | | `0.8.7` | 可选，MiniMax Code 客户端版本号 |

---

## 二、添加账号

登录控制台后按标签页添加。

### Trae：抖音扫码

点「添加账号」→ 抖音扫码确认 → 浏览器会跳到一个**打不开的** `127.0.0.1` 页面（正常）→ 复制地址栏整段链接，回控制台粘到右侧输入框（粘贴即生效）。

> 粘的是扫码之后那个 `127.0.0.1:17388/...` 的地址，不是前面授权页的地址。

### WorkBuddy：微信扫码

点「添加账号」→ 新窗口打开官方登录页 → 微信扫码确认 → 账号自动出现，窗口自动关闭。二维码约 5–6 分钟有效。

### Qoder：设备授权（国内版 / 国际版）

点「添加账号（国内版）」或「添加账号（国际版）」→ 在新窗口登录并确认授权 → 服务轮询到结果后自动入库。

两边是**独立的账号体系**，需要分别添加：

| | 授权页 | 接口 |
| --- | --- | --- |
| 国内版 | `qoder.com.cn` | `openapi.qoder.com.cn` |
| 国际版 | `qoder.com` | `openapi.qoder.sh` |

> 国际版活动接口会按出口 IP 判地区，国内网络直连可能拿不到活动或需要代理；账号列表里会显示「国际版」小标。

### MiniMax Code：设备码登录

点「添加账号（国内版）」或「添加账号（国际版）」→ 页面会显示一串授权码，并在新窗口打开官方授权页 → 登录并确认 → 本页自动保存账号，窗口自动关闭。设备码约 5 分钟有效。

走的是官方 OAuth 设备码流程（`/oauth2/device/code` + PKCE），拿到的是**一条独立的 refresh token 链**，不会顶掉你本机 MiniMax Code 客户端的登录态。access token 约 1 小时过期，服务会在到期前自动用 refresh token 换新，并把轮换后的新 refresh token 立刻落盘。

---

## 三、控制台

顶栏「今日已签」是四个平台合计；「全部签到」四个平台一起跑；标签页分别管理，标签上的数字是当日已签数。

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

---

## 四、定时任务

### 方式一：内置调度（推荐）

`CRON_SCHEDULE` 用的是**本机时区**，不是 UTC。默认 `10 8 * * *` 即每天 08:10（`TZ=Asia/Shanghai`）。多条用逗号分隔，例如 `10 8 * * *,30 12 * * *`。

**在页面上改时间**：控制台右上角「设置签到时间」，选一个每天的时间保存即可。保存后立即生效（不用重启），存在数据文件里，重启也不丢；此后以页面设置为准，环境变量 `CRON_SCHEDULE` 不再起作用。环境变量里是多条 / 复杂 cron 时，页面上会提示，保存一次后同样以页面为准。

容器重启不会丢调度；改完环境变量重启即可。

### 方式二：外部定时器

```bash
curl -X POST http://127.0.0.1:8787/cron -H "X-Cron-Secret: 你的CRON_SECRET"
# 或者用 URL 参数（适合不方便自定义请求头的面板）
curl -X POST "http://127.0.0.1:8787/cron?key=你的CRON_SECRET"
```

返回：

```json
{
  "at": "2026-12-09T19:50:49.951 +08:00",
  "trae":    { "accounts": 1, "checked": 1, "already": 0, "failed": 0, "results": [] },
  "wb":      { "accounts": 1, "checked": 0, "already": 1, "failed": 0, "results": [] },
  "qoder":   { "accounts": 1, "checked": 1, "already": 0, "failed": 0, "results": [] },
  "minimax": { "accounts": 1, "checked": 1, "already": 0, "failed": 0, "cooling": 0, "results": [] }
}
```

几个注意点：

- **不会重复加分**：签到接口幂等，多调几次只是多跑几遍流程，已经领过的会显示「今日已签」。
- `/cron` 走 `force=false`：账号在冷却期内、或今天已签，会直接跳过。想强制重试用后台的「全部签到」按钮（`force=1`）。
- 口令错了返回 401；没配任何口令返回 500。
- 配了通知渠道时，发送失败会多一个 `notifyError` 字段。

---

## 五、签到结果通知

点顶栏「通知」打开配置，三个渠道（Telegram / QQ 机器人 / 飞书机器人）各自独立，填完点「发测试」就能立刻验证。也可以直接用环境变量配（控制台保存后会改存进数据文件）。

### Telegram

1. 找 [@BotFather](https://t.me/BotFather) 发 `/newbot`，拿到 `123456:ABC...` → 填 **Bot Token**
2. 先给你的 bot 发一条消息，再打开 `https://api.telegram.org/bot<token>/getUpdates`，找 `"chat":{"id":123456789}` → 填 **Chat ID**

### QQ 官方机器人

到 [q.qq.com](https://q.qq.com) 建一个机器人，拿 **AppID** 和 **AppSecret** 填进页面。

**OpenID 用一个本机脚本拿**，不需要域名、不需要备案：

```bash
curl -O http://你的地址:8787/qq/openid-helper.mjs && node openid-helper.mjs <AppID> <AppSecret>
```

脚本会连上 QQ 的 WebSocket 网关，等你 60 秒——这期间用手机 QQ 给机器人发一条私聊消息，它就会把 `user_openid` 打印出来，然后自己退出。

### 飞书机器人

在飞书群里「设置 → 群机器人 → 添加机器人 → 自定义机器人」拿到 Webhook 地址，填进页面即可。机器人开了「签名校验」就把加签密钥一起填上（签名算法为 `base64(HMAC-SHA256(timestamp+"\n"+secret))`，已按官方实现）。

### 通知长什么样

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

---

## 六、常见问题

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
| 删掉账号重新添加却直接是「已绑定」 | 点「解除绑定」/ 删除后重来 |
| 令牌失效 | 改过密码或在别处登出，删掉账号重新添加 |

排障时可以看容器日志（`docker logs -f daily-checkin`）；Qoder 的细节用 `GET /qoder/api/inspect?id=<账号id>` 看。

---

## 七、开发

```bash
node --test "test/*.test.js"   # 冒烟测试
node src/server.js             # 本地起服务
```

```
src/
  server.js            node:http ↔ Request/Response 桥接、cron 调度接线
  app.js               路由外壳：/cron、/api/*、各平台命名空间
  config.js            环境变量校验
  kv.js / kvscope.js   文件版 KV + 按平台前缀隔离
  scheduler.js         5 段 cron 解析与调度
  notify.js            Telegram / QQ / 飞书通知（provider 注册表）
  console.js           单文件控制台页面
  platforms/
    trae.js workbuddy.js qoder.js minimax.js
```

各平台模块保持了 Cloudflare Worker 的 `fetch(request, env, ctx)` / `scheduled(event, env, ctx)` 签名，所以从上游同步改动时只需要替换文件内容，不用改调用方式。

---

## 八、说明

**安全**：令牌在数据文件里是 AES-256-GCM 密文（每条记录独立 salt + IV，密钥由 `MASTER_KEY` 经 HKDF 派生）；接口不返回任何令牌；登录密码和账号令牌分离，泄露密码不等于丢号。边界是：令牌在进程内存里必然有一刻是明文。公网暴露时请套一层 HTTPS 反代（Caddy / Nginx），并考虑加 IP 白名单。

**限制**：四个平台的接口都是逆向得到的，客户端升级可能需要跟进适配；只做签到，没做成长期任务/兑换那套；扫码依赖官方登录页。

**风险**：本项目为非官方工具，Trae、WorkBuddy、Qoder、MiniMax Code 使用风险自负。建议只给自己的账号用，多账号大规模刷积分更容易触发风控。
