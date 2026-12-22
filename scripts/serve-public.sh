#!/usr/bin/env bash
# Run WIP Market publicly from this machine, for free, and keep it running:
#   engine (:8000) + keeper/Blinks (:8787) + two Cloudflare quick tunnels (HTTPS, no account).
#
# Quick tunnels get a random address, and sometimes one that never goes live. So an address is published to
# engine-url.txt (on the repo's `engine` branch, read by both websites when they load) only after it has answered
# from outside. A saved copy of the news is also pushed to the `snapshot` branch, which the websites show whenever
# the engine cannot be reached.
#
# Usage:  scripts/serve-public.sh install   run as a service: starts at boot, restarts after a crash
#         scripts/serve-public.sh status    what is up, and the current addresses
#         scripts/serve-public.sh stop      stop the service (`install` starts it again)
#         scripts/serve-public.sh run       the supervisor itself, in the foreground (what the service runs)
set -uo pipefail
cd "$(dirname "$0")/.."
RUN=.run
UNIT=wip-market.service
LOCAL=http://127.0.0.1:8000
TICK=20                 # seconds between checks
FAILS=3                 # failed checks in a row before something is restarted
NEWS_MAX_AGE=1800       # the engine is restarted if no news round has finished for this long
SNAPSHOT_EVERY=1800
LOG_MAX=$((10 * 1024 * 1024))
REPO=${GITHUB_REPO:-Mestarkris/wip-market}
CF=${CLOUDFLARED:-$(command -v cloudflared || echo "$HOME/.local/bin/cloudflared")}
mkdir -p "$RUN"

say() { echo "$(date -u '+%F %T') $*"; }

declare -A PID=() BAD=() URL=() BORN=() WAIT=()

start() {   # start <name> <command...>   in its own process group, so its children stop with it
  local name=$1; shift
  setsid "$@" >> "$RUN/$name.log" 2>&1 < /dev/null 9>&- &
  PID[$name]=$!; BORN[$name]=$SECONDS; BAD[$name]=0
}
halt() {
  local pid=${PID[$1]:-}
  [ -n "$pid" ] || return 0
  kill -- "-$pid" 2>/dev/null
  for _ in 1 2 3 4 5 6 7 8; do kill -0 -- "-$pid" 2>/dev/null || break; sleep 1; done
  kill -9 -- "-$pid" 2>/dev/null
  PID[$1]=
}
alive() { [ -n "${PID[$1]:-}" ] && kill -0 "${PID[$1]}" 2>/dev/null; }
age() { echo $((SECONDS - ${BORN[$1]:-0})); }

# ---------- engine ----------
engine_ok() {
  local news
  news=$(curl -sf -m 15 "$LOCAL/health" | grep -o '"news_age_secs":[0-9]*' | cut -d: -f2)
  [ -n "$news" ] && [ "$news" -lt "$NEWS_MAX_AGE" ]
}
check_engine() {
  if alive engine; then
    if engine_ok; then BAD[engine]=0; return; fi
    [ "$(age engine)" -lt 90 ] && return              # still starting
    BAD[engine]=$((BAD[engine] + 1))
    [ "${BAD[engine]}" -lt "$FAILS" ] && return
    say "engine is not answering (or reads no news): restarting"
  else
    say "engine is not running: starting"
  fi
  halt engine
  start engine bash -c 'cd services/engine && WORKER=1 exec uv run uvicorn app.main:app --port 8000 --no-access-log'
}

