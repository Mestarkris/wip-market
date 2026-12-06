#!/usr/bin/env bash
# Run WIP Market publicly from this machine, for free:
#   engine (:8000) + keeper/Blinks (:8787) + two Cloudflare quick tunnels (HTTPS, no account),
# then publish the new engine URL to engine-url.txt on the repo's `engine` branch. Both websites (Vercel and
# GitHub Pages) read that file when they load, so a new tunnel address needs no rebuild.
#
# Usage:  scripts/serve-public.sh          (start or restart everything)
#         scripts/serve-public.sh watch    (start, then keep engine and tunnel alive; republish if the URL changes)
#         scripts/serve-public.sh publish  (republish the current engine tunnel URL only)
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

# engine-url.txt lives on its own branch, written through the GitHub API, so it never touches main or local work
publish_engine_url() {
  local url=$1 branch=engine path=engine-url.txt sha
  if ! gh api "repos/$REPO/branches/$branch" >/dev/null 2>&1; then
    gh api -X POST "repos/$REPO/git/refs" -f ref="refs/heads/$branch" \
      -f sha="$(gh api "repos/$REPO/git/ref/heads/main" -q .object.sha)" >/dev/null
  fi
  sha=$(gh api "repos/$REPO/contents/$path?ref=$branch" -q .sha 2>/dev/null || true)
  gh api -X PUT "repos/$REPO/contents/$path" -f message="Engine address: $url" -f branch="$branch" \
    -f content="$(printf '%s\n' "$url" | base64 -w0)" ${sha:+-f sha="$sha"} >/dev/null
  echo "published $url to $branch:$path"
}

REPO=${GITHUB_REPO:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}
if [ "${1:-}" = "publish" ]; then publish_engine_url "$(tunnel_url tunnel-engine)"; exit 0; fi

stop_all
[ "${1:-}" = "stop" ] && { echo "stopped"; exit 0; }
[ -f .env ] || { echo "create .env first: cp .env.example .env (and set ADMIN_TOKEN/KEEPER_TOKEN)" >&2; exit 1; }
if grep -qE '^ADMIN_TOKEN=(change-me-admin|dev-admin)?$' .env; then
  echo "set a real ADMIN_TOKEN in .env before exposing the engine publicly" >&2; exit 1
fi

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

publish_engine_url "$ENGINE_URL"
gh variable set ENGINE_URL --body "$ENGINE_URL" -R "$REPO"   # fallback baked into the next Pages build

cat <<EOF

WIP Market is public (keep this machine on):
  web     https://wip-market.vercel.app and $WEB_URL (they pick up the new engine URL on their next load)
  engine  $ENGINE_URL
  blinks  $BLINKS_URL/api/actions/market/<id>
  logs    $RUN/*.log      stop: scripts/serve-public.sh stop
EOF

# watch: check every minute; restart the engine or the engine tunnel if either stops answering
if [ "${1:-}" = "watch" ]; then
  echo "watching (Ctrl+C to stop watching; services keep running)"
  while sleep 60; do
    if ! curl -sf -m 10 http://127.0.0.1:8000/health >/dev/null; then
      echo "$(date -u +%H:%M) engine down, restarting"
      kill -- "-$(cat "$RUN/engine.pid")" 2>/dev/null || true
      start engine bash -c 'cd services/engine && WORKER=1 exec uv run uvicorn app.main:app --port 8000'
      sleep 20
    fi
    url=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$RUN/tunnel-engine.log" | head -1 || true)
    if [ -z "$url" ] || ! curl -sf -m 15 "$url/health" >/dev/null; then
      echo "$(date -u +%H:%M) engine tunnel down, restarting"
      kill -- "-$(cat "$RUN/tunnel-engine.pid")" 2>/dev/null || true
      start tunnel-engine "$CF" tunnel --no-autoupdate --url http://localhost:8000
      publish_engine_url "$(tunnel_url tunnel-engine)"
    fi
  done
fi
