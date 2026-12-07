import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, ChevronDown, Clock, Database, Gift, ShieldCheck, Users, Zap } from "lucide-react";
import type { MarketT, StoryT } from "../lib/api";
import { DEFAULT_STAKE, useSlip, type Side } from "../lib/slip";
import { fmtX, multiplier } from "../lib/combo";
import { clock, outlet, pct, timeLeft, usd } from "../lib/format";
import { isOpen, Outcome, yesPrice } from "./MarketCard";
import { CategoryArt } from "./Art";
import { bigUsd, useBoost, useFreePlay, useStats } from "../lib/extras";
import { useOddsFormat } from "../lib/odds";
import { CATEGORIES } from "../lib/categories";
import { AnimatePresence, motion } from "motion/react";

/** A story photo from the outlet's feed, or the category's illustration when there is none or it fails to load. */
export function StoryImage({ src, category, className = "" }: { src?: string; category: string; label?: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <CategoryArt category={category} className={`bg-panel ${className}`} />;
  return <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`bg-sunk object-cover ${className}`} />;
}

type Acct = (m: MarketT) => unknown;

/** Where a house question's answer comes from, shown next to its deadline. */
const SETTLES: [RegExp, string][] = [[/^(game|goals):/, "ESPN score"], [/^stock:/, "Yahoo + Nasdaq close"],
  [/^(coin|flash):/, "3 exchanges"], [/^fx:/, "ECB rate"], [/^weather:/, "Open-Meteo"],
  [/^wiki(race)?:/, "Wikipedia readers"], [/CoinGecko/, "CoinGecko"]];

/** What it would take to cheat a question, in a few words for the card; the full sentence is the tooltip. */
const CHEAT_SHORT: [RegExp, string][] = [[/professional game/, "Fix a pro game"], [/weather/, "Change the weather"],
  [/euro/, "Move the euro"]];

export function IntegrityTag({ m }: { m: MarketT }) {
  if (m.free_play) return (
    <span className="inline-flex items-center gap-1 rounded-md bg-gold/12 px-1.5 py-0.5 text-[11px] font-semibold text-gold"
      title="Anyone can add Wikipedia page views, so this question is for points on the leaderboard, never money">
      <Gift size={11} strokeWidth={2} aria-hidden />Free play
    </span>
  );
  if (!m.cheat_label) return null;
  const short = m.cheat_usd ? `Cheat cost ${bigUsd(m.cheat_usd)}` : CHEAT_SHORT.find(([re]) => re.test(m.cheat_label!))?.[1];
  if (!short) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-accent/10 px-1.5 py-0.5 text-[11px] font-semibold text-accent"
      title={`To cheat this question: ${m.cheat_label}. Real money only rides on questions that cost at least 1,000 times the biggest payout to cheat`}>
      <ShieldCheck size={11} strokeWidth={2} aria-hidden />{short}
    </span>
  );
}
export const settlesFrom = (m: MarketT) => SETTLES.find(([re]) => re.test(m.resolution_source))?.[1];

/** Under the headline, a house question can say "this story" instead of repeating the headline. */
const short = (q: string) => q.replace(/“[^”]*”/, "this story");

/** Remembers the last price and reports which way it just moved, for a short flash on the tile. */
function useMove(price: number) {
  const prev = useRef(price);
  const [move, setMove] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (Math.abs(price - prev.current) < 0.0005) return;
    // a higher chance means a shorter multiplier; the arrow follows the multiplier the bettor sees
    setMove(price < prev.current ? "up" : "down");
    prev.current = price;
    const t = setTimeout(() => setMove(null), 1600);
    return () => clearTimeout(t);
  }, [price]);
  return move;
}

