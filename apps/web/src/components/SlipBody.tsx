import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { Check, Link2, X } from "lucide-react";
import { encodeSlip, MAX_LEGS, slippageFor, useSlip, type SlipMode } from "../lib/slip";
import { useBalances, useOnchainMarkets, useWallet } from "../lib/hooks";
import { errorText, marketState, placeLegs, quoteBuy } from "../lib/pm";
import { comboOdds, fmtX, multiplier, placeCombo } from "../lib/combo";
import { USDC_MINT } from "../lib/config";
import { pct, usd } from "../lib/format";
import { Feedback } from "./TradePanel";

const PRESETS = [5, 10, 25];
const MAX_PAYOUT = 250;

const STEPS = [
  "Tap the odds on any story to add a pick",
  "Add picks from other stories and the multipliers multiply",
  "Win and the payout lands in your wallet, no claim needed",
];
const MIN_ODDS = 1.1;

function Presets({ value, onPick }: { value: number; onPick: (v: number) => void }) {
  return (
    <div className="flex items-center gap-1">
      {PRESETS.map((v) => (
        <button key={v} onClick={() => onPick(v)}
          className={`tnum h-7 flex-1 rounded-md font-mono text-xs transition-colors duration-150 ${value === v ? "bg-panel-2 text-ink ring-1 ring-line-strong" : "text-muted hover:text-ink"}`}>${v}</button>
      ))}
    </div>
  );
}

function StakeInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <label className="flex items-center gap-1 text-muted">
      <span className="font-mono text-xs">$</span>
      <input type="number" min={1} value={value || ""} onChange={(e) => onChange(Number(e.target.value))} aria-label={label}
        className="tnum h-8 w-20 rounded-lg border border-line bg-panel px-2 text-right font-mono text-sm text-ink outline-none focus:border-accent" />
    </label>
  );
}

