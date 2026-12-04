/**
 * Solana Actions (Blinks) server: every live market gets a shareable link that renders a bet card on X
 * and returns a ready-to-sign pm-AMM buy transaction.
 *   GET  /api/actions/market/:id                -> action metadata
 *   POST /api/actions/market/:id?side=yes&amount=10  body {account} -> {transaction, message}
 *   GET  /actions.json                          -> rules mapping
 */
import http from "node:http";
import { marketView, PROGRAM_ID, RPC_URL, USDC_MINT, sdk, web3 } from "./pm.ts";
import { buildBuyTx, simulateBuy } from "./quote.ts";

const ENGINE = process.env.ENGINE_URL ?? "http://127.0.0.1:8000";
const PUBLIC_URL = process.env.ACTIONS_PUBLIC_URL ?? "http://127.0.0.1:8787";
const WEB_URL = process.env.WEB_URL ?? "http://127.0.0.1:5173";
const PORT = Number(process.env.ACTIONS_PORT ?? "8787");
const DEVNET = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
const connection = new web3.Connection(RPC_URL, "confirmed");
const client = sdk.PmAmmClient.readOnly(connection, PROGRAM_ID, USDC_MINT);

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": "2.4",
  "X-Blockchain-Ids": DEVNET,
  "Content-Type": "application/json",
};

type EngineMarket = { id: number; question: string; rules_text: string; onchain_pubkey: string | null; status: string; close_time: string };

async function engineMarket(id: number): Promise<EngineMarket> {
  const r = await fetch(`${ENGINE}/markets/${id}`);
  if (!r.ok) throw new Error("market not found");
  return r.json() as Promise<EngineMarket>;
}

async function metadata(id: number) {
  const m = await engineMarket(id);
  const base = `${PUBLIC_URL}/api/actions/market/${id}`;
  const acct = m.onchain_pubkey ? await client.fetchMarket(new web3.PublicKey(m.onchain_pubkey)) : null;
  const p = acct ? marketView(m.onchain_pubkey!, acct).yesPrice : null;
  const closed = !acct || acct.resolved || acct.endTs.toNumber() <= Date.now() / 1000;
  return {
    type: "action",
    icon: `${WEB_URL}/favicon.svg`,
    title: m.question,
    description: `${p == null ? "" : `Market says ${Math.round(p * 100)}% YES. `}${m.rules_text} — WIP Market (devnet, test USDC)`,
    label: "Trade",
    disabled: closed,
    ...(closed ? { error: { message: "This market is closed." } } : {}),
    links: {
      actions: [
        { type: "transaction", label: "YES $5", href: `${base}?side=yes&amount=5` },
        { type: "transaction", label: "NO $5", href: `${base}?side=no&amount=5` },
        { type: "transaction", label: "Buy YES", href: `${base}?side=yes&amount={amount}`,
          parameters: [{ type: "number", name: "amount", label: "USDC amount", required: true, min: 1 }] },
      ],
    },
  };
}

async function buildTx(id: number, side: "yes" | "no", amount: number, account: string) {
  const m = await engineMarket(id);
  if (!m.onchain_pubkey || m.status !== "live") throw new Error("market is not live");
  const market = new web3.PublicKey(m.onchain_pubkey);
  const owner = new web3.PublicKey(account);
  const a = await client.fetchMarket(market);
  if (!a) throw new Error("market not on-chain");
  if (a.resolved || a.endTs.toNumber() <= Date.now() / 1000) throw new Error("This market is closed.");
  const amountMicro = Math.round(amount * 1e6);
  const out = await simulateBuy(client, connection, owner, market, side, amountMicro);
  const tx = await buildBuyTx(client, connection, owner, market, side, amountMicro, Math.floor(out * 0.97));
  const est = { output: out };
  return {
    type: "transaction",
    transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"),
    message: `Buying ${side.toUpperCase()} with $${amount} on “${m.question}”. If ${side.toUpperCase()} wins you get ~$${(est.output / 1e6).toFixed(2)}.`,
  };
}

function send(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, HEADERS);
  res.end(JSON.stringify(body));
}

export function startActionsServer() {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", PUBLIC_URL);
    try {
      if (req.method === "OPTIONS") return send(res, 200, {});
      if (url.pathname === "/actions.json") return send(res, 200, { rules: [{ pathPattern: "/api/actions/**", apiPath: "/api/actions/**" }] });
      const match = url.pathname.match(/^\/api\/actions\/market\/(\d+)$/);
      if (!match) return send(res, 404, { message: "not found" });
      const id = Number(match[1]);
      if (req.method === "GET") return send(res, 200, await metadata(id));
      if (req.method === "POST") {
        const side = url.searchParams.get("side") === "no" ? "no" : "yes";
        const amount = Number(url.searchParams.get("amount"));
        if (!(amount >= 1 && amount <= 10_000)) return send(res, 400, { message: "amount must be between 1 and 10000" });
        let raw = "";
        for await (const chunk of req) raw += chunk;
        const account = JSON.parse(raw || "{}").account;
        if (!account) return send(res, 400, { message: "missing account" });
        return send(res, 200, await buildTx(id, side, amount, account));
      }
      return send(res, 405, { message: "method not allowed" });
    } catch (e) {
      return send(res, 400, { message: String((e as Error).message ?? e) });
    }
  });
  server.listen(PORT, () => console.log(`blinks on ${PUBLIC_URL}/api/actions/market/:id`));
  return server;
}
