import { Link } from "react-router-dom";
import type { MarketT } from "../lib/api";
import { marketState } from "../lib/pm";
import { pct, timeLeft } from "../lib/format";
import { DemoTag, ProbBar, Tag } from "./ui";

export function MarketRow({ m, acct }: { m: MarketT; acct?: unknown }) {
  const p = acct ? marketState(acct).yesPrice : m.last_yes_price ?? m.initial_probability;
  const status = m.status === "live" ? timeLeft(m.close_time) : m.status === "locked" ? `opens if parent resolves ${m.required_parent_outcome?.toUpperCase()}` : m.status;
  return (
    <Link to={`/market/${m.id}`} className="block rounded-xl border border-line bg-panel-2 p-3 hover:border-accent/60">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium leading-snug">{m.question}</p>
        <span className="shrink-0 text-lg font-semibold text-yes">{pct(p)}</span>
      </div>
      <div className="mt-2"><ProbBar p={p} /></div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
        <Tag>{m.template === "CONFIRMATION" ? "confirmation" : m.parent_market_id ? "follow-up" : "outcome"}</Tag>
        {m.is_demo && <DemoTag />}
        <span>{status}</span>
        {m.resolution && <span className={m.resolution.outcome === "yes" ? "text-yes" : "text-no"}>{m.resolution.final ? "Resolved" : "Proposed"} {m.resolution.outcome.toUpperCase()}</span>}
      </div>
    </Link>
  );
}
