# Status: 4 Dec 2026 (end of build day 1)

## Works (verified)
- Engine: ingest from live RSS (177 articles → 153 stories in one cycle), clustering, ethics block, heuristic
  drafting, approval, optimistic resolution with dispute window, follow-up unlock, source scoring. 12 tests pass.
- Keeper on devnet: created markets #7, #8, #9 on pm-AMM; trade moved YES 39% → 50%; resolved #7 YES on-chain;
  follow-up #8 unlocked and opened automatically.
- Blinks: GET metadata + POST transaction; the transaction simulates successfully on devnet.
- Web app: type-checks and builds (Vite). Trades use on-chain simulation for slippage.

## Not yet verified
- Web UI in a real browser with a wallet (Chrome automation was unreachable from this session).
- Claude drafting and AI resolution against the live API (no Claude credentials on this machine yet).

## Needed from you
- Claude credentials: `ant auth login` (or `ANTHROPIC_API_KEY`) to switch drafting from heuristic to Claude.
- Devnet SOL for the keeper `FacFLvNU4JH8sQrmYffwg3gECgoas3e4igSwqeAAhmFe` (each market costs ~0.028 SOL;
  ~0.09 SOL left). Get it at https://faucet.solana.com.
- Hosting: Vercel (web), Railway/Render/Fly (engine + keeper), a Helius devnet RPC URL, optional Neon Postgres.

## Next
1. Test the UI with Phantom; fix anything visual.
2. Run Claude drafting on live news; tune the prompt with the eval set (services/engine/evals).
3. Deploy; make Blinks public (needs an HTTPS URL); record the demo video.
