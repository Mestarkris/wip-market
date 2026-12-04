#!/usr/bin/env bash
# Run WIP Market publicly from this machine, for free:
#   engine (:8000) + keeper/Blinks (:8787) + two Cloudflare quick tunnels (HTTPS, no account),
# then point the GitHub Pages web build at the new engine URL and redeploy it.
# Quick-tunnel URLs change on every run, which is why this script redeploys the web app.
#
# Usage:  scripts/serve-public.sh          (start or restart everything)
#         scripts/serve-public.sh stop
set -euo pipefail
cd "$(dirname "$0")/.."
RUN=.run
mkdir -p "$RUN"
CF=${CLOUDFLARED:-$(command -v cloudflared || echo "$HOME/.local/bin/cloudflared")}

stop_all() {
  for f in "$RUN"/*.pid; do
    [ -e "$f" ] || continue
    pid=$(cat "$f")
    kill -- "-$pid" 2>/dev/null || kill "$pid" 2>/dev/null || true   # whole process group
    rm -f "$f"
  done
}

start() {   # start <name> <command...>   (own process group so stop can kill children too)
  local name=$1; shift
  setsid nohup "$@" > "$RUN/$name.log" 2>&1 < /dev/null &
  echo $! > "$RUN/$name.pid"
}

tunnel_url() {
  for _ in $(seq 1 45); do
    url=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$RUN/$1.log" | head -1 || true)
    [ -n "$url" ] && { echo "$url"; return; }
    sleep 2
  done
  echo "tunnel $1 did not start; see $RUN/$1.log" >&2; exit 1
}

stop_all
[ "${1:-}" = "stop" ] && { echo "stopped"; exit 0; }
[ -f .env ] || { echo "create .env first: cp .env.example .env (and set ADMIN_TOKEN/KEEPER_TOKEN)" >&2; exit 1; }
if grep -qE '^ADMIN_TOKEN=(change-me-admin|dev-admin)?$' .env; then
  echo "set a real ADMIN_TOKEN in .env before exposing the engine publicly" >&2; exit 1
fi

REPO=${GITHUB_REPO:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}
OWNER=$(echo "${REPO%%/*}" | tr '[:upper:]' '[:lower:]')
WEB_URL=${PAGES_URL:-https://$OWNER.github.io/${REPO##*/}}

start engine bash -c 'cd services/engine && WORKER=1 exec uv run uvicorn app.main:app --port 8000'
for _ in $(seq 1 60); do curl -sf http://127.0.0.1:8000/health >/dev/null && break; sleep 2; done
curl -sf http://127.0.0.1:8000/health >/dev/null || { echo "engine did not start; see $RUN/engine.log" >&2; exit 1; }

start tunnel-engine "$CF" tunnel --no-autoupdate --url http://localhost:8000
start tunnel-blinks "$CF" tunnel --no-autoupdate --url http://localhost:8787
ENGINE_URL=$(tunnel_url tunnel-engine)
BLINKS_URL=$(tunnel_url tunnel-blinks)

start keeper env ACTIONS_PUBLIC_URL="$BLINKS_URL" WEB_URL="$WEB_URL" npm run keeper

gh variable set ENGINE_URL --body "$ENGINE_URL" -R "$REPO"
gh workflow run pages.yml -R "$REPO"

cat <<EOF

WIP Market is public (keep this machine on):
  web     $WEB_URL   (redeploying with the new engine URL, ~1 min)
  engine  $ENGINE_URL
  blinks  $BLINKS_URL/api/actions/market/<id>
  logs    $RUN/*.log      stop: scripts/serve-public.sh stop
EOF
