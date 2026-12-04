# Status: 4 Dec 2026 (end of build day 1, night)

## Works (verified)
- Engine: ingest from live RSS, clustering, ethics block, approval, optimistic resolution with dispute window,
  follow-up unlock, source scoring. 18 tests pass.
- **Free by default:** no paid service anywhere. Rules drafter v2 (confirmation for rumour events, deadline
  follow-ups for "X to do Y" stories, CoinGecko price markets), price markets resolve themselves from CoinGecko,
  optional free OpenAI-compatible LLM (Gemini free key, Groq, OpenRouter :free, Ollama). Claude is opt-in only.
- Live check: CoinGecko price lookup works (BTC 48,026 → 50,500 threshold); engine reports `drafter: rules`.
- Keeper on devnet: created markets #7, #8, #9 on pm-AMM; trade moved YES 39% → 50%; resolved #7 YES on-chain;
  follow-up #8 unlocked and opened automatically.
- Blinks: GET metadata + POST transaction; the transaction simulates successfully on devnet.
- Web app: type-checks and builds.

- **Deployed for free:** web on GitHub Pages (https://mestarkris.github.io/wip-market), engine and Blinks via
  Cloudflare quick tunnels from this machine (`scripts/serve-public.sh`). Verified over the public URLs:
  web bundle points at the engine tunnel, CORS ok, deep links load the app, admin rejects the default token,
  Blink for market #10 builds a buy transaction that simulates cleanly on devnet.
- Market #10 (BXki5pSPsYMwAbYMmzbPqpaZ1JWU8fXQPUHytbWx9Tbe): BTC ≥ $49,400, 2 days, settles from CoinGecko.

## Not yet verified
- Web UI in a real browser with a wallet (the connected Chrome can't reach this machine's localhost, and there
  is no local browser).
- The free LLM path against a real endpoint (tested with a mocked endpoint; needs a free `LLM_API_KEY`).

## Needed from you
- Devnet SOL for the keeper `FacFLvNU4JH8sQrmYffwg3gECgoas3e4igSwqeAAhmFe` (~0.06 SOL left, ~2 markets;
  each costs ~0.028). Free at https://faucet.solana.com. The pm-AMM faucet now sends only mUSDC.
- Optional: a free Gemini key from https://aistudio.google.com/apikey in `.env` as `LLM_API_KEY`.

## Next
1. Test the UI with Phantom at https://mestarkris.github.io/wip-market; fix anything visual.
2. Keep this machine on with `scripts/serve-public.sh` running through judging (8–15 Dec).
3. Record the demo video before 8 Dec, 4pm ET.
