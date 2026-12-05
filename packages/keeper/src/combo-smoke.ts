/**
 * Devnet smoke test for house combos, from a throwaway player wallet:
 *   npm run combo-smoke -- 10 15            place a combo on markets #10 and #15 (stays open until they settle)
 *   npm run combo-smoke -- 10 15 --late     pay after the quote expires: the engine marks a refund and the
 *                                           running keeper sends the stake back automatically
 * The keeper funds the player with a little SOL for fees; test USDC comes from the public pm-AMM faucet.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import { signerClient, USDC_MINT } from "./pm.ts";
import { MEMO_PROGRAM } from "./payouts.ts";
const require = createRequire(import.meta.url);
const web3 = require("@solana/web3.js");
const spl = require("@solana/spl-token");

const ENGINE = process.env.ENGINE_URL ?? "http://127.0.0.1:8000";
const KEY = "../../.keys/test-player.json";
const args = process.argv.slice(2);
const late = args.includes("--late");
const ids = args.filter((a) => /^\d+$/.test(a)).map(Number);
const stake = 2;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function engine<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(ENGINE + path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  const text = await r.text();
  if (!r.ok) throw new Error(`${path} -> ${r.status} ${text}`);
  return JSON.parse(text) as T;
}

const { connection, kp: house } = signerClient();
const player = fs.existsSync(KEY)
  ? web3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(KEY, "utf8"))))
  : (() => { const k = web3.Keypair.generate(); fs.writeFileSync(KEY, JSON.stringify([...k.secretKey]), { mode: 0o600 }); return k; })();
const who = player.publicKey.toBase58();
console.log("player", who);

if ((await connection.getBalance(player.publicKey)) < 3_000_000) {
  const tx = new web3.Transaction().add(web3.SystemProgram.transfer({ fromPubkey: house.publicKey, toPubkey: player.publicKey, lamports: 5_000_000 }));
  console.log("funded SOL", await web3.sendAndConfirmTransaction(connection, tx, [house]));
}
const ata = spl.getAssociatedTokenAddressSync(USDC_MINT, player.publicKey);
const bal = async () => Number((await connection.getTokenAccountBalance(ata).catch(() => ({ value: { uiAmount: 0 } }))).value.uiAmount ?? 0);
if ((await bal()) < stake) {
  const r = await fetch("https://pm-amm-devnet.vercel.app/api/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: who }) });
  console.log("faucet", r.status, (await r.text()).slice(0, 120));
  for (let i = 0; i < 10 && (await bal()) < stake; i++) await sleep(2000);
}
console.log("player USDC", await bal());

type Combo = { id: number; stake: number; odds: number; potential_payout: number; memo: string; status: string; result: string; expires_at: string; payout_sig: string | null };
const legs = ids.map((id) => ({ market_id: id, side: "yes" }));
const q = await engine<Combo>("/combos/quote", { wallet: who, stake, legs });
console.log(`quote #${q.id}: ${q.odds}x, pays ${q.potential_payout}, memo ${q.memo}`);
const cfg = await engine<{ house: string; quote_secs: number }>("/combos/config");
if (late) {
  const wait = new Date(q.expires_at + "").getTime() - Date.now() + 65_000;
  console.log(`waiting ${Math.round(wait / 1000)}s so the payment lands after the quote expires`);
  await sleep(wait);
}
const to = spl.getAssociatedTokenAddressSync(USDC_MINT, new web3.PublicKey(cfg.house));
const tx = new web3.Transaction().add(
  spl.createTransferCheckedInstruction(ata, USDC_MINT, to, player.publicKey, BigInt(Math.round(q.stake * 1e6)), 6),
  new web3.TransactionInstruction({ programId: MEMO_PROGRAM, keys: [{ pubkey: player.publicKey, isSigner: true, isWritable: false }], data: Buffer.from(q.memo, "utf8") }),
);
const sig = await web3.sendAndConfirmTransaction(connection, tx, [player], { commitment: "confirmed" });
console.log("stake tx", sig);
const paid = await engine<Combo>(`/combos/${q.id}/pay`, { signature: sig });
console.log(`combo #${paid.id}: status ${paid.status}, result ${paid.result}`);
if (late) {
  for (let i = 0; i < 24; i++) {
    const mine = await engine<Combo[]>(`/combos?wallet=${who}`);
    const c = mine.find((x) => x.id === q.id)!;
    if (c.status === "paid") { console.log(`refund paid automatically: ${c.payout_sig}`); break; }
    await sleep(10_000);
  }
  console.log("player USDC after", await bal());
}
process.exit(0);
