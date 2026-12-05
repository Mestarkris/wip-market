# Decisions

## D1. Use the deployed pm-AMM program instead of writing our own Rust program (2026-12-04)
**Decision:** every WIP Market market is a pm-AMM market on Solana devnet (program
`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, collateral mUSDC), created and resolved through `@pm-amm/sdk`.
**Why:** the bounty asks for pm-AMM as a *core* part of the product. pm-AMM ships a live program with a TS SDK
but no documented CPI path, so wrapping it in our own Anchor program was not possible. Using it directly
also removed the Rust/Anchor toolchain, which this build machine (1 CPU, 1 GB RAM) cannot run.
**Trade-off:** logic that would have been on-chain in our own program (slip escrow, follow-up unlock, source
scores) lives in the engine + keeper. Money, prices and outcomes are still fully on-chain in pm-AMM.

## D2. Story Slip = one approval, several independent legs (not a true parlay)
Each pm-AMM swap needs the full 1.4M compute budget, so legs can't share a transaction. The slip signs one
transaction per leg in a single wallet approval (`signAllTransactions`). Each leg pays out on its own.
A true parlay (all-or-nothing combined odds) needs escrow and is on the roadmap with our own program.
Legs from the same storyline are blocked because their outcomes are correlated.

## D3. Follow-up markets are created when they unlock
pm-AMM has no "locked" market state. A follow-up stays a draft (`locked`) off-chain and the keeper creates it
on-chain only after the parent finalizes with the required outcome. Wrong-branch follow-ups are voided.

## D4. Binary markets only in the MVP
Templates: CONFIRMATION, BINARY_DEADLINE, PRICE_THRESHOLD. pm-AMM supports multi-outcome group markets, but
each leg costs ~0.028 SOL of rent on devnet. Ranges and multiple choice are v2.

## D5. Resolution timing follows pm-AMM
pm-AMM only lets the market authority resolve after `end_ts`. The keeper sets `end_ts` to the market
deadline and resolves after it passes, even if the answer is known earlier. Optimistic flow off-chain:
propose (AI with web search, or admin) -> dispute window (10 min on devnet) -> final -> keeper resolves.

## D6. Vite + React instead of Next.js
The build machine has 1 GB of RAM; Vite builds within it. The app is a static SPA (deployable to Vercel).

## D7. Models: free by default, Claude optional
Requirement: everything must run at zero cost. `LLM_PROVIDER=auto` (default) never picks a paid API:
- no key → **rules drafter** (`heuristic@v2`): confirmation markets for rumour-event headlines, deadline
  follow-ups for "X to do Y" stories with 2+ outlets, price markets from the free CoinGecko API;
- `LLM_API_KEY` (or a localhost `LLM_BASE_URL`) → any **OpenAI-compatible** chat endpoint. Defaults to
  Gemini's free tier (`gemini-2.5-flash`); Groq, OpenRouter `:free` and Ollama work by changing the URL and
  model. Output is validated against the same Pydantic models, with one repair retry. Resolution research uses
  the free Google News RSS search instead of a paid search tool.
- `LLM_PROVIDER=claude` → Claude Opus 5.5 via the `anthropic` SDK (structured outputs, refusal fallbacks,
  `web_search_20260209`). Paid, opt-in only.
If a free endpoint rate-limits or fails, drafting falls back to rules for that story. PRICE_THRESHOLD markets
resolve from CoinGecko with no model at all; their rule is stored in `resolution_source`, e.g.
`(bitcoin >= 103000)`.

## D8. Clustering without embeddings
Title-token overlap (dependency-free) groups articles into stories; Claude refines title/stage/category.
Avoids downloading an embedding model on a 1 GB / small-disk machine.

## D9. FastAPI pinned to 0.140.0
FastAPI >= 0.150 ships a telemetry module that crashes against opentelemetry-api 1.46 (latest available).

## D10. Combos are house-backed; singles stay on pm-AMM
pm-AMM markets are binary and independent, so a combo (parlay) cannot be built from positions. Singles stay
non-custodial on pm-AMM. A combo is a fixed-odds bet against the house (the keeper wallet), in test USDC:
- Quote: the engine multiplies each pick's multiplier (1 / price, price clamped to 3–97%), takes 5% off, caps
  odds at 100x and payout at $250, and limits the house's total open liability. One pick per story, because
  picks on the same story move together. The quote lives 120 s.
- Pay: the player sends the stake to the house's USDC account with the memo `wip-combo:<id>`. The engine reads
  the transaction from the RPC and checks the signer, the memo, the USDC delta on both sides and that the
  signature was never used. A payment that lands after the quote expired is refunded, not kept.
- Settle: lost as soon as one pick loses; won when every pick has a final result (voided picks drop out).
- Pay out: the keeper claims the payout (`paying`) before sending, so a crash can never pay twice, then sends
  USDC with the memo `wip-payout:<id>`. Players never claim; the web shows a win card with a chime.
Multi-option questions ("Who wins?") are one binary market per option sharing a `group_title`. When one option
is proposed Yes, the others are proposed No.
Smoke test on devnet: `npm run combo-smoke -- <market ids> [--late]` from `packages/keeper`.

## D11. Every fresh story gets its own house questions
Each on-chain pm-AMM market costs about 0.028 SOL plus a USDC seed, so only a handful could be open and most
stories showed no odds. House questions cost nothing to open: the house quotes fixed odds and takes the stake
through the same memo-checked transfer as combos (a single pick is a one-leg bet).

No shared template: every question is built from the story's own people, teams, companies and coins, and is
settled automatically from free public data, so no model, admin or oracle is needed.
| Story has | Question | Opening odds | Settled from |
|---|---|---|---|
| A team with a game in the next 7 days | Who wins (home / draw / away) | DraftKings line on ESPN | ESPN final score |
| Same game | Total goals/points over or under the line | DraftKings total | ESPN final score |
| A listed company | Next close: below / around / above last close (bands = its typical daily move) | 27/46/27 | Yahoo daily close |
| A coin (crypto) | Price in 24h: below / around / above spot (±2%) | 30/40/30 | CoinGecko spot |
| Two or three people/things on Wikipedia | Who gets the most readers tomorrow | share of recent readers | Wikimedia pageviews |
| One subject | Readers tomorrow in three bands around yesterday | last 7 days' spread | Wikimedia pageviews |
| One subject, nothing else | Head-to-head with another story's subject in the same section | reader share | Wikimedia pageviews |

- At most two questions per story, 60 stories at once, 12 new stories per news cycle (the free APIs are slow).
- Each paid bet shortens the backed side (`min(0.03, stake/2000)`), clamped to 5–95%.
- Postponed games, exact pushes on a total and data that never arrives (4 days) are void: stakes come back.
- Wikipedia subjects must have a specific description (person, team, place, work), so "Film" or "Encryption"
  are skipped, and in sports stories the page must be about sport.
- Code: `services/engine/app/house.py` (builders and settlement), `signals.py` (data sources);
  tests in `tests/test_house.py` run against fake data.
