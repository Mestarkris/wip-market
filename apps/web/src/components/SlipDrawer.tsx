import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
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
      <button onClick={() => setOpen(!open)} className="fixed bottom-4 right-4 z-30 rounded-full bg-accent px-5 py-3 font-semibold text-black shadow-lg">
        Slip {legs.length > 0 && <span className="ml-1 rounded-full bg-black/80 px-2 text-accent">{legs.length}</span>}
      </button>
      {open && (
        <aside aria-label="Story Slip" className="fixed inset-x-0 bottom-0 z-40 max-h-[80vh] overflow-y-auto rounded-t-2xl border border-line bg-panel p-4 shadow-2xl sm:inset-x-auto sm:right-4 sm:bottom-20 sm:w-[400px] sm:rounded-2xl">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Story Slip</h2>
            <button onClick={() => setOpen(false)} className="text-muted hover:text-ink" aria-label="Close slip">✕</button>
          </div>
          <p className="mt-1 text-xs text-muted">Up to 5 legs from different storylines. One approval places them all, and each leg pays out on its own.</p>
          {legs.length === 0 ? <p className="mt-6 text-center text-sm text-muted">Add markets with “+ Slip”.</p> : (
            <ul className="mt-4 space-y-3">
              {legs.map((l, i) => (
                <li key={l.marketId} className="rounded-xl bg-panel-2 p-3">
                  <div className="flex justify-between gap-2">
                    <p className="text-sm">{l.question}</p>
                    <button onClick={() => remove(l.marketId)} className="text-muted hover:text-no" aria-label="Remove leg">✕</button>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    {(["yes", "no"] as const).map((s) => (
                      <button key={s} onClick={() => update(l.marketId, { side: s })} className={`rounded-lg px-3 py-1 text-sm font-semibold ${l.side === s ? (s === "yes" ? "bg-yes/20 text-yes" : "bg-no/20 text-no") : "text-muted"}`}>{s.toUpperCase()}</button>
                    ))}
                    <input type="number" min={1} value={l.usdc} onChange={(e) => update(l.marketId, { usdc: Number(e.target.value) })} aria-label="Stake"
                      className="ml-auto w-24 rounded-lg border border-line bg-panel px-2 py-1 text-right" />
                  </div>
                  {quotes[i] && <p className="mt-1 text-right text-xs text-muted">pays {usd(quotes[i]!.payoutIfWin)} if {l.side.toUpperCase()}</p>}
                </li>
              ))}
            </ul>
          )}
          {legs.length > 0 && (
            <div className="mt-4 space-y-1 rounded-xl border border-line p-3 text-sm">
              <div className="flex justify-between"><span className="text-muted">Total stake</span><b>{usd(stake)}</b></div>
              <div className="flex justify-between"><span className="text-muted">If every leg wins</span><b className="text-yes">≈ {usd(maxPayout)}</b></div>
              <div className="flex justify-between"><span className="text-muted">Chance all legs win</span><span>{pct(allWinOdds)}</span></div>
            </div>
          )}
          {legs.length > 0 && <button disabled={busy} onClick={place} className="mt-4 w-full rounded-xl bg-accent py-3 font-semibold text-black disabled:opacity-50">{busy ? "Confirm in wallet…" : wallet ? `Place ${legs.length} legs · ${usd(stake)}` : "Connect wallet"}</button>}
          <div className="mt-2"><Feedback msg={msg} /></div>
        </aside>
      )}
    </>
  );
}
