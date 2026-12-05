import { useState } from "react";
import { Link } from "react-router-dom";
import type { MarketT, StoryT } from "../lib/api";
import { DEFAULT_STAKE, useSlip, type Side } from "../lib/slip";
import { fmtX, multiplier } from "../lib/combo";
import { clock, outlet, pct, timeLeft } from "../lib/format";
import { isOpen, Outcome, yesPrice } from "./MarketCard";

/** A story photo from the outlet's feed, or a quiet category plate when there is none or it fails to load. */
export function StoryImage({ src, category, label, className = "" }: { src?: string; category: string; label?: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className={`grid place-items-center bg-sunk bg-[linear-gradient(var(--color-line)_1px,transparent_1px),linear-gradient(90deg,var(--color-line)_1px,transparent_1px)] bg-[size:32px_32px] ${className}`} aria-hidden>
        {label ? <span className="tnum font-mono text-4xl font-medium tracking-[-0.02em] text-ink-2">{label}</span>
          : <span className="font-mono text-xs capitalize text-muted">{category}</span>}
      </div>
    );
  }
  return <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className={`bg-sunk object-cover ${className}`} />;
}

type Acct = (m: MarketT) => unknown;

/** Where a house question's answer comes from, shown next to its deadline. */
const SETTLES: [RegExp, string][] = [[/^(game|goals):/, "ESPN score"], [/^stock:/, "Yahoo close"], [/^coin:/, "CoinGecko"],
  [/^wiki(race)?:/, "Wikipedia readers"], [/CoinGecko/, "CoinGecko"]];
const settlesFrom = (m: MarketT) => SETTLES.find(([re]) => re.test(m.resolution_source))?.[1];

/** Under the headline, a house question can say "this story" instead of repeating the headline. */
const short = (q: string) => q.replace(/“[^”]*”/, "this story");

/** For a price question with no photo, the plate shows the coin ticker instead. */
const plateLabel = (markets: MarketT[]) => {
  const m = markets.find((x) => x.template === "PRICE_THRESHOLD");
  return m ? /Will ([A-Z]{2,6}) be/.exec(m.question)?.[1] : undefined;
};