/** One tap adds this side to the slip; the multiplier is what $1 returns if it wins. */
/** `bare` drops the label (rows that name the option beside the button). */
export function OddsChip({ m, side, label, price, compact, bare }: { m: MarketT; side: Side; label: string; price: number; compact?: boolean; bare?: boolean }) {
  const leg = useSlip((s) => s.legs.find((l) => l.marketId === m.id));
  const toggle = useSlip((s) => s.toggle);
  const play = useFreePlay();
  const [err, setErr] = useState("");
  const free = !!m.free_play;
  const selected = free ? side === "yes" && play.picked.has(m.id) : leg?.side === side;
  const tradable = isOpen(m) && (!!m.onchain_pubkey || m.house);
  const boost = useBoost()(m.id, side);
  const format = useOddsFormat((s) => s.format);
  const x = multiplier(price) * boost;
  const move = useMove(price);
  async function tap() {
    if (free) {
      if (side !== "yes" || selected) return;
      const e = await play.pick(m.id);
      setErr(e);
      if (e) setTimeout(() => setErr(""), 3500);
      return;
    }
    const question = m.option_label ? `${m.group_title}: ${m.option_label}` : m.question;
    const e = toggle({ marketId: m.id, marketPda: m.onchain_pubkey ?? "", storyId: m.story_id, question, side, usdc: DEFAULT_STAKE,
      price: side === "yes" ? price : 1 - price });
    setErr(e ?? "");
    if (e) setTimeout(() => setErr(""), 3500);
  }
  const labelTone = m.option_label ? "text-ink-2" : side === "no" ? "text-no" : "text-ink-2";
  return (
    <span className="relative min-w-0">
      <button onClick={tap} disabled={!tradable} aria-pressed={selected}
        aria-label={free ? `${label}, ${pct(price)} chance. ${selected ? "Your free pick" : "Make a free pick for points"}`
          : `${label}, ${fmtX(x)}${boost > 1 ? ", boosted" : ""}, ${pct(price)} chance. ${selected ? "Remove from" : "Add to"} slip`}
        className={`press flex w-full items-center ${bare ? "justify-center" : "justify-between"} gap-2 rounded-lg px-3 text-left disabled:cursor-not-allowed disabled:opacity-40 ${compact ? "h-10" : "h-12"} ${
          selected ? "bg-accent" : "bg-accent/10 hover:bg-accent/[0.16]"} ${move === "up" ? "flash-up" : move === "down" ? "flash-down" : ""}`}>
        {!bare && <span className={`truncate text-[13px] font-semibold ${selected ? "text-accent-ink" : labelTone}`}>{label}</span>}
        <span className={`tnum flex shrink-0 items-center gap-1 text-[15px] font-bold ${selected ? "text-accent-ink" : "text-accent"}`}>
          {move === "up" && <ArrowUp size={12} strokeWidth={2.5} className={selected ? "text-accent-ink" : "text-accent"} aria-hidden />}
          {move === "down" && <ArrowDown size={12} strokeWidth={2.5} className="text-no" aria-hidden />}
          {boost > 1 && format === "x" && <span className={`flex items-center gap-0.5 text-[11px] font-semibold ${selected ? "text-accent-ink/70" : "text-muted"} line-through decoration-current/70`}><Zap size={11} strokeWidth={2.5} className="text-gold" aria-hidden />{fmtX(multiplier(price))}</span>}
          {boost > 1 && format === "pct" && <Zap size={11} strokeWidth={2.5} className="text-gold" aria-hidden />}
          <span className={boost > 1 && !selected ? "text-gold" : undefined}>{free ? (selected ? "Picked" : pct(price)) : format === "pct" ? pct(price) : fmtX(x)}</span>
        </span>
      </button>
      {err && <span role="status" className="absolute left-0 top-full z-10 mt-1 w-64 rounded-lg bg-panel-3 px-3 py-2 text-xs font-semibold text-ink shadow-[var(--shadow-float)]">{err}</span>}
    </span>
  );
}

/** The quiet source tag every question carries: the public data that settles it. */
export function SourceTag({ m }: { m: MarketT }) {
  const src = settlesFrom(m);
  if (!src) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-sunk px-1.5 py-0.5 text-[11px] font-semibold text-ink-2" title={`Settled from ${src}`}>
      <Database size={11} strokeWidth={2} className="text-accent" aria-hidden />{src}
    </span>
  );
}

function marketMeta(m: MarketT) {
  return isOpen(m) ? timeLeft(m.close_time) : m.resolution ? "Settled" : m.status === "live" ? "Awaiting result" : "Opens soon";
}

type Block = { key: string; title: string; ms: MarketT[] };

/** "12 bets · $86" for a question, from house bets on any of its options. */
function BlockStats({ ms }: { ms: MarketT[] }) {
  const stats = useStats().data;
  const bets = ms.reduce((n, m) => n + (stats?.[m.id]?.bets ?? 0), 0);
  const staked = ms.reduce((n, m) => n + (stats?.[m.id]?.staked ?? 0), 0);
  if (!bets) return null;
  return (
    <span className="tnum inline-flex items-center gap-1 text-[11px] font-semibold text-muted" title={`${bets} bets, ${usd(staked)} staked`}>
      <Users size={11} strokeWidth={2} aria-hidden />{bets} bet{bets === 1 ? "" : "s"} · {usd(staked).replace(/\.00$/, "")}
    </span>
  );
}

