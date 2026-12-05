/**
 * House combo payouts: when the engine settles a combo as won (or void / late, which refund the stake),
 * the keeper sends the test USDC straight to the player's wallet. No claim step for the player.
 */
import { createRequire } from "node:module";
import { USDC_MINT } from "./pm.ts";
const require = createRequire(import.meta.url);
const web3 = require("@solana/web3.js");
const spl = require("@solana/spl-token");

export const MEMO_PROGRAM = new web3.PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const DECIMALS = 6;

type Payable = { id: number; wallet: string; amount: number; result: string; memo: string };
type Api = <T>(path: string, init?: RequestInit) => Promise<T>;

export async function payCombos(api: Api, connection: any, kp: any, log: (...a: unknown[]) => void) {
  const todo = await api<Payable[]>("/keeper/combos-to-pay");
  for (const p of todo) {
    // claim first: if we crash after sending, the combo stays "paying" and is never sent twice
    try { await api(`/keeper/combos/${p.id}/paying`, { method: "POST" }); } catch { continue; }
    try {
      const owner = new web3.PublicKey(p.wallet);
      const from = spl.getAssociatedTokenAddressSync(USDC_MINT, kp.publicKey);
      const to = spl.getAssociatedTokenAddressSync(USDC_MINT, owner);
      const tx = new web3.Transaction().add(
        spl.createAssociatedTokenAccountIdempotentInstruction(kp.publicKey, to, owner, USDC_MINT),
        spl.createTransferCheckedInstruction(from, USDC_MINT, to, kp.publicKey, BigInt(Math.round(p.amount * 10 ** DECIMALS)), DECIMALS),
        new web3.TransactionInstruction({ programId: MEMO_PROGRAM, keys: [], data: Buffer.from(p.memo, "utf8") }),
      );
      const sig = await web3.sendAndConfirmTransaction(connection, tx, [kp], { commitment: "confirmed" });
      await api(`/keeper/combos/${p.id}/paid`, { method: "POST", body: JSON.stringify({ signature: sig }) });
      log(`paid combo #${p.id} ${p.result} $${p.amount} -> ${p.wallet} ${sig}`);
    } catch (e) {
      log(`payout #${p.id} failed, left as "paying" for review: ${(e as Error).message ?? e}`);
    }
  }
}