/** One tap adds this side to the slip; the multiplier is what $1 returns if it wins. */
export function OddsChip({ m, side, label, price, compact }: { m: MarketT; side: Side; label: string; price: number; compact?: boolean }) {
  const leg = useSlip((s) => s.legs.find((l) => l.marketId === m.id));
  const toggle = useSlip((s) => s.toggle);
  const [err, setErr] = useState("");
  const selected = leg?.side === side;
  const tradable = isOpen(m) && (!!m.onchain_pubkey || m.house);
  function tap() {
    const question = m.option_label ? `${m.group_title}: ${m.option_label}` : m.question;
    const e = toggle({ marketId: m.id, marketPda: m.onchain_pubkey ?? "", storyId: m.story_id, question, side, usdc: DEFAULT_STAKE,
      price: side === "yes" ? price : 1 - price });
    setErr(e ?? "");
    if (e) setTimeout(() => setErr(""), 3500);
  }
  return (
    <span className="relative min-w-0">
      <button onClick={tap} disabled={!tradable} aria-pressed={selected} title={`${pct(price)} chance · $10 returns $${(10 * multiplier(price)).toFixed(2)}`}
        className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 text-sm ring-1 transition-[background-color,box-shadow,transform] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 ${compact ? "h-9" : "h-10"} ${
          selected ? "bg-accent/10 ring-accent" : "bg-panel-2/60 ring-line hover:ring-line-strong"}`}>
        <span className={`truncate ${side === "no" && !m.option_label ? "text-no" : m.option_label ? "text-ink" : "text-yes"}`}>{label}</span>
        <span className={`tnum shrink-0 font-mono ${selected ? "text-accent" : "text-ink"}`}>{fmtX(multiplier(price))}</span>
      </button>
      {err && <span role="status" className="absolute left-0 top-full z-10 mt-1 w-64 rounded-md bg-panel-2 px-2 py-1 text-xs text-no ring-1 ring-line-strong">{err}</span>}
    </span>
  );
}

/** Markets of a story as bettable rows: option groups as a chip grid, yes/no questions as a pair. */
export function StoryMarkets({ markets, acct, max = 3 }: { markets: MarketT[]; acct: Acct; max?: number }) {
  const groups = new Map<string, MarketT[]>();
  const singles: MarketT[] = [];
  for (const m of markets) {
    if (m.group_title) groups.set(m.group_title, [...(groups.get(m.group_title) ?? []), m]);
    else singles.push(m);
  }
  const blocks = [
    ...[...groups.entries()].map(([title, ms]) => ({ key: `g${title}`, title, ms })),
    ...singles.map((m) => ({ key: `m${m.id}`, title: m.question, ms: [m] })),
  ];
  const shown = blocks.slice(0, max);
  return (
    <div className="space-y-4">
      {shown.map((b) => {
        const first = b.ms[0];
        const src = settlesFrom(first);
        const meta = (isOpen(first) ? `closes in ${timeLeft(first.close_time)}` : first.resolution ? "settled" : first.status === "live" ? "awaiting result" : "opens soon")
          + (src ? ` · ${src}` : "");
        return (
          <div key={b.key}>
            <div className="mb-2 flex items-baseline gap-3">
              <Link to={b.ms.length > 1 ? `/story/${first.story_id}` : `/market/${first.id}`} className="min-w-0 text-sm leading-snug text-ink-2 transition-colors duration-150 hover:text-ink">{short(b.title)}</Link>
              <span className="tnum ml-auto shrink-0 font-mono text-xs text-muted">{meta}</span>
            </div>
            {b.ms.length > 1 ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {[...b.ms].sort((x, y) => yesPrice(y, acct(y)) - yesPrice(x, acct(x))).map((m) =>
                  m.resolution ? <div key={m.id} className="flex h-9 items-center justify-between rounded-lg bg-sunk px-3 text-sm"><span className="truncate text-ink-2">{m.option_label}</span><Outcome m={m} /></div>
                    : <OddsChip key={m.id} m={m} side="yes" label={m.option_label ?? "Yes"} price={yesPrice(m, acct(m))} compact />)}
              </div>
            ) : first.resolution ? <Outcome m={first} /> : (
              <div className="grid grid-cols-2 gap-2">
                <OddsChip m={first} side="yes" label="Yes" price={yesPrice(first, acct(first))} />
                <OddsChip m={first} side="no" label="No" price={1 - yesPrice(first, acct(first))} />
              </div>
            )}
          </div>
        );
      })}
      {blocks.length > max && <Link to={`/story/${markets[0].story_id}`} className="block text-sm text-muted transition-colors duration-150 hover:text-ink">{blocks.length - max} more on this story</Link>}
    </div>
  );
}

function Byline({ s }: { s: StoryT }) {
  const src = s.outlets.length > 1 ? `${s.outlets.length} outlets` : outlet(s.outlets[0] ?? s.first_source?.handle ?? "");
  return (
    <p className="tnum font-mono text-xs text-muted">
      <span className="capitalize">{s.category}</span> · {src} · {clock(s.updated_at)}
      {s.stage === "RUMOUR" && <span className="text-accent"> · unconfirmed</span>}
      {s.is_demo && " · demo"}
    </p>
  );
}

/** The top story: a big photo with the questions beside it. */
export function LeadStory({ s, markets, acct }: { s: StoryT; markets: MarketT[]; acct: Acct }) {
  return (
    <article className="overflow-hidden rounded-2xl border border-line bg-panel md:grid md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <Link to={`/story/${s.id}`} className="block"><StoryImage src={s.image_url} category={s.category} label={plateLabel(markets)} className="aspect-[16/10] h-full w-full" /></Link>
      <div className="flex flex-col p-5 sm:p-6">
        <Byline s={s} />
        <Link to={`/story/${s.id}`} className="mt-3 text-2xl font-medium leading-tight tracking-[-0.01em] transition-colors duration-150 hover:text-accent">{s.title}</Link>
        {s.summary && <p className="mt-3 line-clamp-3 text-sm text-ink-2">{s.summary}</p>}
        <div className="mt-6 border-t border-line pt-5"><StoryMarkets markets={markets} acct={acct} max={2} /></div>
      </div>
    </article>
  );
}

/** A story in the grid: photo, headline, and its open questions as odds chips. */
export function StoryCard({ s, markets, acct }: { s: StoryT; markets: MarketT[]; acct: Acct }) {
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-line bg-panel">
      <Link to={`/story/${s.id}`} className="block"><StoryImage src={s.image_url} category={s.category} label={plateLabel(markets)} className="aspect-[16/9] w-full" /></Link>
      <div className="flex flex-1 flex-col p-5">
        <Byline s={s} />
        <Link to={`/story/${s.id}`} className="mt-2 line-clamp-3 font-medium leading-snug transition-colors duration-150 hover:text-accent">{s.title}</Link>
        {markets.length > 0 && <div className="mt-auto pt-5"><div className="border-t border-line pt-4"><StoryMarkets markets={markets} acct={acct} max={2} /></div></div>}
      </div>
    </article>
  );
}

/** A headline with no question yet: photo thumbnail and byline. */
export function NewsRow({ s }: { s: StoryT }) {
  return (
    <li>
      <Link to={`/story/${s.id}`} className="group grid grid-cols-[88px_minmax(0,1fr)] items-center gap-4 px-4 py-3 transition-colors duration-150 hover:bg-panel-2">
        <StoryImage src={s.image_url} category={s.category} className="aspect-[4/3] w-[88px] rounded-lg" />
        <div className="min-w-0">
          <p className="line-clamp-2 text-sm font-medium leading-snug transition-colors duration-150 group-hover:text-accent">{s.title}</p>
          <div className="mt-1"><Byline s={s} /></div>
        </div>
      </Link>
    </li>
  );
}
