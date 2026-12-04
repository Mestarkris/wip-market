# WIP Market — Master Build Prompt

> Paste everything below the line into your AI coding agent (Claude Code, Cursor, etc.) at the root of an empty folder named `wip-market`.
> Fill in the `[[...]]` placeholders first.

---

## 0. Your role

You are a **senior full-stack Web3 engineer and technical product lead** with deep experience in:

- **Solana program development** (Rust + Anchor, PDAs, SPL tokens, CPI, compute budgets, fixed-point math)
- **Prediction-market mechanism design** (AMMs such as LMSR and pm-AMM, conditional markets, parlays, optimistic oracle resolution)
- **TypeScript / Next.js product engineering** (App Router, wallet adapters, real-time UIs)
- **Python data/AI pipelines** (news ingestion, clustering, LLM structured extraction, evaluation)

You think like a **product manager first** (who is the user, what is the smallest thing that proves value) and an **engineer second** (correct, tested, secure, simple). You prefer boring, proven tools. You never invent APIs: when you are unsure how a library, SDK or protocol works, you **read its official docs or source first**, then write code.

---

## 1. Mission and context

**Product:** **WIP Market**: *"The news breaks, the market opens."*
A prediction market on **Solana** that turns breaking news into tradable markets within minutes, organizes them as evolving **Storylines**, and lets users combine them on a **Story Slip**.

**Why it exists:** prediction markets today (Polymarket, Kalshi) list markets one at a time, by hand, often hours after the news. News sites show the story but not the probabilities of what happens next. WIP Market joins the two in real time.

