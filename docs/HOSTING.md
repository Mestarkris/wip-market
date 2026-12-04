# Free hosting (zero cost)

Everything below is free and needs no credit card. The web app is static and goes on a free static host. The
engine and keeper run on your own machine during the demo and judging, exposed over HTTPS with Cloudflare quick
tunnels, which need no account.

## 1. Engine and keeper on your machine
```bash
cp .env.example .env          # then edit ADMIN_TOKEN and KEEPER_TOKEN
```
```bash
npm run engine
```
```bash
npm run keeper
```

## 2. Public HTTPS URLs (Cloudflare quick tunnel, free, no account)
Install `cloudflared` (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/),
then run one tunnel per service and note the `https://….trycloudflare.com` URLs it prints:
```bash
cloudflared tunnel --url http://localhost:8000
```
```bash
cloudflared tunnel --url http://localhost:8787
```
Put the Blinks URL in `.env` and restart the keeper, so Blink links point at the public address:
```
ACTIONS_PUBLIC_URL=https://<blinks-tunnel>.trycloudflare.com
WEB_URL=https://<your-web-app>.vercel.app
```
Quick-tunnel URLs change every time `cloudflared` restarts, so keep it running during judging. Blinks can be
tested at https://dial.to/?action=solana-action:https://<blinks-tunnel>.trycloudflare.com/api/actions/market/<id>.

## 3. Web app on Vercel Hobby (free)
In the Vercel dashboard: import the repository, set **Root Directory** to `apps/web`, framework **Vite**, and add:
```
VITE_ENGINE_URL=https://<engine-tunnel>.trycloudflare.com
VITE_SOLANA_RPC_URL=https://api.devnet.solana.com
```
Redeploy whenever the engine tunnel URL changes. Cloudflare Pages works the same way (build `npm run build`,
output `dist`). Because the app uses client-side routes, add an SPA fallback: on Vercel, `apps/web/vercel.json`
already rewrites every path to `index.html`.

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
