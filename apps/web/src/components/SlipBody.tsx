import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { Check, Link2, X } from "lucide-react";
import { encodeSlip, MAX_LEGS, slippageFor, useSlip } from "../lib/slip";
import { useOnchainMarkets, useWallet } from "../lib/hooks";
import { errorText, marketState, placeLegs, quoteBuy } from "../lib/pm";
import { cents, pct, usd } from "../lib/format";
import { Feedback } from "./TradePanel";

const PRESETS = [5, 10, 25];

const STEPS = [
  "Tap Yes or No on any question to add it here",
  "Pick up to 5 questions from different stories",
  "One wallet approval places them all, and each pays out on its own",
];

/** The Story Slip: picks from different storylines, placed with one wallet approval. */
export function SlipBody({ onClose }: { onClose?: () => void }) {
  const { legs, update, remove, clear, acceptChanges, setAcceptChanges } = useSlip();
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const qc = useQueryClient();
  const onchain = useOnchainMarkets(legs.map((l) => l.marketPda));
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);

  const rows = legs.map((l) => {
    const a = onchain.data?.get(l.marketPda);
    const st = a ? marketState(a) : null;
    const price = st ? (l.side === "yes" ? st.yesPrice : 1 - st.yesPrice) : null;
    return { l, price, quote: a && st && !st.resolved ? quoteBuy(a, l.side, l.usdc || 0) : null };
  });
  const stake = legs.reduce((s, l) => s + (l.usdc || 0), 0);
  const maxPayout = rows.reduce((s, r) => s + (r.quote?.payoutIfWin ?? 0), 0);
  const allWin = rows.reduce((p, r) => p * (r.price ?? 1), 1);

  async function place() {
    if (!wallet) return setVisible(true);
    setBusy(true); setMsg(null);
    try {
      const sigs = await placeLegs(wallet, legs.map((l) => ({ marketPda: l.marketPda, side: l.side, usdc: l.usdc })), slippageFor(acceptChanges));
      setMsg({ ok: true, text: `Placed ${sigs.length} pick${sigs.length === 1 ? "" : "s"}`, sig: sigs[sigs.length - 1] });
      clear();
      qc.invalidateQueries();
    } catch (e) { setMsg({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  }

  async function share() {
    const url = `${location.origin}${import.meta.env.BASE_URL}?slip=${encodeSlip(legs)}`;
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setMsg({ ok: true, text: url }); }
  }

  return (
    <div>
      <div className="flex h-8 items-center gap-2">
        <h2 className="font-medium">Story Slip</h2>
        <span className="tnum font-mono text-xs text-muted">{legs.length}/{MAX_LEGS}</span>
        {legs.length > 0 && <button onClick={clear} className="ml-auto text-sm text-muted transition-colors duration-150 hover:text-ink">Clear</button>}
        {onClose && (
          <button onClick={onClose} className={`grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors duration-150 hover:bg-panel-2 hover:text-ink ${legs.length ? "" : "ml-auto"}`} aria-label="Close slip">
            <X size={16} strokeWidth={1.5} />
          </button>
        )}
      </div>

      {legs.length === 0 ? (
        <ol className="mt-4 space-y-3 rounded-xl bg-sunk p-4">
          {STEPS.map((t, i) => (
            <li key={t} className="grid grid-cols-[20px_1fr] gap-2 text-sm text-ink-2">
              <span className="tnum font-mono text-xs leading-5 text-muted">0{i + 1}</span>{t}
            </li>
          ))}
        </ol>
      ) : (
        <ul className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line">
          {rows.map(({ l, price, quote }) => (
            <li key={l.marketId} className="bg-panel-2/40 p-4">
              <div className="flex items-start gap-2">
                <p className="text-sm leading-snug">{l.question}</p>
                <button onClick={() => remove(l.marketId)} className="ml-auto grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted transition-colors duration-150 hover:text-no" aria-label="Remove pick">
                  <X size={16} strokeWidth={1.5} />
                </button>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <span className={`font-mono text-xs ${l.side === "yes" ? "text-yes" : "text-no"}`}>{l.side === "yes" ? "Yes" : "No"}{price != null && ` ${cents(price)}`}</span>
                <label className="ml-auto flex items-center gap-1 text-muted">
                  <span className="font-mono text-xs">$</span>
                  <input type="number" min={1} value={l.usdc} onChange={(e) => update(l.marketId, { usdc: Number(e.target.value) })} aria-label="Stake in test USDC"
                    className="tnum h-8 w-20 rounded-lg border border-line bg-panel px-2 text-right font-mono text-sm text-ink outline-none focus:border-accent" />
                </label>
              </div>
              <div className="mt-2 flex items-center gap-1">
                {PRESETS.map((v) => (
                  <button key={v} onClick={() => update(l.marketId, { usdc: v })}
                    className={`tnum h-6 flex-1 rounded-md font-mono text-xs transition-colors duration-150 ${l.usdc === v ? "bg-panel-2 text-ink ring-1 ring-line-strong" : "text-muted hover:text-ink"}`}>${v}</button>
                ))}
                {quote && <span className="tnum ml-2 font-mono text-xs text-muted">pays {usd(quote.payoutIfWin)}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}

      {legs.length > 0 && (
        <>
          <dl className="tnum mt-4 space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-ink-2">Total stake</dt><dd className="font-mono">{usd(stake)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-2">If every pick wins</dt><dd className="font-mono text-yes">{usd(maxPayout)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-2">Chance all win</dt><dd className="font-mono text-ink-2">{pct(allWin)}</dd></div>
          </dl>
          <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm text-ink-2">
            <input type="checkbox" checked={acceptChanges} onChange={(e) => setAcceptChanges(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />
            Accept price changes up to 3%
          </label>
          <div className="mt-4 grid grid-cols-[1fr_auto] gap-2">
            <button disabled={busy} onClick={place}
              className="h-12 rounded-xl bg-accent font-medium text-accent-ink transition-colors duration-150 hover:bg-[#f7c457] active:scale-[0.98] disabled:opacity-50">
              {busy ? "Confirm in your wallet" : wallet ? `Place ${legs.length} pick${legs.length === 1 ? "" : "s"} · ${usd(stake)}` : "Connect wallet to place"}
            </button>
            <button onClick={share} title="Copy a link that opens this slip"
              className="flex h-12 items-center gap-2 rounded-xl px-4 text-sm ring-1 ring-line transition-colors duration-150 hover:bg-panel-2">
              {copied ? <Check size={16} strokeWidth={1.5} aria-hidden /> : <Link2 size={16} strokeWidth={1.5} aria-hidden />}
              {copied ? "Copied" : "Share"}
            </button>
          </div>
        </>
      )}
      {msg && <div className="mt-3 break-all"><Feedback msg={msg} /></div>}
    </div>
  );
}
