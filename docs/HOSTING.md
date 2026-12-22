# Free hosting (zero cost)

Everything below is free and needs no credit card. The web app is static and goes on a free static host. The
engine and keeper run on your own machine during the demo and judging, exposed over HTTPS with Cloudflare quick
tunnels, which need no account.

## Live deployment
- Web app: https://mestarkris.github.io/wip-market (GitHub Pages, built by `.github/workflows/pages.yml`)
- Engine and Blinks: this machine, through Cloudflare quick tunnels. Their URLs change on every restart; the
  current ones are printed by the script below and stored in the repo variable `ENGINE_URL`.

## One command
```bash
cp .env.example .env      # once; set random ADMIN_TOKEN and KEEPER_TOKEN (the script refuses defaults)
```
```bash
scripts/serve-public.sh install
```
It installs a systemd user service that starts at boot and keeps the engine (with the background news worker), the
keeper and Blinks server, and two quick tunnels running. `scripts/serve-public.sh status` shows what is up; `stop`
stops it. Logs go to `.run/`.
Requirements: `cloudflared` (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
and `gh` signed in to the repository owner.

Test a Blink at https://dial.to/?action=solana-action:<blinks-url>/api/actions/market/<id>.

## Hosting the web app elsewhere
Vercel Hobby or Cloudflare Pages also work: root `apps/web`, framework Vite, env `VITE_ENGINE_URL`.
`apps/web/vercel.json` already rewrites deep links to `index.html`.

## 4. Free services used
- Devnet SOL: https://faucet.solana.com (sign in with GitHub for higher limits). The keeper spends ~0.028 SOL
  per market.
- Test USDC: the pm-AMM faucet, 1000 mUSDC per wallet per hour (also the faucet button in the app header).
- RPC: the public devnet endpoint; a free Helius devnet key is more reliable if you hit rate limits.
- AI: rules mode needs nothing. For better drafts, a free Gemini API key (https://aistudio.google.com/apikey)
  in `LLM_API_KEY`. Free tiers have daily limits; when a call fails, drafting falls back to rules.
- Prices: CoinGecko public API. News search: Google News RSS. Neither needs a key.

## Always-on alternative (still free)
Render's free web service can run the engine (`uv run uvicorn app.main:app --host 0.0.0.0 --port $PORT` from
`services/engine`, with `WORKER=1`). It sleeps after ~15 minutes without traffic and its disk is wiped on
restart, so use a free Neon Postgres `DATABASE_URL` there. The keeper needs a long-running process; keep it on
your machine.

## Vercel (main address)

The app is served at https://wip-market.vercel.app (Vercel project `wip-market`, free plan), with GitHub Pages
as a mirror. To deploy both after a web change: `scripts/deploy-web.sh` (or `scripts/deploy-web.sh vercel`).

## Engine address

The engine runs on this machine behind a free Cloudflare quick tunnel, whose address changes when it restarts.
The service checks everything every 20 seconds and restarts what stops answering, including an engine that has read no
news for 30 minutes. It writes a new address to `engine-url.txt` on the repo's `engine` branch only once that address
answers from outside; both websites read that file, so nothing needs rebuilding.

## Saved copy of the news

Every 30 minutes `scripts/publish_snapshot.py` saves the stories to the `snapshot` branch (one commit, replaced each
time). When the engine cannot be reached, the websites show that copy with a note saying when it was saved, and return to
live data by themselves.
