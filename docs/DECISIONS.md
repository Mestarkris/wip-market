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

## D7. Claude model and calls
Claude Opus 5.5 (`claude-opus-5-5`) through the official `anthropic` SDK: structured outputs
(`beta.messages.parse` + Pydantic), server-side refusal fallbacks (`fallbacks: "default"`), and the
`web_search_20260209` server tool for resolution research. Without credentials the engine falls back to a
conservative heuristic drafter (CONFIRMATION markets only) so the pipeline still runs.

## D8. Clustering without embeddings
Title-token overlap (dependency-free) groups articles into stories; Claude refines title/stage/category.
Avoids downloading an embedding model on a 1 GB / small-disk machine.

## D9. FastAPI pinned to 0.140.0
FastAPI >= 0.150 ships a telemetry module that crashes against opentelemetry-api 1.46 (latest available).
