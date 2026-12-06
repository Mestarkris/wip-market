import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useWallet as useAdapterWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useReducedMotion } from "motion/react";
import { Check, Dices, Flame, Gift, Timer, TrendingDown, TrendingUp, Zap } from "lucide-react";
import { api, type MarketT, type StoryT } from "../lib/api";
import { DEFAULT_STAKE, useSlip } from "../lib/slip";
import { fmtX, multiplier } from "../lib/combo";
import { signText, useDaily } from "../lib/extras";
import { timeLeft } from "../lib/format";
import { isOpen, yesPrice } from "./MarketCard";
import { OddsChip, SourceTag, StoryImage } from "./NewsCard";

/** Re-renders every `ms` so countdowns tick. */
function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const label = (m: MarketT) => (m.option_label ? `${m.group_title}: ${m.option_label}` : m.question);

// ---------------------------------------------------------------- question of the day
/** Today's question: the favourite pays boosted odds, and every wallet gets one free pick for points. */
export function DailyCard({ markets }: { markets: Map<number, MarketT> }) {
  const daily = useDaily();
  const d = daily.data;
  const { publicKey, signMessage } = useAdapterWallet();
  const { setVisible } = useWalletModal();
  const qc = useQueryClient();
  const key = publicKey?.toBase58();
  const me = useQuery({ queryKey: ["daily-me", key], queryFn: () => api.dailyMe(key!), enabled: !!key, refetchInterval: 60_000 });
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState("");
  if (!d) return null;
  const opts = d.options.map((o) => ({ o, m: markets.get(o.market_id) }));
  const open = d.status === "live" && new Date(d.close_time).getTime() > Date.now();
  const picked = me.data?.today_market_id ?? null;

  async function pick(id: number) {
    if (!key) return setVisible(true);
    setBusy(id); setErr("");
    try {
      const { message } = await api.dailyMessage(id);
      const sig = await signText(signMessage, message);
      await api.dailyPick(key, id, sig);
      qc.invalidateQueries({ queryKey: ["daily-me"] });
      qc.invalidateQueries({ queryKey: ["players"] });
    } catch (e) { setErr((e as Error).message); }
    setBusy(null);
  }

  return (
    <section aria-label="Question of the day" className="overflow-hidden rounded-xl bg-panel">
      <header className="flex h-12 items-center gap-2 border-b border-line px-4">
        <Zap size={18} strokeWidth={2} className="text-gold" aria-hidden />
        <h2 className="text-sm font-bold">Question of the day</h2>
        <span className="rounded-md bg-gold/15 px-1.5 py-0.5 text-[11px] font-bold text-gold">Odds boost {Math.round((d.boost - 1) * 100)}%</span>
        <span className="tnum ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-muted"><Timer size={12} strokeWidth={2} aria-hidden />{timeLeft(d.close_time)}</span>
      </header>
      <div className="grid gap-4 p-4 sm:grid-cols-[96px_minmax(0,1fr)]">
        <Link to={`/story/${d.story.id}`} className="hidden sm:block" tabIndex={-1} aria-hidden>
          <StoryImage src={d.story.image_url} category={d.story.category} className="aspect-square w-24 rounded-lg" />
        </Link>
        <div className="min-w-0">
          <Link to={`/story/${d.story.id}`} className="line-clamp-2 text-[15px] font-bold leading-snug transition-colors duration-150 hover:text-accent">{d.story.title}</Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <p className="text-[13px] font-semibold text-ink-2">{d.group_title}</p>
            {opts[0]?.m && <SourceTag m={opts[0].m} />}
          </div>
          <div className={`mt-3 grid gap-2 ${opts.length > 2 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2"}`}>
            {opts.map(({ o, m }) => m && isOpen(m)
              ? <OddsChip key={o.market_id} m={m} side="yes" label={o.label} price={yesPrice(m)} compact />
              : <div key={o.market_id} className="flex h-10 items-center justify-between rounded-lg bg-sunk px-3 text-[13px] text-ink-2"><span className="truncate">{o.label}</span><span className="tnum font-bold">{fmtX(o.odds)}</span></div>)}
          </div>
        </div>
      </div>
      <div className="border-t border-line bg-sunk/40 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Gift size={16} strokeWidth={2} className="text-accent" aria-hidden />
          <p className="text-[13px] font-semibold">Free pick</p>
          <p className="text-xs text-muted">No stake. 10 points if you call it, one pick a day</p>
          {me.data && (
            <Link to="/leaders" className="tnum ml-auto inline-flex items-center gap-2 text-xs font-semibold text-ink-2 hover:text-ink">
              <span>{me.data.points} pts</span>
              {me.data.streak > 1 && <span className="inline-flex items-center gap-1 text-gold"><Flame size={12} strokeWidth={2.5} aria-hidden />{me.data.streak} in a row</span>}
            </Link>
          )}
        </div>
        <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto" role="group" aria-label="Your free pick">
          {d.options.map((o) => {
            const mine = picked === o.market_id;
            return (
              <button key={o.market_id} onClick={() => pick(o.market_id)} disabled={!open || picked != null || busy != null} aria-pressed={mine}
                className={`press inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-[13px] font-semibold disabled:cursor-not-allowed ${
                  mine ? "bg-accent text-accent-ink" : picked != null || !open ? "bg-panel-2 text-muted" : "bg-panel-2 text-ink hover:bg-panel-3"}`}>
                {mine && <Check size={14} strokeWidth={2.5} aria-hidden />}
                {busy === o.market_id ? "Sign in your wallet" : o.label}
              </button>
            );
          })}
          {!key && open && <span className="self-center text-xs text-muted">Connect a wallet to pick</span>}
        </div>
        {err && <p role="alert" className="mt-2 text-xs font-semibold text-no">{err}</p>}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- lucky slip
type Pick = { m: MarketT; price: number; story: StoryT };

/** Bettable options a spin can land on: open house questions at fair-ish odds, one per story. */
function pool(stories: StoryT[]): Pick[] {
  return stories.flatMap((s) => s.markets.filter((m) => m.house && isOpen(m) && m.template !== "FLASH"
    && new Date(m.close_time).getTime() - Date.now() > 10 * 60_000)
    .map((m) => ({ m, price: yesPrice(m), story: s }))
    .filter((p) => p.price >= 0.22 && p.price <= 0.75));
}

function draw(all: Pick[], n: number): Pick[] {
  const byStory = new Map<number, Pick[]>();
  for (const p of all) byStory.set(p.story.id, [...(byStory.get(p.story.id) ?? []), p]);
  const stories = [...byStory.values()].sort(() => Math.random() - 0.5).slice(0, n);
  return stories.map((ps) => ps[Math.floor(Math.random() * ps.length)]);
}

/** Three reels of headlines: spin, and the slip fills with one pick from each of three different stories. */
export function LuckySpin({ stories, inSlip }: { stories: StoryT[]; inSlip?: boolean }) {
  const all = useMemo(() => pool(stories), [stories]);
  const { add, remove, setOpen } = useSlip();
  const reduce = useReducedMotion();
  const [reels, setReels] = useState<(Pick | null)[]>([null, null, null]);
  const [spinning, setSpinning] = useState<boolean[]>([false, false, false]);
  const [note, setNote] = useState("");
  const lastAdded = useRef<number[]>([]);
  const timers = useRef<number[]>([]);
  const spinningRef = useRef([false, false, false]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const enough = new Set(all.map((p) => p.story.id)).size >= 3;
  const busy = spinning.some(Boolean);

  function spin() {
    if (!enough || busy) return;
    const final = draw(all, 3);
    lastAdded.current.forEach(remove);
    lastAdded.current = [];
    setNote("");
    const land = () => {
      const errs: string[] = [];
      for (const p of final) {
        const e = add({ marketId: p.m.id, marketPda: "", storyId: p.m.story_id, question: label(p.m), side: "yes", usdc: DEFAULT_STAKE, price: p.price });
        if (e) errs.push(e); else lastAdded.current.push(p.m.id);
      }
      setNote(errs.length ? errs[0] : `${lastAdded.current.length} picks added to your slip`);
      if (!inSlip && window.innerWidth < 1280 && lastAdded.current.length) setOpen(true);
    };
    if (reduce) { setReels(final); land(); return; }
    setSpinning([true, true, true]);
    const tick = window.setInterval(() => setReels((r) => r.map((x, i) => (spinningRef.current[i] ? all[Math.floor(Math.random() * all.length)] : x))), 70);
    spinningRef.current = [true, true, true];
    [650, 950, 1250].forEach((ms, i) => {
      timers.current.push(window.setTimeout(() => {
        spinningRef.current[i] = false;
        setReels((r) => r.map((x, j) => (j === i ? final[i] : x)));
        setSpinning((s) => s.map((x, j) => (j === i ? false : x)));
        if (i === 2) { clearInterval(tick); land(); }
      }, ms));
    });
  }
  const total = reels.every(Boolean) ? (reels as Pick[]).reduce((o, p) => o * multiplier(p.price), 1) * 0.95 : null;

  return (
    <section aria-label="Lucky slip" className={`flex flex-col overflow-hidden rounded-xl ${inSlip ? "bg-sunk/70" : "bg-panel"}`}>
      <header className="flex h-12 items-center gap-2 border-b border-line px-4">
        <Dices size={18} strokeWidth={2} className="text-accent" aria-hidden />
        <h2 className="text-sm font-bold">Lucky slip</h2>
        {!inSlip && <span className="text-xs font-semibold text-muted">Three stories, one spin</span>}
        {total && !busy && <span className="tnum ml-auto font-display text-xl font-bold text-accent">{fmtX(total)}</span>}
      </header>
      <ol className="flex-1 space-y-2 p-4" aria-live="polite">
        {reels.map((p, i) => (
          <li key={i} className="flex h-12 items-center gap-3 overflow-hidden rounded-lg bg-sunk px-3">
            <span className="tnum font-display text-lg font-bold text-muted">{i + 1}</span>
            {p ? (
              <span className={`flex min-w-0 flex-1 items-center gap-3 transition-[filter,opacity] duration-150 ${spinning[i] ? "opacity-70 blur-[1.5px]" : ""}`}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold">{p.m.group_title ?? p.m.question}</span>
                  <span className="block truncate text-xs text-ink-2">{p.m.option_label ?? "Yes"}</span>
                </span>
                <span className={`tnum shrink-0 text-[15px] font-bold ${spinning[i] ? "text-ink-2" : "text-ink"}`}>{fmtX(multiplier(p.price))}</span>
              </span>
            ) : <span className="text-[13px] text-muted">Spin to fill this line</span>}
          </li>
        ))}
      </ol>
      <div className="flex items-center gap-3 px-4 pb-4">
        <button onClick={spin} disabled={!enough || busy}
          className="press inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-accent text-sm font-bold text-accent-ink hover:bg-accent-hover disabled:opacity-50">
          <Dices size={18} strokeWidth={2} aria-hidden />{busy ? "Spinning" : reels.every(Boolean) ? "Spin again" : "Spin"}
        </button>
        {note && !busy && <p role="status" className="text-xs font-semibold text-ink-2">{note}</p>}
        {!enough && <p className="text-xs text-muted">Needs open questions on three stories</p>}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- pulse ticker
/** A strip of open questions moving past, each with its leading price. Pauses on hover; still under reduced motion. */
export function Pulse({ stories }: { stories: StoryT[] }) {
  const items = useMemo(() => stories.flatMap((s) => {
    const open = s.markets.filter((m) => isOpen(m) && (m.house || m.onchain_pubkey));
    if (!open.length) return [];
    const top = open.reduce((a, b) => (yesPrice(b) > yesPrice(a) ? b : a));
    return [{ s, m: top }];
  }).slice(0, 16), [stories]);
  if (items.length < 4) return null;
  const row = (dup: boolean) => items.map(({ s, m }) => (
    <li key={`${dup}${m.id}`} aria-hidden={dup || undefined} className="flex shrink-0 items-center gap-2 pr-8 text-xs font-semibold">
      <span className="h-1 w-1 rounded-full bg-accent" aria-hidden />
      <Link to={`/story/${s.id}`} tabIndex={dup ? -1 : undefined} className="max-w-[260px] truncate text-ink-2 transition-colors duration-150 hover:text-ink">{s.title}</Link>
      <span className="text-muted">{m.option_label ?? "Yes"}</span>
      <span className="tnum font-bold text-accent">{fmtX(multiplier(yesPrice(m)))}</span>
    </li>
  ));
  return (
    <div className="pulse relative -mx-4 flex h-10 items-center overflow-hidden border-y border-line bg-panel sm:mx-0 sm:rounded-xl sm:border-0" aria-label="Open questions">
      <span className="z-10 flex h-full shrink-0 items-center gap-2 bg-panel pl-4 pr-3 text-xs font-bold">
        <span className="live-dot h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />Live
      </span>
      <div className="min-w-0 flex-1 overflow-hidden">
        <ul className="pulse-track flex w-max">{row(false)}{row(true)}</ul>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- flash board
const STRIKE = /than (\$[\d,.]+)/;

function FlashCoin({ ms, row }: { ms: MarketT[]; row?: boolean }) {
  const now = useNow();
  const hi = ms.find((m) => m.option_label === "Higher")!, lo = ms.find((m) => m.option_label === "Lower")!;
  const ticker = hi.group_title?.split(" ")[0] ?? "";
  const strike = STRIKE.exec(hi.group_title ?? "")?.[1] ?? "";
  const closeAt = new Date(hi.close_time).getTime();
  const betUntil = closeAt - 2 * 60_000;
  const canBet = now < betUntil;
  const share = Math.max(0, Math.min(1, (closeAt - now) / (15 * 60_000)));
  if (row) return (
    <li className="@container py-3">
      {/* side by side when the board is wide enough for full "Down 2.00x" buttons; stacked when it is not */}
      <div className="grid items-center gap-3 @md:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <div className="flex items-baseline gap-2">
          <span className="font-display text-xl font-bold">{ticker}</span>
          <span className="tnum truncate text-xs font-semibold text-muted">from {strike}</span>
          <span className={`tnum ml-auto text-sm font-bold ${canBet ? "text-ink" : "text-muted"}`}>{canBet ? mmss(betUntil - now) : "Closed"}</span>
        </div>
        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-sunk" aria-hidden>
          <div className="h-full rounded-full bg-accent transition-[width] duration-1000 ease-linear" style={{ width: `${share * 100}%` }} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 @md:w-[236px]">
        {canBet ? <>
          <OddsChip m={hi} side="yes" label="Up" price={yesPrice(hi)} compact />
          <OddsChip m={lo} side="yes" label="Down" price={yesPrice(lo)} compact />
        </> : <p className="col-span-2 text-center text-xs font-semibold text-muted">Next round soon</p>}
      </div>
      </div>
    </li>
  );
  return (
    <div className="rounded-lg bg-panel-2 p-3">
      <div className="flex items-baseline gap-2">
        <span className="font-display text-2xl font-bold">{ticker}</span>
        <span className="tnum text-xs font-semibold text-muted">from {strike}</span>
        <span className={`tnum ml-auto text-sm font-bold ${canBet ? "text-ink" : "text-muted"}`}>{canBet ? mmss(betUntil - now) : "Closed"}</span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-sunk" aria-hidden>
        <div className="h-full rounded-full bg-accent transition-[width] duration-1000 ease-linear" style={{ width: `${share * 100}%` }} />
      </div>
      <p className="tnum mt-2 text-[11px] font-semibold text-muted">Settles {new Date(closeAt).toISOString().slice(11, 16)} UTC from CoinGecko</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {canBet ? <>
          <OddsChip m={hi} side="yes" label="Higher" price={yesPrice(hi)} compact />
          <OddsChip m={lo} side="yes" label="Lower" price={yesPrice(lo)} compact />
        </> : <p className="col-span-2 flex h-10 items-center justify-center rounded-lg bg-sunk text-xs font-semibold text-muted">Next round opens shortly</p>}
      </div>
    </div>
  );
}

/** BTC, ETH and SOL up or down over the next quarter hour: the fastest bets on the board. */
export function FlashBoard({ rows }: { rows?: boolean }) {
  const flash = useQuery({ queryKey: ["flash"], queryFn: api.flash, refetchInterval: 15_000 });
  const now = Date.now();
  const open = (flash.data?.open ?? []).filter((m) => new Date(m.close_time).getTime() - 2 * 60_000 > now);
  const byCoin = new Map<string, MarketT[]>();
  for (const m of open) {
    const coin = m.group_title?.split(" ")[0] ?? "";
    const cur = byCoin.get(coin);
    // the soonest round per coin; its pair shares one group title
    if (!cur || (cur[0].group_title === m.group_title)) byCoin.set(coin, [...(cur ?? []), m]);
  }
  const coins = [...byCoin.values()].filter((ms) => ms.length === 2);
  const recent = flash.data?.recent ?? [];
  if (!coins.length && !recent.length) return null;
  return (
    <section aria-label="Flash markets" className="flex flex-col overflow-hidden rounded-xl bg-panel">
      <header className="flex h-12 items-center gap-2 border-b border-line px-4">
        <Timer size={18} strokeWidth={2} className="text-accent" aria-hidden />
        <h2 className="text-sm font-bold">Flash</h2>
        <span className="text-xs font-semibold text-muted">Up or down in 15 minutes</span>
      </header>
      {rows ? <ul className="divide-y divide-line px-4">{coins.map((ms) => <FlashCoin key={ms[0].id} ms={ms} row />)}</ul>
        : <div className="grid gap-2 p-4 sm:grid-cols-3">{coins.map((ms) => <FlashCoin key={ms[0].id} ms={ms} />)}</div>}
      {recent.length > 0 && (
        <ul className="no-scrollbar mt-auto flex gap-4 overflow-x-auto border-t border-line px-4 py-3" aria-label="Recent flash results">
          {recent.map((m) => {
            const r = m.resolution;
            const up = r?.outcome === "yes";
            return (
              <li key={m.id} className="tnum flex shrink-0 items-center gap-1.5 text-xs font-semibold text-muted">
                <span className="text-ink-2">{m.group_title?.split(" ").slice(0, 3).join(" ")}</span>
                {m.status === "voided" ? <span>push</span> : r ? (up
                  ? <span className="inline-flex items-center gap-1 text-accent"><TrendingUp size={12} strokeWidth={2.5} aria-hidden />Higher</span>
                  : <span className="inline-flex items-center gap-1 text-no"><TrendingDown size={12} strokeWidth={2.5} aria-hidden />Lower</span>) : <span>settling</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
