# WIP Market

**The news breaks, the market opens.**

WIP Market turns breaking news into prediction markets on Solana within minutes. Stories are grouped into
**storylines** (rumour → confirmed → developing → resolved). Each one gets clearly resolvable markets,
**confirmation markets** that grade whoever first reported a rumour, and **follow-up markets** that unlock
when the first answer lands. Every market is priced and settled by **pm-AMM** (Paradigm's prediction-market
AMM, deployed by PREDICT/Spark).

**Live demo (devnet):** https://wip-market.vercel.app (mirror: https://mestarkris.github.io/wip-market; some wallets, such as Backpack, block shared github.io addresses) · deploy guide: [docs/HOSTING.md](docs/HOSTING.md)

Built for the Solana Foundation *Perps and Prediction Markets* hackathon (Prediction Markets: new market
designs, AMMs, resolution and oracles, tools for creating markets). Devnet only, test USDC.

## Can this be rigged? The cost to cheat comes first
Every prediction market has a weak spot: the number that settles it. WIP Market works out what it would cost to
cheat a question before that question takes a dollar.
- **Cost to cheat on every question:** when a question opens, the engine estimates what it would cost to move its
  answer. For a coin it reads the live order books on Coinbase and Kraken and adds up the buying needed to push the
  price across the line on both at once (`oracle.push_cost`). Money only rides on questions that cost at least
  **1,000× the top payout** to rig (`CHEAT_MULTIPLE`, `COMBO_MAX_PAYOUT`). Each question page shows the figure under
  "Can this be rigged?".
- **Free play where cheating is cheap:** Wikipedia page views can be faked by a script, so those questions are
  points only, never money. Picks are signed by the wallet.
- **Sources that must agree:** prices, closes and scores are settled from the median of independent sources
  (crypto: Coinbase, Kraken, CoinGecko; stocks: Yahoo, Nasdaq; football: ESPN, cross-checked with TheSportsDB).
  If they differ by more than 0.5% the reading is "disagree" and the question is void (`oracle.consensus`).
- **Sealed rules:** each question's settlement recipe (canonical JSON) is hashed with SHA-256 and written to Solana
  in a memo (`wip-seal:v1`) by the keeper when it opens. The question page re-hashes the recipe in your browser and
  links to the transaction, so nobody, the house included, can change how an open question settles.
- **Odds that pause when stale:** crypto odds follow the live price, and betting stops when that price is more
  than 30 seconds old.

Code: `services/engine/app/integrity.py`, `services/engine/app/oracle.py`, `packages/keeper/src/seal.ts`,
`Verify` in `apps/web/src/pages/Question.tsx`.

## What works today
- **Odds on every story, built from the story:** the team's next game at the bookmaker's line, a company's next
  close, a coin's price, or who gets more Wikipedia readers tomorrow, each settled automatically from ESPN, Yahoo,
  CoinGecko or Wikimedia. Bet one pick or combine several; winnings are paid to your wallet.
- **News → storylines:** RSS from 18 outlets across politics, crypto, economy, tech, entertainment and sports,
  with each story's photo from its feed (or the article's og:image). Articles
  are grouped into stories, harmful topics (death, violence, disasters, minors…) are blocked in code.
- **Market drafting, free by default:** each story gets 0–3 drafts from fixed templates (confirmation,
  deadline, price threshold), with rules, a named resolution source, a deadline and opening odds.
  Single-source stories may only get confirmation markets. Three interchangeable drafters:
  - **Rules (default, no key, no cost):** rumour headlines → confirmation market; "X to do Y" carried by 2+
    outlets → deadline market (as a follow-up of the confirmation); crypto stories → price market priced from
    the free CoinGecko API. Opinion and "how/why" pieces are skipped.
  - **Free LLM (optional):** any OpenAI-compatible endpoint, e.g. a free Gemini API key, Groq, OpenRouter
    `:free` models, or a local Ollama model.
  - **Claude (optional, paid):** only when `LLM_PROVIDER=claude`.
- **Human approval → on-chain:** an admin approves drafts; the keeper opens each as a pm-AMM market seeded
  with liquidity.
- **Trading:** buy YES/NO, see "$10 → $X if YES wins", cash out at the live price, claim after resolution.
  Slippage limits come from an on-chain simulation of the exact trade.
- **News-first home with odds:** every story shows its photo and its questions as one-tap multipliers
  ("Yes 2.40x"). Multiple-choice questions ("Who wins?") show one chip per option.
