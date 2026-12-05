/**
 * House combos in the browser: quote with the engine, pay the stake to the house wallet in test USDC with a memo
 * naming the quote, then hand the signature to the engine, which checks the transfer on-chain.
 * Winnings arrive in the wallet automatically when every pick wins.
 */
import type { Wallet } from "@anchor-lang/core";
import { PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { createTransferCheckedInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { api, type ComboT } from "./api";
import { connection } from "./pm";

const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const DECIMALS = 6;
const EDGE = 0.05;
const MAX_ODDS = 100;

/** Multiplier for one side at this price, as shown on chips: 0.40 -> 2.50x. */
export const multiplier = (p: number) => 1 / Math.min(0.97, Math.max(0.03, p));
export const fmtX = (x: number) => `${x >= 10 ? x.toFixed(1) : x.toFixed(2)}x`;
/** Same formula the engine quotes with, so the slip estimate matches the quote. */
export const comboOdds = (prices: number[]) => Math.min(MAX_ODDS, prices.reduce((o, p) => o * multiplier(p), 1) * (1 - EDGE));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function placeCombo(wallet: Wallet, stake: number, legs: { market_id: number; side: "yes" | "no" }[],
  onStep: (s: string) => void): Promise<ComboT> {
  onStep("Locking your odds");
  const [cfg, quote] = await Promise.all([api.combos.config(), api.combos.quote(wallet.publicKey.toBase58(), stake, legs)]);
  const mint = new PublicKey(cfg.mint);
  const owner = wallet.publicKey;
  const house = new PublicKey(cfg.house);
  const from = getAssociatedTokenAddressSync(mint, owner);
  const to = getAssociatedTokenAddressSync(mint, house);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  const tx = new Transaction({ feePayer: owner, blockhash, lastValidBlockHeight }).add(
    createTransferCheckedInstruction(from, mint, to, owner, BigInt(Math.round(quote.stake * 10 ** DECIMALS)), DECIMALS),
    new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [{ pubkey: owner, isSigner: true, isWritable: false }], data: Buffer.from(quote.memo, "utf8") }),
  );
  onStep("Confirm in your wallet");
  const signed = await wallet.signTransaction(tx);
  onStep("Sending your stake");
  const sig = await connection.sendRawTransaction(signed.serialize());
  await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  onStep("Checking the payment");
  for (let i = 0; ; i++) {
    try { return await api.combos.pay(quote.id, sig); } catch (e) {
      if (i >= 4 || !/not confirmed/i.test((e as Error).message)) throw e;
      await sleep(2000);
    }
  }
}
