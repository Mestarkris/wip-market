import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { Layers, X } from "lucide-react";
import { useSlip } from "../lib/slip";
import { useOnchainMarkets, useWallet } from "../lib/hooks";
import { errorText, marketState, placeLegs, quoteBuy } from "../lib/pm";
import { pct, usd } from "../lib/format";
import { Feedback } from "./TradePanel";

/**
 * Story Slip: legs from different storylines, placed with ONE wallet approval (one signed transaction per leg,
 * because each pm-AMM swap needs the full per-transaction compute budget). Each leg pays out on its own.
 */
export function SlipDrawer() {
  const { legs, open, setOpen, update, remove, clear } = useSlip();
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const qc = useQueryClient();
  const onchain = useOnchainMarkets(legs.map((l) => l.marketPda));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);

  const quotes = legs.map((l) => {
    const a = onchain.data?.get(l.marketPda);
    return a && !marketState(a).resolved ? quoteBuy(a, l.side, l.usdc) : null;
  });
  const stake = legs.reduce((s, l) => s + (l.usdc || 0), 0);
  const maxPayout = quotes.reduce((s, q) => s + (q?.payoutIfWin ?? 0), 0);
  const allWinOdds = legs.reduce((p, l) => {
    const a = onchain.data?.get(l.marketPda);
    if (!a) return p;
    const y = marketState(a).yesPrice;
    return p * (l.side === "yes" ? y : 1 - y);
  }, 1);

  async function place() {
    if (!wallet) return setVisible(true);
    setBusy(true); setMsg(null);
    try {
      const sigs = await placeLegs(wallet, legs.map((l) => ({ marketPda: l.marketPda, side: l.side, usdc: l.usdc })));
      setMsg({ ok: true, text: `Slip placed: ${sigs.length} legs`, sig: sigs[sigs.length - 1] });
      clear();
      qc.invalidateQueries();
    } catch (e) { setMsg({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  }

  return (
    <>
      {(legs.length > 0 || open) && (
        <button onClick={() => setOpen(!open)} aria-expanded={open}
          className="fixed right-4 bottom-4 z-30 flex h-11 items-center gap-2 rounded-xl bg-panel-2 px-4 text-sm font-medium ring-1 ring-line-strong shadow-[0_8px_24px_rgba(0,0,0,0.4)] transition-colors duration-150 hover:bg-[#2a2a2c] sm:right-6 sm:bottom-6">
          <Layers size={16} strokeWidth={1.5} aria-hidden /> Story Slip
          <span className="tnum rounded-md bg-accent px-1.5 font-mono text-xs leading-5 text-accent-ink">{legs.length}</span>
        </button>
      )}
      {open && (
        <aside aria-label="Story Slip" className="rise fixed inset-x-0 bottom-0 z-40 max-h-[80vh] overflow-y-auto rounded-t-2xl border border-line-strong bg-panel p-5 shadow-[0_8px_24px_rgba(0,0,0,0.5)] sm:inset-x-auto sm:right-6 sm:bottom-20 sm:w-[400px] sm:rounded-2xl">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-medium">Story Slip</h2>
            <button onClick={() => setOpen(false)} className="grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors duration-150 hover:bg-panel-2 hover:text-ink" aria-label="Close slip"><X size={16} strokeWidth={1.5} /></button>
          </div>
          <p className="mt-1 text-sm text-ink-2">Up to 5 legs from different storylines. One approval places them all, and each leg pays out on its own.</p>
          {legs.length === 0 ? <p className="mt-6 text-center text-sm text-muted">Add markets with “Add to slip” on any market page</p> : (
            <ul className="mt-4 space-y-3">
              {legs.map((l, i) => (
                <li key={l.marketId} className="rounded-xl bg-panel-2 p-4">
                  <div className="flex justify-between gap-2">
                    <p className="text-sm">{l.question}</p>
                    <button onClick={() => remove(l.marketId)} className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted transition-colors duration-150 hover:text-no" aria-label="Remove leg"><X size={16} strokeWidth={1.5} /></button>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    {(["yes", "no"] as const).map((s) => (
                      <button key={s} onClick={() => update(l.marketId, { side: s })} className={`h-8 rounded-lg px-3 text-sm font-medium transition-colors duration-150 ${l.side === s ? (s === "yes" ? "bg-yes/15 text-yes" : "bg-no/15 text-no") : "text-muted hover:text-ink"}`}>{s.toUpperCase()}</button>
                    ))}
                    <input type="number" min={1} value={l.usdc} onChange={(e) => update(l.marketId, { usdc: Number(e.target.value) })} aria-label="Stake"
                      className="tnum ml-auto h-8 w-24 rounded-lg border border-line bg-panel px-2 text-right font-mono text-sm" />
                  </div>
                  {quotes[i] && <p className="tnum mt-2 text-right font-mono text-xs text-muted">pays {usd(quotes[i]!.payoutIfWin)} if {l.side.toUpperCase()}</p>}
                </li>
              ))}
            </ul>
          )}
          {legs.length > 0 && (
            <div className="tnum mt-4 space-y-2 rounded-xl border border-line p-4 text-sm">
              <div className="flex justify-between"><span className="text-muted">Total stake</span><span className="font-mono">{usd(stake)}</span></div>
              <div className="flex justify-between"><span className="text-muted">If every leg wins</span><span className="font-mono text-yes">{usd(maxPayout)}</span></div>
              <div className="flex justify-between"><span className="text-muted">Chance all legs win</span><span className="font-mono">{pct(allWinOdds)}</span></div>
            </div>
          )}
          {legs.length > 0 && <button disabled={busy} onClick={place} className="mt-4 h-12 w-full rounded-xl bg-accent font-medium text-accent-ink transition-colors duration-150 hover:bg-[#f7c457] active:scale-[0.98] disabled:opacity-50">{busy ? "Confirm in wallet…" : wallet ? `Place ${legs.length} legs · ${usd(stake)}` : "Connect wallet"}</button>}
          <div className="mt-2"><Feedback msg={msg} /></div>
        </aside>
      )}
    </>
  );
}