# ---------- tunnels ----------
# asks Cloudflare's DNS directly: this machine's resolver remembers "no such name" for a while
outside() { curl -s -o /dev/null -m 15 --doh-url https://cloudflare-dns.com/dns-query -w '%{http_code}' "$1" 2>/dev/null; }
tunnel_ok() { case $(outside "$1$2") in 000|5??) return 1 ;; *) return 0 ;; esac; }
online() { curl -s -o /dev/null -m 10 https://www.cloudflare.com/cdn-cgi/trace; }

check_tunnel() {   # check_tunnel <name> <port> <path>
  local name=$1 port=$2 path=$3 found
  if alive "$name"; then
    found=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$RUN/$name.log" | grep -v '//api\.' | tail -1)
    if [ -n "$found" ] && tunnel_ok "$found" "$path"; then
      [ "${URL[$name]:-}" = "$found" ] || say "$name is live at $found"
      URL[$name]=$found; BAD[$name]=0; WAIT[$name]=30; return
    fi
    [ -z "${URL[$name]:-}" ] && [ "$(age "$name")" -lt 240 ] && return   # a new address can take minutes to go live
    BAD[$name]=$((BAD[$name] + 1))
    [ "${BAD[$name]}" -lt "$FAILS" ] && return
    online || return                                  # this machine is offline: a new tunnel would not help
    say "$name does not answer from outside: replacing it"
    halt "$name"; URL[$name]=
    # Cloudflare limits how fast new tunnels are handed out, so back off while they keep failing (30 s to 10 min)
    BORN[$name]=$SECONDS; WAIT[$name]=$(( ${WAIT[$name]:-30} * 2 > 600 ? 600 : ${WAIT[$name]:-30} * 2 ))
    return
  fi
  [ -n "${BORN[$name]:-}" ] && [ "$(age "$name")" -lt "${WAIT[$name]:-30}" ] && return
  : > "$RUN/$name.log"; URL[$name]=
  start "$name" "$CF" tunnel --no-autoupdate --url "http://127.0.0.1:$port"
}

# engine-url.txt lives on its own branch, written through the GitHub API, so it never touches main or local work
PUBLISHED=
publish_engine_url() {
  local url=${URL[tunnel-engine]:-} branch=engine path=engine-url.txt sha
  [ -n "$url" ] && [ "$url" != "$PUBLISHED" ] || return 0
  if ! gh api "repos/$REPO/branches/$branch" >/dev/null 2>&1; then
    gh api -X POST "repos/$REPO/git/refs" -f ref="refs/heads/$branch" \
      -f sha="$(gh api "repos/$REPO/git/ref/heads/main" -q .object.sha)" >/dev/null 2>&1
  fi
  sha=$(gh api "repos/$REPO/contents/$path?ref=$branch" -q .sha 2>/dev/null || true)
  if gh api -X PUT "repos/$REPO/contents/$path" -f message="Engine address: $url" -f branch="$branch" \
      -f content="$(printf '%s\n' "$url" | base64 -w0)" ${sha:+-f sha="$sha"} >/dev/null 2>&1; then
    PUBLISHED=$url; say "published $url"
    gh variable set ENGINE_URL --body "$url" -R "$REPO" >/dev/null 2>&1   # fallback baked into the next Pages build
  else
    say "could not publish the engine address; trying again in $TICK s"
  fi
}

# ---------- keeper ----------
KEEPER_BLINKS=
check_keeper() {
  local blinks=${URL[tunnel-blinks]:-}
  if alive keeper; then
    { [ -z "$blinks" ] || [ "$blinks" = "$KEEPER_BLINKS" ]; } && return   # it only needs a restart to learn a new address
    halt keeper
  elif [ -n "${BORN[keeper]:-}" ] && [ "$(age keeper)" -lt 30 ]; then
    return
  fi
  engine_ok || return
  if [ ! -x node_modules/.bin/tsx ]; then
    say "keeper packages are missing: installing"
    npm ci -w @wip/keeper --include-workspace-root=false --prefer-offline --no-audit --no-fund >> "$RUN/keeper.log" 2>&1
  fi
  say "starting keeper"
  KEEPER_BLINKS=$blinks
  start keeper env ACTIONS_PUBLIC_URL="${blinks:-http://127.0.0.1:8787}" WEB_URL="${WEB_URL:-https://wip-market.vercel.app}" \
    bash -c 'cd packages/keeper && exec ../../node_modules/.bin/tsx --env-file-if-exists=../../.env src/index.ts'
}

# ---------- saved copy, logs ----------
SNAP_AT=-$SNAPSHOT_EVERY
snapshot() {
  [ $((SECONDS - SNAP_AT)) -ge "$SNAPSHOT_EVERY" ] && engine_ok || return 0
  if python3 scripts/publish_snapshot.py "$LOCAL" "$REPO"; then SNAP_AT=$SECONDS
  else SNAP_AT=$((SECONDS - SNAPSHOT_EVERY + 300)); say "saved copy failed; trying again in 5 min"; fi
}
trim_logs() {
  local f
  for f in "$RUN"/*.log; do
    case $f in */tunnel-*) continue ;; esac           # small, and the address is read from them
    [ "$(stat -c %s "$f" 2>/dev/null || echo 0)" -gt "$LOG_MAX" ] || continue
    tail -c 1000000 "$f" > "$f.1" && : > "$f"
  done
}

run() {
  exec 9> "$RUN/lock"
  flock -n 9 || { echo "already running" >&2; exit 1; }
  [ -f .env ] || { echo "create .env first: cp .env.example .env (and set ADMIN_TOKEN/KEEPER_TOKEN)" >&2; exit 1; }
  if grep -qE '^ADMIN_TOKEN=(change-me-admin|dev-admin)?$' .env; then
    echo "set a real ADMIN_TOKEN in .env before exposing the engine publicly" >&2; exit 1
  fi
  trap 'say stopping; for n in keeper tunnel-engine tunnel-blinks engine; do halt $n; done; exit 0' TERM INT
  say "supervisor started"
  while :; do
    check_engine
    check_tunnel tunnel-engine 8000 /health
    check_tunnel tunnel-blinks 8787 /actions.json
    publish_engine_url
    check_keeper
    snapshot
    trim_logs
    { for n in engine keeper tunnel-engine tunnel-blinks; do
        alive $n && echo "$n up ${URL[$n]:-}" || echo "$n DOWN"; done; } > "$RUN/status"
    sleep "$TICK" & wait $!
  done
}

install() {
  mkdir -p ~/.config/systemd/user
  cat > ~/.config/systemd/user/$UNIT <<UNITFILE
[Unit]
Description=WIP Market: engine, keeper and tunnels
StartLimitIntervalSec=0
[Service]
WorkingDirectory=$PWD
Environment=PATH=$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=$PWD/scripts/serve-public.sh run
Restart=always
RestartSec=10
TimeoutStopSec=60
OOMPolicy=continue
StandardOutput=append:$PWD/$RUN/supervisor.log
StandardError=append:$PWD/$RUN/supervisor.log
[Install]
WantedBy=default.target
UNITFILE
  systemctl --user daemon-reload
  systemctl --user enable $UNIT
  systemctl --user restart $UNIT
  [ "$(loginctl show-user "$USER" -p Linger --value)" = yes ] || echo "run once so it starts at boot: sudo loginctl enable-linger $USER"
}

case "${1:-status}" in
  run) run ;;
  install) install ;;
  stop) systemctl --user stop $UNIT ;;
  status) systemctl --user is-active $UNIT; cat "$RUN/status" 2>/dev/null; tail -5 "$RUN/supervisor.log" 2>/dev/null ;;
  *) sed -n '2,15p' "$0"; exit 1 ;;
esac
