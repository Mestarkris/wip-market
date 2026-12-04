// Thin wrapper around @pm-amm/sdk (loaded via CJS build — see SDK "Node ESM caveat").
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const sdk = require("@pm-amm/sdk");
const web3 = require("@solana/web3.js");
const anchor = require("@anchor-lang/core");

export const PROGRAM_ID = new web3.PublicKey(process.env.PM_AMM_PROGRAM_ID ?? "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
export const USDC_MINT = new web3.PublicKey(process.env.USDC_MINT ?? "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
export const RPC_URL = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";

export function loadKeypair(path = process.env.KEEPER_KEYPAIR ?? "../../.keys/keeper.json") {
  return web3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path, "utf8"))));
}

export function signerClient() {
  const kp = loadKeypair();
  const connection = new web3.Connection(RPC_URL, "confirmed");
  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(kp), { commitment: "confirmed" });
  return { client: sdk.PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT), connection, kp };
}

export function marketView(pubkey: string, a: any) {
  const now = Date.now() / 1000;
  const end = a.endTs.toNumber();
  const x = sdk.i80f48ToNumber(a.reserveYes), y = sdk.i80f48ToNumber(a.reserveNo);
  const lEff = sdk.i80f48ToNumber(a.lZero) * Math.sqrt(Math.max(end - now, 1));
  const price = a.resolved ? (a.winningSide === 1 ? 1 : a.winningSide === 2 ? 0 : 0.5) : sdk.priceFromReserves(x, y, lEff);
  return {
    pubkey, name: Buffer.from(a.name).toString("utf8").replace(/\0+$/, ""),
    yesPrice: price, endTs: end, resolved: a.resolved, winningSide: a.winningSide,
    authority: a.authority.toBase58(),
  };
}

export { sdk, web3 };