/** A question with three or more options reads as a list: the full option name, its chance, then the odds button. */
function OptionRows({ ms, acct, limit = 99 }: { ms: MarketT[]; acct: Acct; limit?: number }) {
  const sorted = [...ms].sort((x, y) => yesPrice(y, acct(y)) - yesPrice(x, acct(x)));
  const extra = sorted.length - limit;
  return (
    <>
    <ul className="divide-y divide-line overflow-hidden rounded-lg bg-sunk/60">
      {sorted.slice(0, limit).map((m) => {
        const p = yesPrice(m, acct(m));
        return (
          <li key={m.id} className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto_96px] items-center gap-3 py-1 pl-3 pr-1">
            <span className="text-[13px] font-semibold leading-snug text-ink-2">{m.option_label}</span>
            <span className="tnum text-xs font-semibold text-muted">{pct(p)}</span>
            {m.resolution ? <span className="flex h-9 items-center justify-center"><Outcome m={m} /></span>
              : <OddsChip m={m} side="yes" label={m.option_label ?? "Yes"} price={p} compact bare />}
          </li>
        );
      })}
    </ul>
    {extra > 0 && <Link to={`/q/${sorted[0].id}`} className="mt-2 inline-block text-xs font-semibold text-ink-2 transition-colors duration-150 hover:text-accent">+{extra} more option{extra === 1 ? "" : "s"}</Link>}
    </>
  );
}

function QuestionBlock({ b, acct, cols, limit }: { b: Block; acct: Acct; cols: 2 | 3; limit?: number }) {
  const first = b.ms[0];
  const grid = cols === 3 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2";
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        <Link to={`/q/${first.id}`} className="min-w-0 text-[13px] font-semibold leading-snug text-ink transition-colors duration-150 hover:text-accent">{short(b.title)}</Link>
        <span className="ml-auto flex items-center gap-2">
          <BlockStats ms={b.ms} />
          <IntegrityTag m={first} />
          <SourceTag m={first} />
          <span className="tnum inline-flex items-center gap-1 text-[11px] font-semibold text-muted"><Clock size={11} strokeWidth={2} aria-hidden />{marketMeta(first)}</span>
        </span>
      </div>
      {b.ms.length > 2 ? <OptionRows ms={b.ms} acct={acct} limit={limit} /> : b.ms.length === 2 ? (
        <div className={`grid gap-2 ${grid}`}>
          {[...b.ms].sort((x, y) => yesPrice(y, acct(y)) - yesPrice(x, acct(x))).map((m) =>
            m.resolution ? <div key={m.id} className="flex h-10 items-center justify-between rounded-lg bg-sunk px-3 text-[13px]"><span className="truncate text-ink-2">{m.option_label}</span><Outcome m={m} /></div>
              : <OddsChip key={m.id} m={m} side="yes" label={m.option_label ?? "Yes"} price={yesPrice(m, acct(m))} compact />)}
        </div>
      ) : first.resolution ? <Outcome m={first} /> : (
        <div className="grid grid-cols-2 gap-2">
          <OddsChip m={first} side="yes" label="Yes" price={yesPrice(first, acct(first))} compact />
          <OddsChip m={first} side="no" label="No" price={1 - yesPrice(first, acct(first))} compact />
        </div>
      )}
    </div>
  );
}

/** Markets of a story as bettable questions; questions already settled fold into one "Settled" line. */
export function StoryMarkets({ markets, acct, max = 3, cols = 3, limit }: { markets: MarketT[]; acct: Acct; max?: number; cols?: 2 | 3; limit?: number }) {
  const groups = new Map<string, MarketT[]>();
  const singles: MarketT[] = [];
  for (const m of markets) {
    if (m.group_title) groups.set(m.group_title, [...(groups.get(m.group_title) ?? []), m]);
    else singles.push(m);
  }
  const blocks: Block[] = [
    ...[...groups.entries()].map(([title, ms]) => ({ key: `g${title}`, title, ms })),
    ...singles.map((m) => ({ key: `m${m.id}`, title: m.question, ms: [m] })),
  ];
  const done = (b: Block) => b.ms.every((m) => !!m.resolution);
  const live = blocks.filter((b) => !done(b));
  const settled = blocks.filter(done);
  // a story with nothing left open shows its results straight away
  const [showSettled, setShowSettled] = useState(live.length === 0);
  const shown = live.slice(0, max);
  return (
    <div className="space-y-4">
      {shown.map((b) => <QuestionBlock key={b.key} b={b} acct={acct} cols={cols} limit={limit} />)}
      {live.length > max && <Link to={`/story/${markets[0].story_id}`} className="inline-block text-xs font-semibold text-ink-2 transition-colors duration-150 hover:text-accent">+{live.length - max} more on this story</Link>}
      {settled.length > 0 && (
        <div>
          <button onClick={() => setShowSettled((v) => !v)} aria-expanded={showSettled}
            className="inline-flex items-center gap-1 text-xs font-semibold text-muted transition-colors duration-150 hover:text-ink">
            Settled ({settled.length})
            <ChevronDown size={14} strokeWidth={2} className={`transition-transform duration-200 ${showSettled ? "rotate-180" : ""}`} aria-hidden />
          </button>
          {showSettled && <div className="mt-3 space-y-4">{settled.map((b) => <QuestionBlock key={b.key} b={b} acct={acct} cols={cols} />)}</div>}
        </div>
      )}
    </div>
  );
}

