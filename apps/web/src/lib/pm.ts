/** Browser-side pm-AMM access: pricing, quotes, positions, trades. All money logic lives on-chain in pm-AMM. */
import { AnchorProvider, type Wallet } from "@anchor-lang/core";
import { PmAmmClient, estimateSwapOutput, i80f48ToNumber, priceFromReserves, mapAnchorError } from "@pm-amm/sdk";
import { ComputeBudgetProgram, Connection, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PROGRAM_ID, RPC_URL, USDC_MINT } from "./config";

export const connection = new Connection(RPC_URL, "confirmed");
const programId = new PublicKey(PROGRAM_ID);
const usdcMint = new PublicKey(USDC_MINT);
export const readClient = PmAmmClient.readOnly(connection, programId, usdcMint);
export const SWAP_FEE = 0.02;
export const SLIPPAGE = 0.03;

export function signerClient(wallet: Wallet) {
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
  return { client: PmAmmClient.fromProvider(provider, programId, usdcMint), provider };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type MarketAcct = any;

export function marketState(a: MarketAcct) {
  const end = a.endTs.toNumber();
  const x = i80f48ToNumber(a.reserveYes), y = i80f48ToNumber(a.reserveNo);
  const lEff = i80f48ToNumber(a.lZero) * Math.sqrt(Math.max(end - Date.now() / 1000, 1));
  const yesPrice = a.resolved ? (a.winningSide === 1 ? 1 : a.winningSide === 2 ? 0 : 0.5) : priceFromReserves(x, y, lEff);
  return { x, y, lEff, yesPrice, endTs: end, resolved: a.resolved as boolean, winningSide: a.winningSide as number,
    yesMint: a.yesMint as PublicKey, noMint: a.noMint as PublicKey };
}

/** Quote a USDC -> YES/NO buy. Amounts in USDC (human). The 2% fee comes off the input. */
export function quoteBuy(a: MarketAcct, side: "yes" | "no", usdc: number) {
  const s = marketState(a);
  const inMicro = usdc * 1e6 * (1 - SWAP_FEE);
  const r = estimateSwapOutput(s.x, s.y, s.lEff, inMicro, side);
  const shares = r.output / 1e6;
  const priceAfterYes = side === "yes" ? r.priceAfter : 1 - r.priceAfter;
  return { shares, payoutIfWin: shares, avgPrice: shares > 0 ? usdc / shares : 0, priceAfterYes,
    priceImpact: r.priceImpact, minOutMicro: Math.floor(r.output * (1 - SLIPPAGE)) };
}

export async function fetchMarkets(pubkeys: string[]) {
  if (!pubkeys.length) return new Map<string, MarketAcct>();
  const accts = await readClient.program.account.market.fetchMultiple(pubkeys.map((p) => new PublicKey(p)));
  return new Map(pubkeys.flatMap((p, i) => (accts[i] ? [[p, accts[i]] as const] : [])));
}

/** Map of mint -> UI balance for every SPL token the owner holds. */
export async function tokenBalances(owner: PublicKey) {
  const res = await connection.getParsedTokenAccountsByOwner(owner, { programId: new PublicKey("TokenkegQfeYyiNwAMkuT9TPgL3J9yR2Ep3Xh9qjYaE") });
  const out = new Map<string, number>();
  for (const { account } of res.value) {
    const info = account.data.parsed.info;
    out.set(info.mint, (out.get(info.mint) ?? 0) + Number(info.tokenAmount.uiAmount ?? 0));
  }
  return out;
}

export const usdcBalance = async (owner: PublicKey) => (await tokenBalances(owner)).get(USDC_MINT) ?? 0;

export type Leg = { marketPda: string; side: "yes" | "no"; usdc: number };

async function buyTx(client: PmAmmClient, owner: PublicKey, leg: Leg, minOutput: number, blockhash: string, lastValidBlockHeight: number) {
  const market = new PublicKey(leg.marketPda);
  const tx = new Transaction({ feePayer: owner, blockhash, lastValidBlockHeight });
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }));
  for (const mint of [client.yesMint(market), client.noMint(market)]) {
    tx.add(createAssociatedTokenAccountIdempotentInstruction(owner, getAssociatedTokenAddressSync(mint, owner), owner, mint));
  }
  tx.add(await client.ix.swap({ signer: owner, market, direction: leg.side === "yes" ? "usdcToYes" : "usdcToNo",
    amountIn: Math.round(leg.usdc * 1e6), minOutput }));
  return tx;
}

/**
 * Exact output of a buy right now, by simulating it on-chain. pm-AMM accrues time-decayed liquidity inside
 * the swap, so off-chain math over-promises on idle markets; minOutput must come from the real result.
 */
export async function simulateBuy(client: PmAmmClient, owner: PublicKey, leg: Leg) {
  const market = new PublicKey(leg.marketPda);
  const mint = leg.side === "yes" ? client.yesMint(market) : client.noMint(market);
  const ata = getAssociatedTokenAddressSync(mint, owner);
  const pre = await connection.getTokenAccountBalance(ata).then((b) => Number(b.value.amount)).catch(() => 0);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  const tx = await buyTx(client, owner, leg, 0, blockhash, lastValidBlockHeight);
  const sim = await connection.simulateTransaction(new VersionedTransaction(tx.compileMessage()),
    { sigVerify: false, replaceRecentBlockhash: true, accounts: { encoding: "base64", addresses: [ata.toBase58()] } });
  if (sim.value.err) throw new Error(`Trade would fail: ${JSON.stringify(sim.value.err)}`);
  const data = Buffer.from(sim.value.accounts![0]!.data[0], "base64");
  return Number(data.readBigUInt64LE(64)) - pre;
}

/** One transaction per leg (each swap needs most of a transaction's compute budget), all signed in ONE approval. */
export async function placeLegs(wallet: Wallet, legs: Leg[], slippage = SLIPPAGE) {
  const { client } = signerClient(wallet);
  const owner = wallet.publicKey;
  const mins = await Promise.all(legs.map(async (l) => Math.floor((await simulateBuy(client, owner, l)) * (1 - slippage))));
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  const txs = await Promise.all(legs.map((l, i) => buyTx(client, owner, l, mins[i], blockhash, lastValidBlockHeight)));
  const signed = await wallet.signAllTransactions(txs);
  const sigs: string[] = [];
  for (const tx of signed) {
    const sig = await connection.sendRawTransaction(tx.serialize());
    await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
    sigs.push(sig);
  }
  return sigs;
}

export async function sellShares(wallet: Wallet, marketPda: string, side: "yes" | "no", shares: number) {
  const { client } = signerClient(wallet);
  return client.send.swap(new PublicKey(marketPda), side === "yes" ? "yesToUsdc" : "noToUsdc", Math.floor(shares * 1e6), 0);
}

export async function claim(wallet: Wallet, marketPda: string) {
  const { client } = signerClient(wallet);
  return client.send.claimWinnings(new PublicKey(marketPda));
}

export function errorText(e: unknown) {
  const m = mapAnchorError(e);
  if (m) return `${m.name}${m.msg ? `: ${m.msg}` : ""}`;
  const msg = (e as Error)?.message ?? String(e);
  return msg.length > 220 ? msg.slice(0, 220) + "…" : msg;
}
