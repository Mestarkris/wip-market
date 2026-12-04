import { Link } from "react-router-dom";
import type { MarketT } from "../lib/api";
import { marketState } from "../lib/pm";
import { pct, timeLeft } from "../lib/format";
import { DemoTag, ProbBar, Tag } from "./ui";

export const TYPE_LABEL: Record<string, string> = {
  CONFIRMATION: "Will it be confirmed?", BINARY_DEADLINE: "Will it happen?", PRICE_THRESHOLD: "Price",
};

export function typeLabel(m: MarketT) {
  return m.parent_market_id ? "Follow-up" : TYPE_LABEL[m.template] ?? "Outcome";
}

export function yesPrice(m: MarketT, acct?: unknown) {
  return acct ? marketState(acct).yesPrice : m.last_yes_price ?? m.initial_probability;
}

export function isOpen(m: MarketT) {
  return m.status === "live" && new Date(m.close_time).getTime() > Date.now();
}

function statusText(m: MarketT) {
  if (m.resolution) return null;
  if (m.status === "live") return timeLeft(m.close_time) === "closed" ? "Closed · awaiting result" : timeLeft(m.close_time);
  if (m.status === "locked") return `Opens if parent resolves ${m.required_parent_outcome?.toUpperCase()}`;
  if (m.status === "approved") return "Opening on-chain…";
  return m.status;
}

export function Outcome({ m }: { m: MarketT }) {
  if (!m.resolution) return null;
  const yes = m.resolution.outcome === "yes";
  return (
    <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${yes ? "bg-yes/15 text-yes" : "bg-no/15 text-no"}`}>
      {m.resolution.final ? "Resolved" : "Proposed"} {yes ? "YES" : "NO"}
    </span>
  );
}

/** Compact row used inside story pages. */
export function MarketRow({ m, acct }: { m: MarketT; acct?: unknown }) {
  const p = yesPrice(m, acct);
  const st = statusText(m);
  return (
    <Link to={`/market/${m.id}`} className="block rounded-xl border border-line bg-panel-2 p-3 transition-colors hover:border-accent/60">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium leading-snug">{m.question}</p>
        <span className="tnum shrink-0 text-lg font-semibold">{pct(p)}</span>
      </div>
      <div className="mt-2"><ProbBar p={p} /></div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
        <Tag>{typeLabel(m)}</Tag>
        {m.is_demo && <DemoTag />}
        {st && <span>{st}</span>}
        <Outcome m={m} />
      </div>
    </Link>
  );
}

/** The main tradeable card on the feed. */
export function LiveMarketCard({ m, acct }: { m: MarketT; acct?: unknown }) {
  const p = yesPrice(m, acct);
  const no = 1 - p;
  const payout = (price: number) => (price > 0 ? (10 / price) * 0.98 : 0);   // 2% pm-AMM fee
  return (
    <article className="flex flex-col rounded-2xl border border-line bg-panel p-5 transition-colors hover:border-line-strong">
      <div className="flex items-center gap-2 text-xs text-muted">
        <span className="font-medium uppercase tracking-wide text-accent">{typeLabel(m)}</span>
        {m.is_demo && <DemoTag />}
        <span className="ml-auto tnum">{timeLeft(m.close_time)}</span>
      </div>
      <Link to={`/market/${m.id}`} className="mt-3 font-display text-xl font-semibold leading-snug hover:text-accent">{m.question}</Link>
      {m.story && <Link to={`/story/${m.story.id}`} className="mt-1 line-clamp-1 text-sm text-muted hover:text-ink">{m.story.title}</Link>}
      <div className="mt-5 flex items-end justify-between">
        <div><span className="tnum font-display text-4xl font-bold">{pct(p)}</span><span className="ml-2 text-sm text-muted">chance YES</span></div>
      </div>
      <div className="mt-3"><ProbBar p={p} /></div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Link to={`/market/${m.id}?side=yes`} className="rounded-xl bg-yes/12 px-3 py-2.5 text-center text-yes ring-1 ring-yes/30 transition-colors hover:bg-yes/20">
          <span className="block font-semibold">Yes {Math.round(p * 100)}¢</span>
          <span className="block text-xs opacity-80">$10 pays {`$${payout(p).toFixed(2)}`}</span>
        </Link>
        <Link to={`/market/${m.id}?side=no`} className="rounded-xl bg-no/12 px-3 py-2.5 text-center text-no ring-1 ring-no/30 transition-colors hover:bg-no/20">
          <span className="block font-semibold">No {Math.round(no * 100)}¢</span>
          <span className="block text-xs opacity-80">$10 pays {`$${payout(no).toFixed(2)}`}</span>
        </Link>
      </div>
    </article>
  );
}
