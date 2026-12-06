#!/usr/bin/env bash
# Deploy the website to both hosts:
#   Vercel        https://wip-market.vercel.app   (main address; built here and uploaded)
#   GitHub Pages  https://<owner>.github.io/wip-market  (built by .github/workflows/pages.yml on every push to main)
# The engine address is read at load time from the repo's `engine` branch (see scripts/serve-public.sh), so a
# tunnel restart never needs this script. Run it after web changes are committed.
#
# Usage: scripts/deploy-web.sh            (push main, then deploy Vercel)
#        scripts/deploy-web.sh vercel     (Vercel only)
set -euo pipefail
cd "$(dirname "$0")/.."
REPO=${GITHUB_REPO:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}
FALLBACK=$(curl -sf "https://raw.githubusercontent.com/$REPO/engine/engine-url.txt" || true)

if [ "${1:-}" != "vercel" ]; then
  git push -q origin "HEAD:main"
  echo "pushed to main: GitHub Pages rebuilds in about two minutes"
fi

OUT=$(mktemp -d)/wip-market
(cd apps/web && VITE_BASE=/ VITE_ENGINE_URL="$FALLBACK" npx vite build --outDir "$OUT" --emptyOutDir)
cp apps/web/vercel.json "$OUT/"
(cd "$OUT" && npx --yes vercel@68 deploy --prod --yes --project wip-market)
echo "Vercel: https://wip-market.vercel.app"
