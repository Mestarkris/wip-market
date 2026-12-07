/**
 * WIP Market keeper: bridges the engine (off-chain) and pm-AMM (on-chain).
 *  - creates approved markets on pm-AMM (seeded with keeper liquidity)
 *  - resolves finalized markets on-chain once their end time has passed (pm-AMM rule)
 *  - posts price snapshots so storylines can chart price moves against news
 *  - seals each new question's settlement recipe hash on Solana (memo), so it cannot change once open
 */
import { signerClient, marketView, sdk, web3 } from "./pm.ts";
import { startActionsServer } from "./actions.ts";
import { payCombos } from "./payouts.ts";
import { sealRecipes } from "./seal.ts";

const ENGINE = process.env.ENGINE_URL ?? "http://127.0.0.1:8000";
const TOKEN = process.env.KEEPER_TOKEN ?? "dev-keeper";
const SEED_USDC = Number(process.env.SEED_USDC ?? "50");
const MIN_SOL = Number(process.env.KEEPER_MIN_SOL ?? "0.03");
const INTERVAL_MS = Number(process.env.KEEPER_INTERVAL_MS ?? "20000");
const MIN_DURATION_SECS = 6 * 60; // pm-AMM requires end_ts >= now + 300s

type EngineMarket = {
  id: number; short_name: string; question: string; close_time: string; initial_probability: number;
  onchain_pubkey: string | null; status: string; resolution: { outcome: "yes" | "no"; final: boolean } | null;
};

const { client, connection, kp } = signerClient();
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(ENGINE + path, {
    ...init, headers: { "content-type": "application/json", "x-keeper-token": TOKEN, ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} -> ${res.status} ${await res.text()}`);
  return res.json() as Promise<T>;
}

function explain(err: unknown) {
  const mapped = sdk.mapAnchorError(err);
  return mapped ? `${mapped.name} (${mapped.code})` : String((err as Error)?.message ?? err);
}

async function createPending() {
  const todo = await api<EngineMarket[]>("/keeper/to-create");
  for (const m of todo) {
    const sol = (await connection.getBalance(kp.publicKey)) / 1e9;
    if (sol < MIN_SOL) { log(`low SOL (${sol}); fund ${kp.publicKey.toBase58()} at https://faucet.solana.com`); return; }
    const closeSecs = Math.floor(new Date(m.close_time).getTime() / 1000);
    const durationSecs = Math.max(closeSecs - Math.floor(Date.now() / 1000), MIN_DURATION_SECS);
    const initialPriceBps = Math.min(9900, Math.max(100, Math.round(m.initial_probability * 10_000)));
    try {
      const r = await client.send.createMarket({ name: m.short_name, durationSecs, initialPriceBps, depositUsdc: SEED_USDC });
      await api(`/keeper/markets/${m.id}/created`, { method: "POST", body: JSON.stringify({ pubkey: r.marketPda, signature: r.signature }) });
      log(`created #${m.id} ${r.marketPda} "${m.short_name}"`);
    } catch (e) { log(`create #${m.id} failed: ${explain(e)}`); }
  }
}

async function resolvePending() {
  const todo = await api<EngineMarket[]>("/keeper/to-resolve");
  for (const m of todo) {
    if (!m.onchain_pubkey || !m.resolution) continue;
    const pda = new web3.PublicKey(m.onchain_pubkey);
    const acct = await client.fetchMarket(pda);
    if (!acct) { log(`#${m.id} not found on-chain`); continue; }
    if (acct.endTs.toNumber() > Date.now() / 1000) continue; // pm-AMM: resolve only after expiry
    try {
      const sig = acct.resolved ? "already-resolved" : await client.send.resolveMarket(pda, m.resolution.outcome);
      await api(`/keeper/markets/${m.id}/resolved`, { method: "POST", body: JSON.stringify({ signature: sig }) });
      log(`resolved #${m.id} ${m.resolution.outcome.toUpperCase()} ${sig}`);
    } catch (e) { log(`resolve #${m.id} failed: ${explain(e)}`); }
  }
}

async function snapshot() {
  const live = await api<EngineMarket[]>("/markets?status=live,proposed");
  const withKeys = live.filter((m) => m.onchain_pubkey);
  if (!withKeys.length) return;
  const accts = await client.program.account.market.fetchMultiple(withKeys.map((m) => new web3.PublicKey(m.onchain_pubkey!)));
  const body = withKeys.flatMap((m, i) => accts[i] ? [{ market_id: m.id, yes_price: marketView(m.onchain_pubkey!, accts[i]).yesPrice }] : []);
  if (body.length) await api("/keeper/snapshots", { method: "POST", body: JSON.stringify(body) });
}

async function tick() {
  const payouts = () => payCombos(api, connection, kp, log);
  const seal = () => sealRecipes(api, connection, kp, log);
  for (const [name, fn] of [["payouts", payouts], ["seal", seal], ["create", createPending], ["resolve", resolvePending], ["snapshot", snapshot]] as const) {
    try { await fn(); } catch (e) { log(`${name} cycle error: ${explain(e)}`); }
  }
}

log(`keeper ${kp.publicKey.toBase58()} -> engine ${ENGINE}`);
const once = process.argv.includes("--once");
if (!once && process.env.ACTIONS !== "0") startActionsServer();
await tick();
if (!once) setInterval(tick, INTERVAL_MS);
