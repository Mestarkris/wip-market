import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { api } from "../lib/api";
import { useOnchainMarkets } from "../lib/hooks";
import { marketState } from "../lib/pm";
import { explorerAddr } from "../lib/config";
import { hostname, pct, sourceName, timeLeft, utc } from "../lib/format";
import { PriceChart } from "../components/PriceChart";
import { TradePanel } from "../components/TradePanel";
import { isOpen, MarketRow, typeLabel } from "../components/MarketCard";
import { OddsChip } from "../components/NewsCard";
import { SlipBody } from "../components/SlipBody";
import { Card, Dateline, DemoTag, Empty, Skeleton, Stage } from "../components/ui";

const DRAFTED_BY: Record<string, string> = {
  heuristic: "rules engine", house: "the house", "free-llm": "language model", claude: "Claude", manual: "an editor",
};
const METHOD: Record<string, string> = {
  market_consensus: "market consensus", historical_base_rate: "historical base rate",
  analyst_consensus: "analyst consensus", model_estimate: "model estimate", house_line: "house line, moves with bets",
};

export function Market() {
  const id = Number(useParams().id);
  const q = useQuery({ queryKey: ["market", id], queryFn: () => api.market(id), refetchInterval: 15_000 });
  const onchain = useOnchainMarkets([q.data?.onchain_pubkey]);
  const [reason, setReason] = useState("");
  const [disputeMsg, setDisputeMsg] = useState("");
  if (q.isError) return <Empty title="Market not found">It may have been removed. <Link to="/" className="underline underline-offset-2">Back to markets</Link></Empty>;
  if (!q.data) return <Skeleton rows={4} />;
  const m = q.data;
  const acct = m.onchain_pubkey ? onchain.data?.get(m.onchain_pubkey) : undefined;
  const p = acct ? marketState(acct).yesPrice : m.last_yes_price ?? m.initial_probability;
  const r = m.resolution;
  const points = [...m.snapshots, ...(acct ? [{ yes_price: p, at: new Date().toISOString() }] : [])];
  const opened = m.events.find((e) => e.kind === "market")?.at ?? m.snapshots[0]?.at ?? new Date().toISOString();

  return (
    <div className="rise grid gap-8 lg:grid-cols-[1fr_360px]">
      <div className="min-w-0">
        <Link to={m.story ? `/story/${m.story.id}` : "/"} className="inline-flex items-center gap-2 text-sm text-ink-2 transition-colors duration-150 hover:text-ink">
          <ArrowLeft size={16} strokeWidth={1.5} aria-hidden /> {m.story?.title ?? "Markets"}
        </Link>
        <div className="mt-6 flex flex-wrap items-center gap-3 text-sm text-ink-2">
          <span>{typeLabel(m)}</span>
          {m.story && m.template !== "PRICE_THRESHOLD" && <Stage stage={m.story.stage} />}
          {m.is_demo && <DemoTag />}
        </div>
        <h1 className="mt-3 font-display text-4xl font-bold uppercase leading-[0.98] tracking-[0.005em] text-balance sm:text-5xl">{m.question}</h1>
        <div className="mt-6 flex items-baseline gap-3">
          <span className="tnum font-display text-6xl font-bold leading-none text-accent">{pct(p)}</span>
          <span className="font-semibold text-ink-2">chance of yes</span>
          <span className="tnum ml-auto font-mono text-sm text-muted">{m.status === "live" ? timeLeft(m.close_time) : m.status}</span>
        </div>

        <Card className="mt-6"><PriceChart points={points} events={m.events} opening={m.initial_probability} openedAt={opened} /></Card>

        {r && (
          <Card className="mt-4">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-bold">{r.final ? "Result" : "Proposed result"}</h2>
              <span className={`font-mono text-sm ${r.outcome === "yes" ? "text-yes" : "text-no"}`}>{r.outcome.toUpperCase()} · {pct(r.confidence)} confidence</span>
            </div>
            {r.reasoning && <p className="mt-3 text-ink-2">{r.reasoning}</p>}
            {r.evidence_urls.length > 0 && (
              <ul className="mt-3 space-y-1 text-sm">{r.evidence_urls.map((u) => (
                <li key={u}><a className="inline-flex items-center gap-2 text-ink-2 transition-colors duration-150 hover:text-ink" href={u} target="_blank" rel="noreferrer"><ExternalLink size={14} strokeWidth={1.5} aria-hidden />{hostname(u)}</a></li>
              ))}</ul>
            )}
            <Dateline className="mt-4">Proposed by {r.proposer} · {utc(r.proposed_at)}{!r.final && ` · dispute window closes ${utc(r.dispute_until)}`}</Dateline>
            {!r.final && !r.disputed && new Date(r.dispute_until) > new Date() && (
              <div className="mt-4 flex gap-2">
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What is wrong, with a link" aria-label="Dispute reason"
                  className="h-10 flex-1 rounded-lg bg-sunk px-3 text-sm outline-none ring-1 ring-inset ring-line focus:ring-accent" />
                <button onClick={async () => { try { await api.dispute(m.id, reason); setDisputeMsg("Dispute filed. An admin will review it."); q.refetch(); } catch (e) { setDisputeMsg(String((e as Error).message)); } }}
                  className="h-10 rounded-lg px-4 text-sm text-no ring-1 ring-no/40 transition-colors duration-150 hover:bg-no/10">Dispute</button>
              </div>
            )}
            {r.disputed && <p className="mt-3 text-sm text-no">Disputed: {r.dispute_reason}</p>}
            {disputeMsg && <p className="mt-3 text-sm text-ink-2">{disputeMsg}</p>}
          </Card>
        )}

        <section className="mt-10">
          <h2 className="font-bold">How this settles</h2>
          <p className="mt-3 max-w-2xl text-ink-2">{m.rules_text}</p>
          <dl className="tnum mt-5 grid gap-x-8 gap-y-3 font-mono text-xs sm:grid-cols-2">
            <div><dt className="text-muted">Source</dt><dd className="mt-1 text-ink">{sourceName(m.resolution_source)}</dd></div>
            <div><dt className="text-muted">Deadline</dt><dd className="mt-1 text-ink">{utc(m.close_time)}</dd></div>
            <div><dt className="text-muted">Opening odds</dt><dd className="mt-1 text-ink">{pct(m.initial_probability)} · {METHOD[m.probability_method] ?? m.probability_method}</dd></div>
            {DRAFTED_BY[m.origin] && <div><dt className="text-muted">Question drafted by</dt><dd className="mt-1 text-ink">{DRAFTED_BY[m.origin]}</dd></div>}
          </dl>
          {m.onchain_pubkey && (
            <a href={explorerAddr(m.onchain_pubkey)} target="_blank" rel="noreferrer" className="mt-5 inline-flex items-center gap-2 font-mono text-xs text-muted transition-colors duration-150 hover:text-ink">
              pm-AMM market {m.onchain_pubkey.slice(0, 4)}…{m.onchain_pubkey.slice(-4)} <ExternalLink size={14} strokeWidth={1.5} aria-hidden />
            </a>
          )}
        </section>

        {m.children.length > 0 && (
          <section className="mt-10">
            <h2 className="mb-3 font-bold">Follow-up questions</h2>
            <div className="space-y-2">{m.children.map((c) => <MarketRow key={c.id} m={c} />)}</div>
          </section>
        )}
      </div>
      <div>
        <Card className="lg:sticky lg:top-24">
          {m.house ? (
            <div className="space-y-5">
              {isOpen(m) && (
                <div className="grid grid-cols-2 gap-2">
                  <OddsChip m={m} side="yes" label={m.option_label ?? "Yes"} price={p} />
                  {!m.option_label && <OddsChip m={m} side="no" label="No" price={1 - p} />}
                </div>
              )}
              <SlipBody />
            </div>
          ) : <TradePanel m={m} acct={acct} />}
        </Card>
      </div>
    </div>
  );
}
