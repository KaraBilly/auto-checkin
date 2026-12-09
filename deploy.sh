#!/usr/bin/env bash
# 一条命令把签到服务发到远端主机：同步代码 → 准备 .env → 构建启动 → 健康检查。
# 用法：DEPLOY_HOST=my-server ./deploy.sh        （或 npm run deploy）
# 可覆盖：DEPLOY_DIR=apps/checkin PORT=9000 DEPLOY_HOST=my-server ./deploy.sh

set -euo pipefail

HOST="${DEPLOY_HOST:-}"
DIR="${DEPLOY_DIR:-daily-checkin}"
PORT="${PORT:-8787}"
ROOT="$(cd "$(dirname "$0")" && pwd)"
CONTAINER=daily-checkin

log() { printf '\033[36m==>\033[0m %s\n' "$*"; }
fail() {
  printf '\033[31m✗\033[0m %s\n' "$*" >&2
  exit 1
}

[ -n "$HOST" ] || fail "必须设置 DEPLOY_HOST（SSH 别名或 user@host），例如 DEPLOY_HOST=my-server ./deploy.sh"

for bin in ssh rsync; do
  command -v "$bin" >/dev/null || fail "本机缺少 $bin"
done

log "连接 $HOST"
ssh -o BatchMode=yes -o ConnectTimeout=10 "$HOST" true || fail "连不上 $HOST（检查 ~/.ssh/config 里的 Host $HOST）"

log "同步代码到 ~/$DIR"
ssh "$HOST" "mkdir -p ~/$DIR/data"
# data/ 与 .env 排除在外：远端数据与密钥不被本地覆盖，也不会被 --delete 删掉
rsync -az --delete \
  --exclude '.git/' \
  --exclude 'data/' \
  --exclude '.env' \
  --exclude 'node_modules/' \
  --exclude '.taste-skill/' \
  --exclude '*.log' \
  --exclude '.DS_Store' \
  "$ROOT/" "$HOST:~/$DIR/"

if ssh "$HOST" "test -f ~/$DIR/.env"; then
  log "远端已有 .env，保持不变"
elif [ -f "$ROOT/.env" ]; then
  log "上传本机 .env"
  rsync -az "$ROOT/.env" "$HOST:~/$DIR/.env"
  ssh "$HOST" "chmod 600 ~/$DIR/.env"
else
  log "远端生成新的 .env"
  ssh "$HOST" "cd ~/$DIR && umask 077 && sh -s" <<'REMOTE'
{
  echo "MASTER_KEY=$(openssl rand -base64 32)"
  echo "ADMIN_TOKEN=$(openssl rand -hex 24)"
  echo "CRON_SECRET=$(openssl rand -hex 24)"
  echo "TZ=Asia/Shanghai"
  echo "CRON_SCHEDULE=10 8 * * *"
} > .env
REMOTE
fi

if ! ssh "$HOST" "docker ps --format '{{.Names}}' | grep -qx $CONTAINER"; then
  if ssh "$HOST" "ss -ltn | grep -qw $PORT"; then
    fail "端口 $PORT 被别的进程占着：换端口用 PORT=xxxx ./deploy.sh"
  fi
fi

log "构建并启动"
ssh "$HOST" "cd ~/$DIR && docker compose up -d --build"

log "健康检查"
ok=0
for _ in $(seq 1 30); do
  if ssh "$HOST" "curl -sf -o /dev/null http://127.0.0.1:$PORT/"; then
    ok=1
    break
  fi
  sleep 2
done

if [ "$ok" != 1 ]; then
  printf '\033[31m✗\033[0m 服务没起来，最近日志：\n' >&2
  ssh "$HOST" "docker logs --tail 20 $CONTAINER" >&2 || true
  exit 1
fi

IP="$(ssh -G "$HOST" 2>/dev/null | awk '$1=="hostname"{print $2}')"
printf '\n\033[32m✓\033[0m 部署完成\n'
printf '  控制台      http://%s:%s/\n' "${IP:-$HOST}" "$PORT"
printf '  登录密码    ssh %s "grep ^ADMIN_TOKEN ~/%s/.env"\n' "$HOST" "$DIR"
printf '  看日志      ssh %s "docker logs -f %s"\n' "$HOST" "$CONTAINER"
printf '  定时签到    按远端 ~/%s/.env 的 CRON_SCHEDULE / TZ（改动后重新 ./deploy.sh 生效）\n' "$DIR"
