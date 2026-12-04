import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import type { MarketT } from "../lib/api";
import { claim, errorText, marketState, placeLegs, quoteBuy, sellShares, type MarketAcct } from "../lib/pm";
import { useBalances, useWallet } from "../lib/hooks";
import { explorerTx, USDC_MINT } from "../lib/config";
import { cents, pct, usd } from "../lib/format";
import { useSlip } from "../lib/slip";

const PRESETS = [5, 10, 25, 50];

export function TradePanel({ m, acct }: { m: MarketT; acct: MarketAcct | undefined }) {
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const qc = useQueryClient();
  const balances = useBalances();
  const addLeg = useSlip((s) => s.add);
  const [params] = useSearchParams();
  const [side, setSide] = useState<"yes" | "no">(params.get("side") === "no" ? "no" : "yes");
  const [amount, setAmount] = useState(10);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);

  if (!m.onchain_pubkey || !acct) return <p className="text-sm text-ink-2">Trading opens once this market is created on-chain</p>;
  const st = marketState(acct);
  const yesBal = balances.data?.get(st.yesMint.toBase58()) ?? 0;
  const noBal = balances.data?.get(st.noMint.toBase58()) ?? 0;
  const usdcBal = balances.data?.get(USDC_MINT) ?? 0;
  const expired = st.endTs <= Date.now() / 1000;
  const refresh = () => { qc.invalidateQueries({ queryKey: ["onchain"] }); qc.invalidateQueries({ queryKey: ["balances"] }); };

  async function run(fn: () => Promise<string | string[]>, okText: string) {
    setBusy(true); setMsg(null);
    try {
      const sig = await fn();
      setMsg({ ok: true, text: okText, sig: Array.isArray(sig) ? sig[sig.length - 1] : sig });
      refresh();
    } catch (e) { setMsg({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  }

  if (st.resolved) {
    const won = st.winningSide === 1 ? yesBal : noBal;
    return (
      <div className="space-y-3">
        <p className="text-sm">Resolved <span className={`font-mono ${st.winningSide === 1 ? "text-yes" : "text-no"}`}>{st.winningSide === 1 ? "YES" : "NO"}</span>. Each winning share pays $1.00.</p>
        {wallet && won > 0 && <button disabled={busy} onClick={() => run(() => claim(wallet, m.onchain_pubkey!), `Claimed ${usd(won)}`)} className="h-12 w-full rounded-xl bg-accent font-medium text-accent-ink transition-colors duration-150 hover:bg-[#f7c457] active:scale-[0.98] disabled:opacity-50">Claim {usd(won)}</button>}
        {wallet && won === 0 && <p className="text-sm text-muted">You have no winning shares in this market.</p>}
        <Feedback msg={msg} />
      </div>
    );
  }

  const q = quoteBuy(acct, side, amount || 0);
  const price = side === "yes" ? st.yesPrice : 1 - st.yesPrice;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Outcome">
        {(["yes", "no"] as const).map((s) => (
          <button key={s} role="radio" aria-checked={side === s} onClick={() => setSide(s)}
            className={`flex h-12 items-center justify-between rounded-xl px-4 font-medium ring-1 transition-colors duration-150 ${side === s ? (s === "yes" ? "bg-yes/15 text-yes ring-yes/40" : "bg-no/15 text-no ring-no/40") : "text-ink-2 ring-line hover:text-ink"}`}>
            {s === "yes" ? "Yes" : "No"} <span className="tnum font-mono text-sm">{cents(s === "yes" ? st.yesPrice : 1 - st.yesPrice)}</span>
          </button>
        ))}
      </div>
      <div>
        <label htmlFor="amt" className="text-sm text-ink-2">Amount in test USDC</label>
        <input id="amt" type="number" min={1} value={amount} onChange={(e) => setAmount(Number(e.target.value))}
          className="tnum mt-2 h-12 w-full rounded-xl border border-line bg-panel-2 px-4 font-mono text-lg outline-none transition-colors duration-150 focus:border-accent" />
        <div className="mt-2 flex gap-2">{PRESETS.map((v) => <button key={v} onClick={() => setAmount(v)} className={`tnum h-8 flex-1 rounded-lg font-mono text-sm transition-colors duration-150 ${amount === v ? "bg-panel-2 text-ink ring-1 ring-line-strong" : "text-ink-2 ring-1 ring-line hover:text-ink"}`}>${v}</button>)}</div>
      </div>
      <dl className="tnum space-y-2 rounded-xl bg-sunk p-4 text-sm">
        <div className="flex justify-between"><dt className="text-ink-2">Pays if {side === "yes" ? "yes" : "no"} wins</dt><dd className="font-mono text-ink">{usd(q.payoutIfWin)}</dd></div>
        <div className="flex justify-between"><dt className="text-ink-2">Price now, after your buy</dt><dd className="font-mono text-ink-2">{pct(price)} → {pct(side === "yes" ? q.priceAfterYes : 1 - q.priceAfterYes)}</dd></div>
        <div className="flex justify-between"><dt className="text-ink-2">Fee</dt><dd className="font-mono text-ink-2">2% to pm-AMM</dd></div>
      </dl>
      {expired ? <p className="text-sm text-ink-2">Trading closed. The result is being checked against the named source.</p> : !wallet ? (
        <button onClick={() => setVisible(true)} className="h-12 w-full rounded-xl bg-accent font-medium text-accent-ink transition-colors duration-150 hover:bg-[#f7c457] active:scale-[0.98]">Connect wallet to trade</button>
      ) : (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <button disabled={busy || amount <= 0 || amount > usdcBal}
            onClick={() => run(() => placeLegs(wallet, [{ marketPda: m.onchain_pubkey!, side, usdc: amount }]), `Bought ${q.shares.toFixed(2)} ${side.toUpperCase()} shares`)}
            className="h-12 rounded-xl bg-accent font-medium text-accent-ink transition-colors duration-150 hover:bg-[#f7c457] active:scale-[0.98] disabled:opacity-50">{busy ? "Confirm in your wallet" : amount > usdcBal ? "Not enough test USDC" : `Buy ${side === "yes" ? "yes" : "no"} for ${usd(amount || 0)}`}</button>
          <button disabled={busy} title="Add this pick to your Story Slip"
            onClick={() => { const err = addLeg({ marketId: m.id, marketPda: m.onchain_pubkey!, storyId: m.story_id, question: m.question, side, usdc: amount }); setMsg(err ? { ok: false, text: err } : { ok: true, text: "Added to your Story Slip" }); }}
            className="h-12 rounded-xl px-4 text-sm text-ink ring-1 ring-line transition-colors duration-150 hover:bg-panel-2">Add to slip</button>
        </div>
      )}
      {wallet && (yesBal > 0 || noBal > 0) && !expired && (
        <div className="tnum rounded-xl border border-line p-4 text-sm">
          <p className="text-ink-2">Your position, cash out any time at the live price</p>
          {([["yes", yesBal], ["no", noBal]] as const).filter(([, b]) => b > 0).map(([s, b]) => (
            <div key={s} className="mt-2 flex items-center justify-between">
              <span className="font-mono">{b.toFixed(2)} {s.toUpperCase()} · {usd(b * (s === "yes" ? st.yesPrice : 1 - st.yesPrice) * 0.98)}</span>
              <button disabled={busy} onClick={() => run(() => sellShares(wallet, m.onchain_pubkey!, s, b), `Cashed out ${s.toUpperCase()}`)} className="h-8 rounded-lg bg-panel-2 px-3 transition-colors duration-150 hover:text-accent">Cash out</button>
            </div>
          ))}
        </div>
      )}
      <Feedback msg={msg} />
    </div>
  );
}

export function Feedback({ msg }: { msg: { ok: boolean; text: string; sig?: string } | null }) {
  if (!msg) return null;
  return (
    <p role="status" className={`text-sm ${msg.ok ? "text-yes" : "text-no"}`}>
      {msg.text} {msg.sig && <a className="underline underline-offset-2" href={explorerTx(msg.sig)} target="_blank" rel="noreferrer">View on Explorer</a>}
    </p>
  );
}
