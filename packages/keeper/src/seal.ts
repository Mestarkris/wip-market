/**
 * Seals question recipes on Solana: the engine hashes each new question's rules, sources and deadline, and the
 * keeper writes those hashes into a memo. Once sealed, anyone can re-hash the recipe and compare it with the chain,
 * so nobody (the house included) can change how an open question settles.
 */
import { createRequire } from "node:module";
import { MEMO_PROGRAM } from "./payouts.ts";
const require = createRequire(import.meta.url);
const web3 = require("@solana/web3.js");

type Api = <T>(path: string, init?: RequestInit) => Promise<T>;

export async function sealRecipes(api: Api, connection: any, kp: any, log: (...a: unknown[]) => void) {
  for (let round = 0; round < 4; round++) {               // up to 20 questions per tick
    const todo = await api<{ memo: string; market_ids: number[] }>("/keeper/to-seal");
    if (!todo.memo) return;
    const tx = new web3.Transaction().add(
      new web3.TransactionInstruction({ programId: MEMO_PROGRAM, keys: [{ pubkey: kp.publicKey, isSigner: true, isWritable: false }], data: Buffer.from(todo.memo, "utf8") }),
    );
    const sig = await web3.sendAndConfirmTransaction(connection, tx, [kp], { commitment: "confirmed" });
    await api("/keeper/sealed", { method: "POST", body: JSON.stringify({ market_ids: todo.market_ids, signature: sig }) });
    log(`sealed ${todo.market_ids.length} options ${sig}`);
  }
}
