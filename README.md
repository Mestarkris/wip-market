# WIP Market

**The news breaks, the market opens.**

WIP Market turns breaking news into prediction markets on Solana within minutes. Stories are grouped into
**storylines** (rumour → confirmed → developing → resolved). Each one gets clearly resolvable markets,
**confirmation markets** that grade whoever first reported a rumour, and **follow-up markets** that unlock
when the first answer lands. Every market is priced and settled by **pm-AMM** (Paradigm's prediction-market
AMM, deployed by PREDICT/Spark).

Built for the Solana Foundation *Perps and Prediction Markets* hackathon (Prediction Markets: new market
designs, AMMs, resolution and oracles, tools for creating markets). Devnet only, test USDC.

## What works today
- **News → storylines:** RSS from 14 outlets across crypto, economy, tech, entertainment and sports. Articles
  are grouped into stories, harmful topics (death, violence, disasters, minors…) are blocked in code.
- **AI market drafting:** Claude Opus 5.5 reads each story and drafts 0–3 markets from fixed templates
  (confirmation, deadline, price threshold), with rules, a named resolution source, a deadline and opening
  odds. Single-source stories may only get confirmation markets. Without a Claude key, a conservative heuristic
  drafts confirmation markets only.
- **Human approval → on-chain:** an admin approves drafts; the keeper opens each as a pm-AMM market seeded
  with liquidity.
- **Trading:** buy YES/NO, see "$10 → $X if YES wins", cash out at the live price, claim after resolution.
  Slippage limits come from an on-chain simulation of the exact trade.
- **Story Slip:** up to 5 legs from different storylines, placed with one wallet approval. Same-story legs are
  blocked because they move together.
- **Optimistic resolution:** an AI resolver (Claude + web search) or admin proposes an outcome with evidence →
  10-minute public dispute window → final → keeper settles on pm-AMM.
- **Follow-up markets:** unlock and open automatically when the parent resolves the right way.
- **Source reliability leaderboard:** confirmation markets grade the outlet or account that broke the story.
- **Blinks:** every market has a Solana Action (`/api/actions/market/:id`) so it can be traded from a post on X.

## Architecture
```
services/engine (Python, FastAPI)        packages/keeper (TypeScript)            pm-AMM on Solana devnet
 RSS ingest → cluster → Claude draft  ──▶  creates approved markets      ──────▶  GV1FMGHRY…N16y
 approval queue, resolution, sources      resolves finalized markets               markets, swaps, payouts
 REST API  ◀───── price snapshots ─────   Blinks server (:8787)
      ▲
      │ REST                              apps/web (React + Vite, TypeScript)
      └─────────────────────────────────  feed · storyline · market · slip · portfolio · sources · admin
                                          trades go straight to pm-AMM from the user's wallet
```
Money, positions, prices and outcomes are on-chain (pm-AMM). News, drafts and resolution evidence are off-chain.
See [docs/DECISIONS.md](docs/DECISIONS.md) for why.

## Run it locally
Requirements: Node 22+, Python 3.12+ with [uv](https://docs.astral.sh/uv/), a Solana wallet (Phantom/Solflare/Backpack) on devnet.

```bash
npm install
cd services/engine && uv sync && cd ../..
```
```bash
npm run keeper:keygen        # prints the keeper address; fund it with devnet SOL at https://faucet.solana.com
```
```bash
curl -X POST https://pm-amm-devnet.vercel.app/api/faucet -H 'content-type: application/json' -d '{"wallet":"<KEEPER_ADDRESS>"}'
```
```bash
ant auth login               # optional: enables Claude drafting and AI resolution (or set ANTHROPIC_API_KEY)
```
Then, in three terminals:
```bash
npm run engine               # http://127.0.0.1:8000
```
```bash
npm run keeper               # creates/resolves markets, Blinks on :8787
```
```bash
npm run web                  # http://127.0.0.1:5173
```
Admin page token defaults to `dev-admin` (set `ADMIN_TOKEN`). Copy `.env.example` for all settings.

## Tests
```bash
npm run engine:test
```

## Built during the hackathon
Everything in this repository was written during the hackathon (December 2026). External pieces: pm-AMM
program and `@pm-amm/sdk` (PREDICT/Spark, MIT), Solana wallet adapter, Claude API.

## Hackathon resources used
pm-AMM (PREDICT) is the pricing and settlement engine for every market.