- **Slip, two ways:** *Singles* trade on pm-AMM, up to 8 in one wallet approval. *Combo* multiplies the picks'
  odds into one fixed-odds bet against the house wallet, paid in test USDC. The engine checks the stake
  transfer on-chain, settles the combo when its picks resolve, and the keeper pays winners automatically.
  No claim step: a win card with a short chime appears, and a public ticker lists recent wins (see D10).
- **Question of the day, with an odds boost:** each day the engine features one house question closing within
  36 hours; its favourite pays 25% more, and every wallet gets one free pick on it (no stake, signed with the
  wallet). Correct calls earn 10 points; the Leaderboard ranks callers by points and streak.
- **Question pages:** every question has its own page with each option's chance over time (house odds are
  recorded as they move), the odds, how it settles, a timeline, recent bets and the story's coverage.
- **Find and sort:** search stories and questions, sort by trending, closing soon, new or most bet, and switch odds
  between multipliers and percentages.
- **Lucky slip:** a Spin button rolls three reels of headlines and lands one pick from each of three stories on
  the slip.
- **Flash:** BTC, ETH and SOL higher or lower over the next 15 minutes, opened every quarter hour at the
  CoinGecko spot price and settled from the first price fetched after the deadline (a tie is a push). Flash
  results use a one-minute dispute window so payouts land within minutes.
- **Cash out:** sell an open bet back to the house before its events start, at today's odds less the 5% edge.
  The wallet signs the amount (a free message signature, nothing sent), and the keeper pays it.
- **Win share card:** a won or cashed-out bet makes a 1200x630 image (amount, odds, picks) to share or post on X.
- **News pulse:** a strip of open questions and their leading odds runs along the top of the feed.
- **Dashboard:** wallet balance, money in play, winnings, net result, a P&L chart and every combo with its
  on-chain stake and payout transactions.
- **Optimistic resolution:** price markets settle themselves from CoinGecko; other markets are proposed by the
  admin or by the AI resolver (free Google News search + the configured LLM) with evidence → 10-minute public
  dispute window → final → keeper settles on pm-AMM.
- **Follow-up markets:** unlock and open automatically when the parent resolves the right way.
- **Source reliability leaderboard:** confirmation markets grade the outlet or account that broke the story.
- **Blinks:** every market has a Solana Action (`/api/actions/market/:id`) so it can be traded from a post on X.

## Architecture
```
services/engine (Python, FastAPI)        packages/keeper (TypeScript)            pm-AMM on Solana devnet
 RSS ingest → cluster → draft (rules/LLM)──▶  creates approved markets      ──────▶  GV1FMGHRY…N16y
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
Optional free AI drafting (rules mode works without it): get a free key at https://aistudio.google.com/apikey and
put it in the repo-root `.env` (copied from `.env.example`) or your shell:
```bash
export LLM_API_KEY=your-gemini-key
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
Admin page token defaults to `dev-admin` (set `ADMIN_TOKEN`). Copy `.env.example` to `.env` (repo root) for all
settings; the engine and keeper both read it.

## Everything here is free
| Piece | Free option | Notes |
|---|---|---|
| Drafting | rules mode (default) | or a free Gemini/Groq/OpenRouter key, or local Ollama |
| Resolution research | Google News RSS search | price markets use CoinGecko |
| Chain | Solana devnet + pm-AMM faucet | SOL: https://faucet.solana.com |
| RPC | public devnet RPC | or a free Helius devnet key |
| Database | SQLite file | or Neon free Postgres |
| Web hosting | Vercel Hobby / Cloudflare Pages | static Vite build (`npm run web:build`) |
| Web hosting (live) | GitHub Pages | built by `.github/workflows/pages.yml` |
| Engine + keeper | your own machine + Cloudflare quick tunnels | `scripts/serve-public.sh install` keeps everything running and restarts it at boot; no account |

See [docs/HOSTING.md](docs/HOSTING.md) for the step-by-step.

## Tests
```bash
npm run engine:test
```

## Built during the hackathon
Everything in this repository was written during the hackathon (December 2026). External pieces: pm-AMM
program and `@pm-amm/sdk` (PREDICT/Spark, MIT), Solana wallet adapter, CoinGecko and Google News RSS
(free, no key), optional OpenAI-compatible or Claude API.

## Hackathon resources used
pm-AMM (PREDICT) is the pricing and settlement engine for every market.