/** The slip: picks from different stories, placed as one combo (house odds, auto-paid) or as single pm-AMM trades. */
export function SlipBody({ onClose }: { onClose?: () => void }) {
  const { legs, update, remove, clear, acceptChanges, setAcceptChanges, mode, setMode, comboStake, setComboStake } = useSlip();
  const wallet = useWallet();
  const balances = useBalances();
  const { setVisible } = useWalletModal();
  const qc = useQueryClient();
  const onchain = useOnchainMarkets(legs.map((l) => l.marketPda));
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);

  const rows = legs.map((l) => {
    const a = onchain.data?.get(l.marketPda);
    const st = a ? marketState(a) : null;
    const yes = st ? st.yesPrice : l.price;
    const price = yes == null ? null : l.side === "yes" ? yes : 1 - yes;
    return { l, price, quote: a && st && !st.resolved ? quoteBuy(a, l.side, l.usdc || 0) : null };
  });
  // pm-AMM trades are only possible when every pick has an on-chain market; house questions always go as a bet
  const chainOnly = legs.length > 0 && legs.every((l) => l.marketPda);
  const combo = mode === "combo" || !chainOnly;
  const canCombo = legs.length >= 1;
  const many = legs.length > 1;
  const prices = rows.map((r) => r.price ?? 0.5);
  const odds = comboOdds(prices);
  const comboPayout = comboStake * odds;
  const overCap = comboPayout > MAX_PAYOUT;
  const tooSafe = odds < MIN_ODDS;
  const singlesStake = legs.reduce((s, l) => s + (l.usdc || 0), 0);
  const singlesPayout = rows.reduce((s, r) => s + (r.quote?.payoutIfWin ?? 0), 0);
  const allWin = prices.reduce((p, x) => p * x, 1);
  const stake = combo ? comboStake : singlesStake;
  const cash = balances.data?.get(USDC_MINT) ?? 0;
  const short = !!wallet && balances.isSuccess && stake > cash;

  async function place() {
    if (!wallet) return setVisible(true);
    setMsg(null);
    try {
      if (combo) {
        const c = await placeCombo(wallet, comboStake, legs.map((l) => ({ market_id: l.marketId, side: l.side })), setBusy);
        setMsg({ ok: true, text: `Bet #${c.id} is on: ${usd(c.potential_payout)} if ${c.legs.length > 1 ? `all ${c.legs.length} picks win` : "it wins"}`, sig: c.deposit_sig ?? undefined });
      } else {
        setBusy("Confirm in your wallet");
        const sigs = await placeLegs(wallet, legs.map((l) => ({ marketPda: l.marketPda, side: l.side, usdc: l.usdc })), slippageFor(acceptChanges));
        setMsg({ ok: true, text: `Placed ${sigs.length} pick${sigs.length === 1 ? "" : "s"}`, sig: sigs[sigs.length - 1] });
      }
      clear();
      qc.invalidateQueries();
    } catch (e) { setMsg({ ok: false, text: errorText(e) }); } finally { setBusy(""); }
  }

  async function share() {
    const url = `${location.origin}${import.meta.env.BASE_URL}?slip=${encodeSlip(legs)}`;
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setMsg({ ok: true, text: url }); }
  }

  const label = busy || (!wallet ? "Connect wallet to place"
    : combo ? `Place bet · ${usd(comboStake)} to win ${usd(comboPayout)}`
      : `Place ${legs.length} pick${legs.length === 1 ? "" : "s"} · ${usd(singlesStake)}`);
  const blocked = !!busy || (!!wallet && ((combo && (!canCombo || overCap || tooSafe || comboStake < 1)) || short));

  return (
    <div>
      <div className="flex h-8 items-center gap-2">
        <h2 className="font-medium">Slip</h2>
        <span className="tnum font-mono text-xs text-muted">{legs.length}/{MAX_LEGS}</span>
        {legs.length > 0 && <button onClick={clear} className="ml-auto text-sm text-muted transition-colors duration-150 hover:text-ink">Clear</button>}
        {onClose && (
          <button onClick={onClose} className={`grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors duration-150 hover:bg-panel-2 hover:text-ink ${legs.length ? "" : "ml-auto"}`} aria-label="Close slip">
            <X size={16} strokeWidth={1.5} />
          </button>
        )}
      </div>

      {chainOnly && (
        <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-sunk p-1" role="tablist" aria-label="Slip type">
          {(["combo", "singles"] as SlipMode[]).map((m) => (
            <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
              className={`h-8 rounded-md text-sm transition-colors duration-150 ${mode === m ? "bg-panel-2 text-ink ring-1 ring-line-strong" : "text-ink-2 hover:text-ink"}`}>
              {m === "combo" ? "House bet" : "Trade on pm-AMM"}
            </button>
          ))}
        </div>
      )}

      {legs.length === 0 ? (
        <ol className="mt-4 space-y-3 rounded-xl bg-sunk p-4">
          {STEPS.map((t, i) => (
            <li key={t} className="grid grid-cols-[20px_1fr] gap-2 text-sm text-ink-2">
              <span className="tnum font-mono text-xs leading-5 text-muted">0{i + 1}</span>{t}
            </li>
          ))}
        </ol>
      ) : (
        <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line">
          {rows.map(({ l, price, quote }) => (
            <li key={l.marketId} className="bg-panel-2/40 p-4">
              <div className="flex items-start gap-2">
                <p className="text-sm leading-snug">{l.question}</p>
                <button onClick={() => remove(l.marketId)} className="ml-auto grid h-6 w-6 shrink-0 place-items-center rounded-md text-muted transition-colors duration-150 hover:text-no" aria-label="Remove pick">
                  <X size={16} strokeWidth={1.5} />
                </button>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <span className={`font-mono text-xs ${l.side === "yes" ? "text-yes" : "text-no"}`}>{l.side === "yes" ? "Yes" : "No"}</span>
                {price != null && <span className="tnum font-mono text-xs text-ink">{fmtX(multiplier(price))}</span>}
                {!combo && <span className="ml-auto"><StakeInput value={l.usdc} onChange={(v) => update(l.marketId, { usdc: v })} label="Stake in test USDC" /></span>}
              </div>
              {!combo && (
                <div className="mt-2 flex items-center gap-2">
                  <div className="flex-1"><Presets value={l.usdc} onPick={(v) => update(l.marketId, { usdc: v })} /></div>
                  {quote && <span className="tnum font-mono text-xs text-muted">pays {usd(quote.payoutIfWin)}</span>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {legs.length > 0 && (
        <>
          {combo ? (
            <div className="mt-4 rounded-xl bg-sunk p-4">
              {canCombo ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-ink-2">{many ? `Combined odds · ${legs.length} picks` : "Odds"}</span>
                    <span className="tnum font-mono text-lg text-accent">{fmtX(odds)}</span>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <div className="flex-1"><Presets value={comboStake} onPick={setComboStake} /></div>
                    <StakeInput value={comboStake} onChange={setComboStake} label="Combo stake in test USDC" />
                  </div>
                  <dl className="tnum mt-4 space-y-2 text-sm">
                    <div className="flex justify-between"><dt className="text-ink-2">{many ? "Pays if every pick wins" : "Pays if it wins"}</dt><dd className={`font-mono ${overCap ? "text-no" : "text-yes"}`}>{usd(comboPayout)}</dd></div>
                    <div className="flex justify-between"><dt className="text-ink-2">{many ? "Chance all win" : "Chance it wins"}</dt><dd className="font-mono text-ink-2">{pct(allWin)}</dd></div>
                  </dl>
                  {tooSafe && <p className="mt-2 text-xs text-no">These odds pay less than {fmtX(MIN_ODDS)}. Add a pick from another story or take the other side</p>}
                  {overCap && <p className="mt-2 text-xs text-no">Max payout is {usd(MAX_PAYOUT)}. Lower the stake to {usd(Math.floor((MAX_PAYOUT / odds) * 100) / 100)}</p>}
                  <p className="mt-3 text-xs text-muted">Odds lock when you place{many ? ". Add more picks to grow the multiplier" : ""}. The house pays winners automatically in test USDC</p>
                </>
              ) : null}
            </div>
          ) : (
            <>
              <dl className="tnum mt-4 space-y-2 text-sm">
                <div className="flex justify-between"><dt className="text-ink-2">Total stake</dt><dd className="font-mono">{usd(singlesStake)}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-2">If every pick wins</dt><dd className="font-mono text-yes">{usd(singlesPayout)}</dd></div>
              </dl>
              <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm text-ink-2">
                <input type="checkbox" checked={acceptChanges} onChange={(e) => setAcceptChanges(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />
                Accept price changes up to 3%
              </label>
              <p className="mt-2 text-xs text-muted">Each single trades on pm-AMM and pays out on its own. Claim winnings on the market page</p>
            </>
          )}
          {short && <p className="mt-3 text-xs text-no">Your wallet has {usd(cash)}. Get test USDC from the button at the top</p>}
          <div className="mt-4 grid grid-cols-[1fr_auto] gap-2">
            <button disabled={blocked} onClick={place}
              className="h-12 rounded-xl bg-accent px-3 font-medium text-accent-ink transition-colors duration-150 hover:bg-[#f7c457] active:scale-[0.98] disabled:opacity-50">
              {label}
            </button>
            <button onClick={share} title="Copy a link that opens this slip"
              className="flex h-12 items-center gap-2 rounded-xl px-4 text-sm ring-1 ring-line transition-colors duration-150 hover:bg-panel-2">
              {copied ? <Check size={16} strokeWidth={1.5} aria-hidden /> : <Link2 size={16} strokeWidth={1.5} aria-hidden />}
              <span className="sr-only sm:not-sr-only">{copied ? "Copied" : "Share"}</span>
            </button>
          </div>
        </>
      )}
      {msg && <div className="mt-3 break-all"><Feedback msg={msg} /></div>}
    </div>
  );
}
