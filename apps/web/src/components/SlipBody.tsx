import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { AnimatePresence, animate, motion, useReducedMotion } from "motion/react";
import { Check, Link2, Ticket, X } from "lucide-react";
import { encodeSlip, MAX_LEGS, slippageFor, useSlip, type SlipMode } from "../lib/slip";
import { useBalances, useOnchainMarkets, useWallet } from "../lib/hooks";
import { errorText, marketState, placeLegs, quoteBuy } from "../lib/pm";
import { comboOdds, fmtX, multiplier, placeCombo } from "../lib/combo";
import { USDC_MINT } from "../lib/config";
import { pct, usd } from "../lib/format";
import { Feedback } from "./TradePanel";
import { TicketArt } from "./Art";
import { LuckySpin } from "./Casino";
import { api } from "../lib/api";
import { useBoost } from "../lib/extras";

const PRESETS = [1, 5, 10, 25];
const MAX_PAYOUT = 250;
const MIN_ODDS = 1.1;
const STEPS = [
  "Tap the odds on any story to add a pick",
  "Picks from other stories multiply together",
  "Win and the payout lands in your wallet, no claim needed",
];
const spring = { type: "spring", duration: 0.4, bounce: 0.15 } as const;

/** A money figure that counts to its new value instead of jumping, so the payout visibly grows with each pick. */
function Count({ value, format = usd }: { value: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const from = useRef(value);
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce) { el.textContent = format(value); from.current = value; return; }
    const c = animate(from.current, value, { duration: 0.45, ease: [0.23, 1, 0.32, 1], onUpdate: (v) => { el.textContent = format(v); } });
    from.current = value;
    return () => c.stop();
  }, [value, format, reduce]);
  return <span ref={ref}>{format(value)}</span>;
}

/** Quick amounts add to the stake (+$1, +$5…); Max fills it to what the wallet and the payout cap allow. */
function Presets({ value, onPick, max }: { value: number; onPick: (v: number) => void; max: number }) {
  return (
    <div className="grid grid-cols-5 gap-1.5">
      {PRESETS.map((v) => (
        <button key={v} onClick={() => onPick(Math.round(((value || 0) + v) * 100) / 100)}
          className="press tnum h-8 rounded-md bg-sunk text-xs font-bold text-ink-2 hover:bg-panel-2 hover:text-ink">+${v}</button>
      ))}
      <button onClick={() => max > 0 && onPick(max)} disabled={max <= 0}
        className="press h-8 rounded-md bg-sunk text-xs font-bold text-ink-2 hover:bg-panel-2 hover:text-ink disabled:opacity-40">Max</button>
    </div>
  );
}

function StakeInput({ value, onChange, label, big }: { value: number; onChange: (v: number) => void; label: string; big?: boolean }) {
  return (
    <label className={`flex items-center gap-2 rounded-lg bg-sunk px-3 ring-1 ring-inset ring-line focus-within:ring-accent ${big ? "h-12" : "h-9"}`}>
      <span className="text-sm font-bold text-muted">$</span>
      <input type="number" min={1} inputMode="decimal" value={value || ""} onChange={(e) => onChange(Number(e.target.value))} aria-label={label}
        className={`tnum w-full min-w-0 bg-transparent font-bold text-ink outline-none ${big ? "text-lg" : "text-sm"}`} />
      {big && <span className="shrink-0 text-xs font-semibold text-muted">test USDC</span>}
    </label>
  );
}

/** An empty slip offers the steps and a spin that fills it with three picks. */
function EmptySlip() {
  const stories = useQuery({ queryKey: ["stories"], queryFn: () => api.stories(), staleTime: 30_000 });
  return (
    <div>
      <div className="text-center">
        <TicketArt className="mx-auto h-24 w-44" />
        <p className="mt-2 text-sm font-bold">Your slip is empty</p>
        <ul className="mx-auto mt-3 max-w-[280px] space-y-2 text-left">
          {STEPS.map((t) => (
            <li key={t} className="flex gap-2 text-[13px] text-ink-2"><Check size={16} strokeWidth={2} className="mt-0.5 shrink-0 text-accent" aria-hidden />{t}</li>
          ))}
        </ul>
      </div>
      {stories.data && <div className="mt-4"><LuckySpin stories={stories.data} inSlip /></div>}
    </div>
  );
}