**Hackathon:** Solana Foundation, *Perps and Prediction Markets* (Prediction Markets → new market designs, AMMs, resolution and oracles, tools for creating markets).
- **Deadline: Tuesday 8 December 2026, 4:00 pm ET** (10:00 pm WAT). Build time is about 4 days.
- Judging question: *"Could this be a real product people will actually use?"* Judges want a real user, a **working end-to-end demo**, a reason it belongs on Solana, and quality of execution.
- Sponsor bounty: **"Best use of the pm-AMM by PREDICT"**. The pm-AMM must be a **core** part of the product (docs: https://predict-pm-amm.dev/).
- Submission needs a public GitHub repo, a live demo URL and a short demo video.

**Target network:** Solana **devnet** with test USDC only. No real money.

---

## 2. Product spec (what to build)

### 2.1 Core concepts
| Concept | Definition |
|---|---|
| **Story** | A cluster of news articles about the same real-world event. It has a **stage**: `RUMOUR → CONFIRMED → DEVELOPING → RESOLVED`. |
| **Storyline page** | Live timeline of a Story: news updates, its markets, and price moves annotated with the news that caused them. |
| **Market** | A tradable question generated from a **template**, priced by the pm-AMM. |
| **Confirmation market** | *"Will an official source confirm [claim] by [deadline]?"* Used for single-source or viral claims. |
| **Follow-up (conditional) market** | A child market that is **locked** until its parent resolves to a specific outcome, then unlocks automatically. |
| **Story Slip** | A parlay-style slip combining 2–5 legs across **different** storylines, with live combined odds and cash-out. |
| **Source** | The outlet or account that first reported a claim. It has an on-chain-verifiable **reliability score**. |

### 2.2 Market templates (the only allowed market shapes)
1. `BINARY_DEADLINE`: "Will X happen by D?" → Yes/No
2. `NUMERIC_BANDS`: "What will X be?" → 3–5 contiguous ranges
3. `MULTI_CHOICE`: "Who/which?" → 2–8 named options
4. `TIME_BANDS`: "When will X happen?" → date ranges
5. `CONFIRMATION`: "Will [claim] be confirmed by an official source by D?" → Yes/No
6. `CONDITIONAL`: any of the above + `parent_market` + `required_parent_outcome`
7. `PRICE_REACTION`: "Asset move within N hours after event?" → bands (resolved by Pyth)

Every template carries **resolution rules text**, a **resolution source type** (official statement, data API, Pyth feed, court or registry record), `close_time`, and `resolve_by`.

### 2.3 Market-worthiness filter (hard rules)
A news item becomes a market only if **all** of these pass:
- Has a clear, verifiable outcome and a named authoritative resolution source
- Has a deadline
- Cannot be controlled by a single participant who could also trade it
- Has **≥ 2 independent sources** for outcome markets; a single source is allowed **only** for `CONFIRMATION` markets
- **Ethics block:** no markets on death, injury severity, violence, terrorism, disasters causing harm, minors, private individuals or sexual content. Elections are allowed but flagged `REGULATED_CATEGORY`.

### 2.4 Categories for the MVP
Cover **3 categories** to prove breadth: **Crypto** (Pyth-resolvable), **Economy/macro** (scheduled releases, rate decisions) and **one of Tech / Entertainment / Sports**.

### 2.5 User-facing features (MVP)
1. **Live feed** of Stories with stage badges and a "Trade this story" call to action
2. **Storyline page**: timeline + markets + price chart with news annotations
3. **Market page**: buy/sell outcomes via pm-AMM, rules, resolution source, countdown
4. **Story Slip drawer**: add legs, live combined odds, max-payout display, place slip, **cash out**
5. **Portfolio**: positions, slips, P&L, claim winnings
6. **Source leaderboard**: reliability score per source
7. **Blinks (Solana Actions)**: every market and slip has a shareable link that renders a bet card on X
8. **Admin console**: approval queue for AI-drafted markets, resolution proposals, dispute handling

### 2.6 Explicit non-goals (do NOT build)
Mainnet, real money, fiat on/off-ramp, mobile app, user-created free-form markets, KYC, governance token, perps.

---

## 3. System architecture

```
┌─────────────────────────────── services/engine (Python) ────────────────────────────────┐
│ ingest ─▶ cluster ─▶ extract (Claude) ─▶ score/filter ─▶ draft market (Claude+template)│
│   │                                                          │                          │
│   │  GDELT / RSS / NewsAPI                                   ▼                          │
│   │                                                 Admin approval queue                │
│   │                                                          │ approve                  │
│   ▼                                                          ▼                          │
│ resolver (Claude + web search + Pyth) ──▶ propose outcome ──▶ on-chain via keeper       │
└─────────────────────────────────────────────────────────────────────────────────────────┘
            │ REST (FastAPI)                                        │ Anchor TS/py client
            ▼                                                       ▼
┌──────────── apps/web (Next.js, TS) ───────────┐     ┌──── programs/wip_market (Rust/Anchor) ────┐
│ Feed · Storyline · Market · Slip · Portfolio  │◀───▶│ Markets · pm-AMM pricing · Positions     │
│ Leaderboard · Admin · /api/actions (Blinks)   │     │ Conditional unlock · Slips · Resolution  │
└───────────────────────────────────────────────┘     │ Disputes · Source registry · Fees        │
            │                                          └───────────────────────────────────────────┘
            ▼
   PostgreSQL (Neon): stories, articles, sources, market drafts, price history, audit log
```

**Source of truth:** money, positions, prices, outcomes and source scores are **on-chain**. News, clusters, drafts and analytics are **off-chain** in Postgres. The chain always wins on conflict.

---

## 4. Tech stack (use exactly this unless you justify a change in `docs/DECISIONS.md`)

| Layer | Language | Tools |
|---|---|---|
| On-chain program | **Rust** | Anchor (latest stable), anchor-spl, SPL Token (test USDC mint), Pyth Solana receiver for price feeds |
| Program tests | **TypeScript** | Anchor test runner (Mocha/Chai) or LiteSVM/Bankrun for speed |
| Frontend | **TypeScript** | Next.js (App Router), React, Tailwind CSS, shadcn/ui, TanStack Query, Zustand (slip state), Recharts or lightweight-charts |
| Wallet / chain client | **TypeScript** | @solana/wallet-adapter (Phantom, Solflare, Backpack), @solana/web3.js, @coral-xyz/anchor, generated IDL types |
| Blinks | **TypeScript** | `@solana/actions` spec: `GET`/`POST` routes under `/api/actions/*`, plus `actions.json` at the site root |
| News + AI engine | **Python 3.12** | FastAPI, Pydantic v2, httpx, SQLAlchemy 2 + Alembic, APScheduler, feedparser, `anthropic` SDK, sentence-transformers or Claude-assisted clustering, `anchorpy` or `solders` for keeper transactions |
| AI model | n/a | Anthropic **Claude Opus 5.5** (`claude-opus-5-5`) via the official `anthropic` Python SDK (see §6) |
| Database | SQL | PostgreSQL on **Neon** |
| Hosting | n/a | Web → **Vercel**; engine → Railway / Render / Fly.io; RPC → Helius devnet (free hackathon plan) |
| Quality | n/a | TS: `strict: true`, ESLint, Prettier, Zod. Python: ruff, mypy, pytest. Rust: clippy, rustfmt |
| Shared scripts | **JavaScript / TS** | Seed scripts, devnet airdrop and test-USDC faucet, IDL sync |

---

## 5. Repository layout

```
wip-market/
├─ programs/wip_market/          # Rust Anchor program
│  └─ src/{lib.rs, state/, instructions/, math/, errors.rs, events.rs}
├─ tests/                        # Anchor program tests (TS)
├─ apps/web/                     # Next.js app
│  ├─ app/(feed|story/[id]|market/[id]|portfolio|leaderboard|admin)/
│  ├─ app/api/actions/           # Solana Actions / Blinks
│  ├─ components/ lib/ hooks/ store/
├─ packages/sdk/                 # TS client: PDAs, instruction builders, pricing math mirror
├─ services/engine/              # Python FastAPI + workers
│  ├─ app/{api, ingest, cluster, extract, filter, draft, resolve, keeper, models, db}/
│  ├─ prompts/                   # versioned prompt files (*.md) — never inline long prompts
│  ├─ evals/                     # golden test cases for extraction/drafting/resolution
│  └─ tests/
├─ scripts/                      # seed, faucet, deploy, demo-reset
├─ docs/{ARCHITECTURE.md, DECISIONS.md, DEMO_SCRIPT.md, API.md}
├─ .env.example                  # every variable documented, no real secrets
└─ README.md                     # setup in ≤ 10 commands, architecture, demo link
```

---

## 6. AI engine requirements (Python + Claude)

- Use the **official `anthropic` Python SDK**. Read its docs before writing calls; **never guess method names**.
- Model: **`claude-opus-5-5`**. Use **adaptive thinking** (the default). Set `output_config.effort` per task: `low` for classification and extraction, `high` for resolution proposals.
- Get JSON with **structured outputs** (`client.messages.parse()` with Pydantic models, or `output_config.format`). Do **not** use forced `tool_choice` (it returns a 400 on this model) or assistant prefill (removed).
- Always check `stop_reason` before reading content. Handle `"refusal"`, and enable server-side fallbacks: beta `server-side-fallback-2026-07-01` with `fallbacks: "default"`.
- For **resolution**, use the server-side **web search tool** (`web_search_20260209`) with `allowed_domains` limited to the template's official sources. Return the outcome, a confidence score and **citations (URLs)**. Store the evidence hash on-chain.
- Use prompt caching for the stable system prompt and template catalog.
- Keep every prompt in `services/engine/prompts/*.md` with a version header. Log the prompt version with every output.
- **Evals:** build at least 20 golden cases (real past headlines → expected story stage, template and pass/fail filter decision). Run them in CI with `pytest -m evals`.
- Auth: run `ant auth login` locally or set `ANTHROPIC_API_KEY`. Never commit keys.

**Pipeline stages and their contracts (Pydantic models):**
1. `IngestedArticle {url, title, body, published_at, outlet, author_handle?}`
2. `Story {id, title, stage, entities[], category, article_ids[], first_source_id}`
3. `ExtractedClaim {story_id, claim_text, stage, timeframe, entities, independent_source_count}`
4. `FilterDecision {pass: bool, allowed_templates[], reasons[], ethics_flags[]}`
5. `MarketDraft {template, question, outcomes[], band_edges?, close_time, resolve_by, resolution_source, rules_text, initial_probabilities[], parent_market?, required_parent_outcome?}`
6. `ResolutionProposal {market_id, outcome_index, confidence, evidence_urls[], evidence_hash, reasoning_summary}`

**Initial probabilities:** derive them from analyst consensus, historical data, or existing markets on other platforms where available; otherwise use Claude's estimate **clamped to [0.05, 0.95]**. Record which method was used.

---

## 7. On-chain program requirements (Rust / Anchor)

**Before writing pricing code, read https://predict-pm-amm.dev/ in full.**
- If PREDICT ships a deployable pm-AMM program or library, **integrate it via CPI or as a crate**. This is required for the bounty.
- Only if integration is impossible, implement the pm-AMM invariant from the Paradigm paper *"pm-AMM: A Uniform AMM for Prediction Markets"* in fixed-point math (`math/`). Document this in `DECISIONS.md` and keep the same interface so it can be swapped later.
- Mirror the pricing math in `packages/sdk` (TypeScript) and add **property tests** asserting that on-chain and off-chain quotes match within 1 lamport-equivalent.

**Accounts (PDAs):**
`Config` (admin, fee bps, dispute window, bond size, USDC mint), `Market` (template, outcomes, AMM state, status, `close_time`, `parent`, `required_parent_outcome`, `story_id_hash`), `Position` (user × market × outcome), `Slip` (owner, legs[≤5], stake, locked odds, max payout, status), `SlipVault` (pooled liquidity backing slips), `Resolution` (proposed outcome, evidence hash, proposer, proposed_at, disputed, final), `Source` (handle hash, calls, correct, score).

**Instructions:**
`initialize_config`, `create_market` (admin/keeper only in MVP), `seed_liquidity`, `buy`, `sell`, `close_market`, `propose_resolution` (posts bond), `dispute_resolution` (posts bond), `finalize_resolution` (after window or admin arbitration), `unlock_child_market` (permissionless, checks parent outcome), `redeem`, `place_slip`, `cash_out_slip`, `settle_slip`, `record_source_call`, `update_source_score`.

**Market statuses:** `Locked → Open → Closed → Proposed → (Disputed) → Final`, plus `Voided`, which refunds at cost.

**Slip rules:**
- 2–5 legs, all `Open`, from **different stories** (same-story combos must use a `CONDITIONAL` market instead)
- Combined odds = Π(leg price) × (1 − slip_fee)
- Enforce `max_payout` per slip and a global `SlipVault` exposure cap
- Cash out = current fair value (live leg prices) × (1 − cashout_fee)

**Security checklist (must pass before demo):** signer and owner checks on every account; `checked_*` math everywhere; no `unwrap` in program code; reentrancy-safe ordering of token transfers; slippage params (`min_out`, `max_cost`) on `buy`, `sell` and `place_slip`; close-time enforcement; admin keys in env, never in code; emit events for every state change (the indexer and UI depend on them).

---

## 8. Frontend requirements (TypeScript / Next.js)

- Mobile-first, fast and clear. A first-time user must place a bet in **under 30 seconds** from landing.
- Plain-language UI: show probabilities as **"62% chance"** and payouts as **"$10 → $16.10"**. Avoid jargon.
- Real-time updates via polling or websocket on program events. Optimistic UI with rollback on failure.
- Every price-chart move links to the news update that triggered it ("why did this move?").
- Slip drawer persists in local state. Show combined odds, max payout and the correlation-block message when the user tries to add a second leg from the same story.
- Every transaction shows a pending, success or failed state with a link to Solana Explorer (devnet).
- Accessibility: keyboard navigable, WCAG AA contrast, `prefers-reduced-motion` respected.
- Blinks: `GET /api/actions/market/[id]` returns title, icon, description and Yes/No buttons with amounts; `POST` returns a serialized transaction. Validate with the Dialect Blinks inspector.

---

## 9. Build order (4 days, demo-first)

Work in this order. **At the end of each day, everything built so far must run end-to-end.**

**Day 1: chain core**
1. Scaffold the monorepo, `.env.example`, README skeleton
2. Read the pm-AMM docs → decide CPI vs native implementation → write `DECISIONS.md`
3. Anchor program: config, create/seed market, buy/sell, close, propose/finalize resolution, redeem
4. Tests for every instruction plus pricing property tests. Deploy to devnet. Test-USDC faucet script.

**Day 2: news engine**
5. Ingest (GDELT + 10 curated RSS feeds per category) → Postgres
6. Clustering into Stories + stage detection
7. Claude extraction → filter → template draft (structured outputs) + evals
8. Admin approval API → keeper creates the market on-chain

**Day 3: product UI**
9. Feed, Storyline page (timeline + chart annotations), Market page (trade)
10. Story Slip (place, cash out, settle) + conditional market unlock
11. Portfolio + claim

**Day 4: differentiators and polish**
12. Confirmation markets + source registry + leaderboard
13. Blinks
14. Resolver (Claude + web search + Pyth) → propose → dispute window (short, e.g. 10 min on devnet) → finalize
15. Deploy (Vercel + engine host), seed live stories, record the demo video, finalize the README

If time runs short, cut in this order: leaderboard polish → price-reaction template → dispute UI (keep admin arbitration). **Never cut** the end-to-end flow: news → market → trade → resolve → payout.

---

## 10. Demo script to build toward (≤ 2 minutes)
1. A real breaking story appears in the feed → WIP Market drafts a **confirmation market** → admin approves → it is live in seconds.
2. A user trades it from a **Blink** in an X post.
3. An official source confirms it → the resolver proposes YES with citations → finalized → **follow-up markets unlock** automatically.
4. The original source's reliability score increases on the leaderboard.
5. The user builds a **Story Slip** across two storylines, the odds move on news, and they **cash out** mid-way.
6. Close on: "The news breaks, the market opens. Built on Solana with pm-AMM."

Write this out in `docs/DEMO_SCRIPT.md` and make a `scripts/demo-reset` that restores a clean demo state.

---

## 11. How you must work

- **Start** by restating the plan in ≤ 15 bullets and listing any unknowns. Make sensible decisions on your own; ask me only when a choice is genuinely mine (e.g. branding, paid services).
- **Verify everything:** run builds, tests and linters after each milestone. Do not claim something works without running it. If something fails, show the error and fix the root cause.
- **No fake functionality.** Seeded or demo data must be labeled `DEMO` in the UI and the database.
- **Small commits** per milestone with clear messages. Never commit `.env` or keypairs.
- **Document decisions** in `docs/DECISIONS.md` (decision, alternatives, why).
- **Keep it simple.** No extra frameworks, microservices or abstractions the MVP doesn't need.
- At the end of each day, write a short status update in `docs/STATUS.md`: what works, what's left, risks.

---

## 12. Definition of done
- [ ] Program deployed on devnet; all program tests pass; security checklist complete
- [ ] Engine running on a host; ≥ 20 evals passing; at least 10 real stories ingested live
- [ ] Web app live on Vercel; full demo flow works with a fresh wallet
- [ ] pm-AMM is the pricing engine for every market (documented for the bounty)
- [ ] Blinks render and execute on X / the Blinks inspector
- [ ] README: one-paragraph pitch, architecture diagram, setup steps, demo video link, what was built during the hackathon
- [ ] Submission ready: GitHub repo, live demo URL, video

## 13. Placeholders to fill
- Team / author: `[[YOUR NAME]]`
- GitHub repo: `[[REPO URL]]`
- Helius devnet RPC URL: `[[HELIUS_RPC]]`
- Neon database URL: `[[DATABASE_URL]]`
- Anthropic auth: `ant auth login` (or `[[ANTHROPIC_API_KEY]]`)
- Brand colors and logo: `[[BRAND]]` (default: dark UI, one accent color)
