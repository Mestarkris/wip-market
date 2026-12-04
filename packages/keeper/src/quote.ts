/**
 * Exact buy quotes by simulating the swap on-chain.
 * pm-AMM accrues time-decayed liquidity inside the swap, so off-chain math over-promises on idle markets
 * (the docs warn about this). We simulate with minOutput=0, read the buyer's post-swap token balance,
 * and derive a safe minOutput from the real result.
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const web3 = require("@solana/web3.js");
const spl = require("@solana/spl-token");

export async function buildBuyTx(client: any, connection: any, owner: any, market: any, side: "yes" | "no", amountMicro: number, minOutput: number) {
  const tx = new web3.Transaction();
  tx.add(web3.ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }));
  for (const mint of [client.yesMint(market), client.noMint(market)]) {
    tx.add(spl.createAssociatedTokenAccountIdempotentInstruction(owner, spl.getAssociatedTokenAddressSync(mint, owner), owner, mint));
  }
  tx.add(await client.ix.swap({ signer: owner, market, direction: side === "yes" ? "usdcToYes" : "usdcToNo", amountIn: amountMicro, minOutput }));
  tx.feePayer = owner;
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
  return tx;
}

/** Returns the exact number of outcome tokens (micro units) the buy would mint right now. */
export async function simulateBuy(client: any, connection: any, owner: any, market: any, side: "yes" | "no", amountMicro: number) {
  const mint = side === "yes" ? client.yesMint(market) : client.noMint(market);
  const ata = spl.getAssociatedTokenAddressSync(mint, owner);
  const pre = await connection.getTokenAccountBalance(ata).then((b: any) => Number(b.value.amount)).catch(() => 0);
  const tx = await buildBuyTx(client, connection, owner, market, side, amountMicro, 0);
  const vtx = new web3.VersionedTransaction(tx.compileMessage());
  const sim = await connection.simulateTransaction(vtx, { sigVerify: false, replaceRecentBlockhash: true, accounts: { encoding: "base64", addresses: [ata.toBase58()] } });
  if (sim.value.err) throw new Error(`simulation failed: ${JSON.stringify(sim.value.err)}`);
  const data = Buffer.from(sim.value.accounts[0].data[0], "base64");
  return Number(data.readBigUInt64LE(64)) - pre;
}
