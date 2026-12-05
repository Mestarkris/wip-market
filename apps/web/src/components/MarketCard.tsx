import { useState } from "react";
import { Link } from "react-router-dom";
import { DEFAULT_STAKE, useSlip, type Side } from "../lib/slip";
import type { MarketT } from "../lib/api";
import { marketState, quoteBuy, type MarketAcct } from "../lib/pm";
import { cents, pct, sourceName, timeLeft, usd, utc } from "../lib/format";
import { Dateline, DemoTag, ProbBar } from "./ui";

export const TYPE_LABEL: Record<string, string> = {
  CONFIRMATION: "Confirmation", BINARY_DEADLINE: "Will it happen", PRICE_THRESHOLD: "Price", MULTI_OPTION: "Pick one",
  MATCH: "Match result", TOTAL: "Over/under", STOCK: "Stock close", COIN: "Price", RACE: "Attention race",
  ATTENTION: "Attention", DUEL: "Head to head", COVERAGE: "Coverage",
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

/** What $10 returns if the side wins, using the same on-chain quote as the trade panel. */
export function payoutOn10(acct: unknown, side: "yes" | "no") {
  return acct ? quoteBuy(acct as MarketAcct, side, 10).payoutIfWin : null;
}

function statusText(m: MarketT) {
  if (m.resolution) return null;
  if (m.status === "live") return isOpen(m) ? timeLeft(m.close_time) : "Closed, awaiting result";
  if (m.status === "locked") return `Opens if the first market resolves ${m.required_parent_outcome?.toUpperCase()}`;
  if (m.status === "approved") return "Opening on-chain";
  return m.status;
}

export function Outcome({ m }: { m: MarketT }) {
  if (!m.resolution) return null;
  const yes = m.resolution.outcome === "yes";
  return (
    <span className={`font-mono text-xs ${yes ? "text-yes" : "text-no"}`}>
      {m.resolution.final ? "Resolved" : "Proposed"} {yes ? "YES" : "NO"}
    </span>
  );
}

/** Compact row for story, market and portfolio pages. */
export function MarketRow({ m, acct }: { m: MarketT; acct?: unknown }) {
  const p = yesPrice(m, acct);
  const st = statusText(m);
  return (
    <Link to={`/market/${m.id}`} className="block rounded-xl border border-line bg-panel px-4 py-3 transition-colors duration-150 hover:border-line-strong hover:bg-panel-2">
      <div className="flex items-start justify-between gap-4">
        <p className="font-medium leading-snug">{m.question}</p>
        <span className="tnum shrink-0 font-mono text-lg">{pct(p)}</span>
      </div>
      <div className="mt-3"><ProbBar p={p} /></div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
        <span>{typeLabel(m)}</span>
        {m.is_demo && <DemoTag />}
        {st && <span className="font-mono text-muted">{st}</span>}
        <Outcome m={m} />
      </div>
    </Link>
  );
}

function SideButton({ m, side, price, pays }: { m: MarketT; side: "yes" | "no"; price: number; pays: number | null }) {
  const yes = side === "yes";
  return (
    <Link to={`/market/${m.id}?side=${side}`}
      className={`rounded-xl px-4 py-3 ring-1 transition-colors duration-150 active:scale-[0.98] ${yes ? "bg-yes/10 ring-yes/25 hover:bg-yes/15" : "bg-no/10 ring-no/25 hover:bg-no/15"}`}>
      <span className={`flex items-baseline justify-between font-medium ${yes ? "text-yes" : "text-no"}`}>
        {yes ? "Yes" : "No"} <span className="tnum font-mono text-sm">{cents(price)}</span>
      </span>
      <span className="tnum mt-1 block font-mono text-xs text-ink-2">{pays != null ? `$10 → ${usd(pays)}` : "Open to quote"}</span>
    </Link>
  );
}

/** The tradeable card on the feed: the question, the odds, and both sides with what $10 returns. */
export function LiveMarketCard({ m, acct }: { m: MarketT; acct?: unknown }) {
  const p = yesPrice(m, acct);
  return (
    <article className="flex flex-col rounded-2xl border border-line bg-panel p-6">
      <div className="flex items-center gap-3 text-xs text-ink-2">
        <span>{typeLabel(m)}</span>
        {m.is_demo && <DemoTag />}
        <span className="tnum ml-auto font-mono text-muted">{timeLeft(m.close_time)}</span>
      </div>
      <Link to={`/market/${m.id}`} className="mt-4 text-xl font-medium leading-snug transition-colors duration-150 hover:text-accent">{m.question}</Link>
      <div className="mt-6 flex items-baseline gap-2">
        <span className="tnum font-mono text-4xl font-medium tracking-[-0.02em]">{pct(p)}</span>
        <span className="text-sm text-ink-2">chance of yes</span>
      </div>
      <div className="mt-3"><ProbBar p={p} /></div>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <SideButton m={m} side="yes" price={p} pays={payoutOn10(acct, "yes")} />
        <SideButton m={m} side="no" price={1 - p} pays={payoutOn10(acct, "no")} />
      </div>
      <Dateline className="mt-5 border-t border-line pt-4">
        {sourceName(m.resolution_source)} · settles {utc(m.close_time)}
      </Dateline>
    </article>
  );
}

function PriceButton({ side, price, selected, disabled, onTap }: {
  side: Side; price: number; selected: boolean; disabled: boolean; onTap: () => void;
}) {
  const yes = side === "yes";
  const tone = yes
    ? selected ? "bg-yes/20 ring-yes text-yes" : "bg-panel-2 ring-line text-yes hover:bg-yes/10 hover:ring-yes/40"
    : selected ? "bg-no/20 ring-no text-no" : "bg-panel-2 ring-line text-no hover:bg-no/10 hover:ring-no/40";
  return (
    <button onClick={onTap} disabled={disabled} aria-pressed={selected}
      aria-label={`${selected ? "Remove" : "Add"} ${yes ? "yes" : "no"} at ${cents(price)} ${selected ? "from" : "to"} slip`}
      className={`flex h-11 items-center justify-between rounded-lg px-3 ring-1 transition-colors duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${tone}`}>
      <span className="text-sm font-medium">{yes ? "Yes" : "No"}</span>
      <span className="tnum font-mono text-sm">{cents(price)}</span>
    </button>
  );
}

/** A dense row on the trading desk: the question, its dateline, and one-tap prices that add to the slip. */
export function MarketLine({ m, acct }: { m: MarketT; acct?: unknown }) {
  const p = yesPrice(m, acct);
  const leg = useSlip((s) => s.legs.find((l) => l.marketId === m.id));
  const toggle = useSlip((s) => s.toggle);
  const [err, setErr] = useState("");
  const tradable = isOpen(m) && !!m.onchain_pubkey;
  function tap(side: Side) {
    const e = toggle({ marketId: m.id, marketPda: m.onchain_pubkey!, storyId: m.story_id, question: m.question, side, usdc: DEFAULT_STAKE });
    setErr(e ?? "");
    if (e) setTimeout(() => setErr(""), 4000);
  }
  return (
    <div className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_216px] sm:items-center sm:gap-6">
      <div className="min-w-0">
        <Link to={`/market/${m.id}`} className="font-medium leading-snug transition-colors duration-150 hover:text-accent">{m.question}</Link>
        <p className="tnum mt-1 font-mono text-xs text-muted">
          #{m.id} · {typeLabel(m)} · {sourceName(m.resolution_source)} · {isOpen(m) ? timeLeft(m.close_time) : statusText(m)}
          {m.is_demo && " · demo"}
        </p>
        {err && <p role="status" className="mt-1 text-xs text-no">{err}</p>}
      </div>
      {m.resolution ? <div className="text-right"><Outcome m={m} /></div> : (
        <div className="grid grid-cols-2 gap-2">
          <PriceButton side="yes" price={p} selected={leg?.side === "yes"} disabled={!tradable} onTap={() => tap("yes")} />
          <PriceButton side="no" price={1 - p} selected={leg?.side === "no"} disabled={!tradable} onTap={() => tap("no")} />
        </div>
      )}
    </div>
  );
}