function Byline({ s }: { s: StoryT }) {
  const src = s.outlets.length > 1 ? `${s.outlets.length} outlets` : outlet(s.outlets[0] ?? s.first_source?.handle ?? "");
  const live = s.markets.some(isOpen);
  return (
    <p className="tnum flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-muted">
      {live && <span className="inline-flex items-center gap-1.5 text-accent"><span className="live-dot h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />Open</span>}
      <span className="capitalize text-ink-2">{s.category}</span>
      <span>{src}</span>
      <span>{clock(s.updated_at)}</span>
      {s.stage === "RUMOUR" && <span className="text-gold">Unconfirmed</span>}
      {s.is_demo && <span>Demo</span>}
    </p>
  );
}

/** The top story as a banner: headline in display type over a near-black field, photo bleeding off the right edge. */
export function LeadStory({ s, markets, acct }: { s: StoryT; markets: MarketT[]; acct: Acct }) {
  return <LeadCarousel items={[{ s, markets }]} acct={acct} />;
}

const LEAD_MS = 5000;
const ease = [0.23, 1, 0.32, 1] as const;

/** One lead story per section, rotating: the photo zooms out slowly, the next story crossfades in when the bar fills.
 *  Hovering or focusing the banner holds it; the section tabs jump straight to a story. */
export function LeadCarousel({ items, acct }: { items: { s: StoryT; markets: MarketT[] }[]; acct: Acct }) {
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false);
  const idx = i % Math.max(1, items.length);
  const cur = items[idx];
  if (!cur) return null;
  const { s, markets } = cur;
  const label = (c: string) => CATEGORIES.find(([id]) => id === c)?.[1] ?? c;
  return (
    <article aria-roledescription="carousel" aria-label="Top stories" className={`deep relative isolate grid overflow-hidden rounded-2xl bg-panel ${held ? "lead-held" : ""}`}
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <AnimatePresence initial={false}>
        <motion.div key={s.id} className="relative isolate [grid-area:1/1]" aria-roledescription="slide" aria-label={`${idx + 1} of ${items.length}`}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.6, ease }}>
          <Link to={`/story/${s.id}`} className="absolute inset-y-0 right-0 -z-10 block w-full overflow-hidden md:w-[62%]" tabIndex={-1} aria-hidden>
            <motion.div className="h-full w-full" initial={{ scale: 1.08 }} animate={{ scale: 1 }} transition={{ duration: LEAD_MS / 1000 + 1, ease: "easeOut" }}>
              <StoryImage src={s.image_url} category={s.category} className="h-full w-full" />
            </motion.div>
            <span className="absolute inset-0 bg-[linear-gradient(90deg,var(--color-panel)_0%,rgb(10_16_21/0.92)_30%,rgb(10_16_21/0.45)_68%,rgb(10_16_21/0.1)_100%)] max-md:bg-[linear-gradient(0deg,var(--color-panel)_38%,rgb(10_16_21/0.7)_62%,rgb(10_16_21/0.15)_100%)]" />
          </Link>
          <motion.div className={`flex min-h-[340px] flex-col justify-end p-5 pt-40 sm:p-8 md:max-w-[58%] md:pt-8 ${items.length > 1 ? "pb-16 sm:pb-16" : ""}`}
            initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease, delay: 0.12 }}>
            <Byline s={s} />
            <Link to={`/story/${s.id}`} className="mt-3 font-display text-[32px] font-bold uppercase leading-[0.98] tracking-[0.005em] text-balance transition-colors duration-150 hover:text-accent sm:text-[42px]">{s.title}</Link>
            <div className="mt-6"><StoryMarkets markets={markets} acct={acct} max={1} /></div>
          </motion.div>
        </motion.div>
      </AnimatePresence>
      {items.length > 1 && (
        <div className="no-scrollbar absolute inset-x-0 bottom-0 z-10 flex gap-4 overflow-x-auto px-5 pb-4 sm:px-8" role="tablist" aria-label="Top story by section">
          {items.map((it, n) => (
            <button key={it.s.id} role="tab" aria-selected={n === idx} onClick={() => setI(n)}
              className={`press shrink-0 pt-2 text-left text-xs font-semibold transition-colors duration-150 ${n === idx ? "text-ink" : "text-muted hover:text-ink-2"}`}>
              {label(it.s.category)}
              <span className="mt-1.5 block h-0.5 w-16 overflow-hidden rounded-full bg-line-strong" aria-hidden>
                {n === idx && <span key={`${it.s.id}-${i}`} className="lead-progress block h-full rounded-full bg-accent" style={{ animationDuration: `${LEAD_MS}ms` }}
                  onAnimationEnd={() => setI((v) => (v % items.length) + 1)} />}
              </span>
            </button>
          ))}
        </div>
      )}
    </article>
  );
}