/** The slip: picks from different stories, placed as one bet (house odds, auto-paid) or as single pm-AMM trades. */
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

  const boostOf = useBoost();
  const rows = legs.map((l) => {
    const a = onchain.data?.get(l.marketPda);
    const st = a ? marketState(a) : null;
    const yes = st ? st.yesPrice : l.price;
    const raw = yes == null ? null : l.side === "yes" ? yes : 1 - yes;
    // a boosted pick quotes as if its price were lower by the boost, so the slip shows the odds the engine will lock
    const price = raw == null ? null : raw / boostOf(l.marketId, l.side);
    return { l, price, raw, quote: a && st && !st.resolved ? quoteBuy(a, l.side, l.usdc || 0) : null };
  });
  // pm-AMM trades are only possible when every pick has an on-chain market; house questions always go as a bet
  const chainOnly = legs.length > 0 && legs.every((l) => l.marketPda);
  const combo = mode === "combo" || !chainOnly;
  const many = legs.length > 1;
  const prices = rows.map((r) => r.price ?? 0.5);
  const odds = comboOdds(prices);
  const comboPayout = comboStake * odds;
  const overCap = comboPayout > MAX_PAYOUT;
  const tooSafe = odds < MIN_ODDS;
  const singlesStake = legs.reduce((s, l) => s + (l.usdc || 0), 0);
  const singlesPayout = rows.reduce((s, r) => s + (r.quote?.payoutIfWin ?? 0), 0);
  const allWin = rows.reduce((p, r) => p * (r.raw ?? 0.5), 1);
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

  const label = busy || (!wallet ? "Connect wallet to bet"
    : combo ? `Place bet · ${usd(comboStake)}` : `Place ${legs.length} pick${legs.length === 1 ? "" : "s"} · ${usd(singlesStake)}`);
  const blocked = !!busy || (!!wallet && ((combo && (overCap || tooSafe || comboStake < 1)) || short));

  return (
    <div className="flex flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-4">
        <Ticket size={18} strokeWidth={1.75} className="text-accent" aria-hidden />
        <h2 className="text-sm font-bold">Bet slip</h2>
        <motion.span key={legs.length} initial={{ scale: 1.35 }} animate={{ scale: 1 }} transition={spring}
          className="tnum grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] font-bold text-accent-ink">{legs.length}</motion.span>
        <Link to="/portfolio" onClick={onClose} className="ml-auto text-xs font-semibold text-ink-2 transition-colors duration-150 hover:text-ink">My bets</Link>
        {legs.length > 0 && <button onClick={clear} className="text-xs font-semibold text-muted transition-colors duration-150 hover:text-no">Clear</button>}
        {onClose && (
          <button onClick={onClose} className="press grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-panel-2 hover:text-ink" aria-label="Close slip">
            <X size={18} strokeWidth={1.75} />
          </button>
        )}
      </header>

      <div className="p-4">
        {chainOnly && (
          <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-sunk p-1" role="tablist" aria-label="Slip type">
            {(["combo", "singles"] as SlipMode[]).map((m) => (
              <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
                className={`press relative h-8 rounded-md text-xs font-bold ${mode === m ? "text-ink" : "text-ink-2 hover:text-ink"}`}>
                {mode === m && <motion.span layoutId="slip-mode" transition={spring} className="absolute inset-0 rounded-md bg-panel-3" />}
                <span className="relative">{m === "combo" ? "House bet" : "Trade on pm-AMM"}</span>
              </button>
            ))}
          </div>
        )}

        {legs.length === 0 && <EmptySlip />}

        <ul className="space-y-2">
          <AnimatePresence initial={false}>
            {rows.map(({ l, price, quote }) => (
              <motion.li key={l.marketId} layout="position"
                initial={{ opacity: 0, y: -8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 24, transition: { duration: 0.16 } }} transition={spring}
                className="rounded-lg bg-panel-2 p-3">
                <div className="flex items-start gap-2">
                  <p className="text-[13px] font-semibold leading-snug">{l.question}</p>
                  <button onClick={() => remove(l.marketId)} className="press -mr-1 -mt-1 ml-auto grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-panel-3 hover:text-no" aria-label="Remove pick">
                    <X size={16} strokeWidth={1.75} />
                  </button>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <span className={`text-xs font-bold ${l.side === "yes" ? "text-accent" : "text-no"}`}>{l.side === "yes" ? "Yes" : "No"}</span>
                  {price != null && <span className="tnum ml-auto rounded-md bg-sunk px-2 py-0.5 text-[13px] font-bold">{fmtX(multiplier(price))}</span>}
                </div>
                {!combo && (
                  <div className="mt-3 grid grid-cols-[1fr_96px] items-center gap-2">
                    <Presets value={l.usdc} onPick={(v) => update(l.marketId, { usdc: v })} max={Math.floor(cash * 100) / 100} />
                    <StakeInput value={l.usdc} onChange={(v) => update(l.marketId, { usdc: v })} label="Stake in test USDC" />
                    {quote && <span className="tnum col-span-2 text-right text-xs font-semibold text-muted">Pays {usd(quote.payoutIfWin)}</span>}
                  </div>
                )}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </div>

      {legs.length > 0 && (
        <>
          <div className="perforation" aria-hidden />
          <div className="space-y-3 p-4 pt-3">
            {combo ? (
              <>
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-semibold text-ink-2">{many ? `Total odds, ${legs.length} picks` : "Odds"}</span>
                  <span className="tnum font-display text-2xl font-bold text-accent"><Count value={odds} format={fmtX} /></span>
                </div>
                <StakeInput big value={comboStake} onChange={setComboStake} label="Bet stake in test USDC" />
                <Presets value={comboStake} onPick={setComboStake} max={Math.floor(Math.min(cash || MAX_PAYOUT, MAX_PAYOUT / odds) * 100) / 100} />
                <dl className="tnum space-y-1.5 text-[13px]">
                  <div className="flex items-baseline justify-between">
                    <dt className="font-semibold text-ink-2">{many ? "Pays if every pick wins" : "Pays if it wins"}</dt>
                    <dd className={`font-display text-xl font-bold ${overCap ? "text-no" : "text-ink"}`}><Count value={comboPayout} /></dd>
                  </div>
                  <div className="flex justify-between"><dt className="text-muted">{many ? "Chance all win" : "Chance it wins"}</dt><dd className="font-semibold text-ink-2">{pct(allWin)}</dd></div>
                </dl>
                {tooSafe && <p className="text-xs font-semibold text-no">These odds pay less than {fmtX(MIN_ODDS)}. Add a pick from another story or take the other side</p>}
                {overCap && <p className="text-xs font-semibold text-no">Max payout is {usd(MAX_PAYOUT)}. Lower the stake to {usd(Math.floor((MAX_PAYOUT / odds) * 100) / 100)}</p>}
              </>
            ) : (
              <>
                <dl className="tnum space-y-1.5 text-[13px]">
                  <div className="flex justify-between"><dt className="font-semibold text-ink-2">Total stake</dt><dd className="font-bold">{usd(singlesStake)}</dd></div>
                  <div className="flex items-baseline justify-between"><dt className="font-semibold text-ink-2">If every pick wins</dt><dd className="font-display text-xl font-bold"><Count value={singlesPayout} /></dd></div>
                </dl>
                <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink-2">
                  <input type="checkbox" checked={acceptChanges} onChange={(e) => setAcceptChanges(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />
                  Accept price changes up to 3%
                </label>
              </>
            )}
            {short && <p className="text-xs font-semibold text-no">Your wallet has {usd(cash)}. Get test USDC from the + button at the top</p>}
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <button disabled={blocked} onClick={place}
                className="press h-12 rounded-lg bg-accent px-3 text-[15px] font-bold text-accent-ink hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span key={label} className="block" initial={{ opacity: 0, y: 6, filter: "blur(2px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                    exit={{ opacity: 0, y: -6, filter: "blur(2px)" }} transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}>{label}</motion.span>
                </AnimatePresence>
              </button>
              <button onClick={share} title="Copy a link that opens this slip" aria-label={copied ? "Link copied" : "Share slip"}
                className="press grid h-12 w-12 place-items-center rounded-lg bg-panel-2 text-ink-2 hover:bg-panel-3 hover:text-ink">
                {copied ? <Check size={18} strokeWidth={2} className="text-accent" aria-hidden /> : <Link2 size={18} strokeWidth={1.75} aria-hidden />}
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-muted">
              {combo ? "Odds lock when you place. The house pays winners automatically in test USDC" : "Each single trades on pm-AMM and pays out on its own. Claim winnings on the question page"}
            </p>
          </div>
        </>
      )}
      {msg && <div className="break-all px-4 pb-4"><Feedback msg={msg} /></div>}
      {legs.length > 0 && <span className="sr-only" aria-live="polite">{legs.length} of {MAX_LEGS} picks on the slip</span>}
    </div>
  );
}
