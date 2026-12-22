#!/usr/bin/env bash
# Deploy the website to both hosts. GitHub builds both (.github/workflows/pages.yml), so this machine needs no
# web packages:
#   GitHub Pages  https://<owner>.github.io/wip-market  (published by the workflow itself)
#   Vercel        https://wip-market.vercel.app         (main address; the build is downloaded and uploaded from here)
# The engine address is read at load time from the repo's `engine` branch (see scripts/serve-public.sh), so a
# tunnel restart never needs this script. Run it after web changes are committed.
#
# Usage: scripts/deploy-web.sh            (push main, wait for the build, then deploy Vercel)
#        scripts/deploy-web.sh vercel     (deploy the newest finished build to Vercel)
set -euo pipefail
cd "$(dirname "$0")/.."
REPO=${GITHUB_REPO:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}
run_id() { gh run list -R "$REPO" -w pages.yml "$@" -L 1 --json databaseId -q '.[0].databaseId // empty'; }

if [ "${1:-}" != "vercel" ]; then
  git push -q origin "HEAD:main"
  SHA=$(git rev-parse HEAD)
  for _ in 1 2 3 4 5 6; do ID=$(run_id -c "$SHA"); [ -n "$ID" ] && break; sleep 5; done
  [ -n "$ID" ] || { echo "pushed; no build started (this commit changes nothing on the website)"; exit 0; }
  gh run watch "$ID" -R "$REPO" --exit-status --interval 10 >/dev/null
else
  ID=$(run_id -b main -s success)
fi

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
gh run download "$ID" -R "$REPO" -n vercel-site -D "$TMP/wip-market"
(cd "$TMP/wip-market" && npx --yes vercel@68 deploy --prod --yes --project wip-market)
echo "Vercel: https://wip-market.vercel.app"