/** A story as a sportsbook event row: photo, headline and byline on the left, its odds on the right. */
export function EventRow({ s, markets, acct }: { s: StoryT; markets: MarketT[]; acct: Acct }) {
  return (
    <article className="grid gap-4 p-4 sm:grid-cols-[112px_minmax(0,1fr)] xl:grid-cols-[112px_minmax(0,1fr)_minmax(0,1.1fr)] xl:items-start xl:gap-6">
      <Link to={`/story/${s.id}`} className="hidden overflow-hidden rounded-lg sm:block" tabIndex={-1} aria-hidden>
        <StoryImage src={s.image_url} category={s.category} className="aspect-[4/3] w-full transition-transform duration-300 ease-[var(--ease-out)] hover:scale-[1.04]" />
      </Link>
      <div className="min-w-0">
        <Byline s={s} />
        <Link to={`/story/${s.id}`} className="mt-1.5 line-clamp-3 text-[15px] font-bold leading-snug transition-colors duration-150 hover:text-accent">{s.title}</Link>
      </div>
      {markets.length > 0 && <div className="sm:col-span-2 xl:col-span-1"><StoryMarkets markets={markets} acct={acct} max={1} /></div>}
    </article>
  );
}

/** A story as a grid card: thumbnail and headline on top, its lead question and odds pinned to the bottom. */
export function QuestionCard({ s, markets, acct }: { s: StoryT; markets: MarketT[]; acct: Acct }) {
  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-xl bg-panel p-4 ring-1 ring-line transition-shadow duration-150 hover:shadow-[var(--shadow-float)]">
      <div className="grid grid-cols-[48px_minmax(0,1fr)] items-start gap-3">
        <Link to={`/story/${s.id}`} className="overflow-hidden rounded-lg" tabIndex={-1} aria-hidden>
          <StoryImage src={s.image_url} category={s.category} className="aspect-square w-12" />
        </Link>
        <div className="min-w-0">
          <Byline s={s} />
          <Link to={`/story/${s.id}`} className="mt-1 line-clamp-2 text-[14px] font-bold leading-snug transition-colors duration-150 hover:text-accent">{s.title}</Link>
        </div>
      </div>
      {markets.length > 0 && <div className="mt-auto"><StoryMarkets markets={markets} acct={acct} max={1} cols={2} limit={3} /></div>}
    </article>
  );
}

/** Kept for pages that still show a story as a card. */
export function StoryCard(props: { s: StoryT; markets: MarketT[]; acct: Acct }) {
  return <div className="overflow-hidden rounded-xl bg-panel"><EventRow {...props} /></div>;
}

/** A headline with no question yet: photo thumbnail and byline. */
export function NewsRow({ s }: { s: StoryT }) {
  return (
    <li>
      <Link to={`/story/${s.id}`} className="group grid grid-cols-[72px_minmax(0,1fr)] items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-panel-2">
        <StoryImage src={s.image_url} category={s.category} className="aspect-[4/3] w-[72px] rounded-md" />
        <div className="min-w-0">
          <p className="line-clamp-2 text-[13px] font-semibold leading-snug transition-colors duration-150 group-hover:text-accent">{s.title}</p>
          <div className="mt-1"><Byline s={s} /></div>
        </div>
      </Link>
    </li>
  );
}
