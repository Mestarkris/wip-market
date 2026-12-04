// Dev helper: buy YES/NO on a market with the keeper wallet. Usage: tsx src/trade.ts <marketPda> <yes|no> <usdc>
import { signerClient, marketView, sdk, web3 } from "./pm.ts";
const [pda, side, usdc] = process.argv.slice(2);
const { client } = signerClient();
const market = new web3.PublicKey(pda);
const before = marketView(pda, await client.fetchMarket(market));
const amountIn = Math.round(Number(usdc) * 1e6);
const sig = await client.send.swap(market, side === "no" ? "usdcToNo" : "usdcToYes", amountIn, 0);
const after = marketView(pda, await client.fetchMarket(market));
console.log({ sig, before: before.yesPrice, after: after.yesPrice });
