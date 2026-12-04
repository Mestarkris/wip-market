import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useOnchainMarkets } from "../lib/hooks";
import { marketState } from "../lib/pm";
import { explorerAddr } from "../lib/config";
import { pct, timeLeft } from "../lib/format";
import { PriceChart } from "../components/PriceChart";
import { TradePanel } from "../components/TradePanel";
import { MarketRow } from "../components/MarketCard";
import { Card, DemoTag, StageBadge, Tag } from "../components/ui";

export function Market() {
  const id = Number(useParams().id);
  const q = useQuery({ queryKey: ["market", id], queryFn: () => api.market(id), refetchInterval: 15_000 });
  const onchain = useOnchainMarkets([q.data?.onchain_pubkey]);
  const [reason, setReason] = useState("");
  const [disputeMsg, setDisputeMsg] = useState("");
  if (!q.data) return <p className="text-muted">{q.isError ? "Market not found." : "Loading…"}</p>;
  const m = q.data;
  const acct = m.onchain_pubkey ? onchain.data?.get(m.onchain_pubkey) : undefined;
  const p = acct ? marketState(acct).yesPrice : m.last_yes_price ?? m.initial_probability;
  const r = m.resolution;
  const points = [...m.snapshots, ...(acct ? [{ yes_price: p, at: new Date().toISOString() }] : [])];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="space-y-4">
        {m.story && <Link to={`/story/${m.story.id}`} className="flex items-center gap-2 text-sm text-muted hover:text-accent"><StageBadge stage={m.story.stage} /> {m.story.title}</Link>}
        <h1 className="text-2xl font-bold leading-tight">{m.question}</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <span className="text-3xl font-bold text-yes">{pct(p)}</span><span>chance of YES</span>
          <Tag>{m.template.toLowerCase().replace("_", " ")}</Tag>{m.is_demo && <DemoTag />}
          <span>{m.status === "live" ? timeLeft(m.close_time) : m.status}</span>
        </div>
        <Card><PriceChart points={points} events={m.events} /><p className="mt-1 text-xs text-muted">Gold markers are storyline events. Hover to see the news behind each move.</p></Card>
        <Card>
          <h2 className="font-semibold">Rules</h2>
          <p className="mt-1 text-sm">{m.rules_text}</p>
          <p className="mt-2 text-sm text-muted">Resolution source: {m.resolution_source} · Deadline {new Date(m.close_time).toLocaleString()}</p>
          <p className="mt-1 text-xs text-muted">Opening odds: {pct(m.initial_probability)} ({m.probability_method.replace("_", " ")}) · drafted by {m.origin}{m.prompt_version ? ` (${m.prompt_version})` : ""}</p>
          {m.onchain_pubkey && <a href={explorerAddr(m.onchain_pubkey)} target="_blank" rel="noreferrer" className="mt-1 block text-xs text-muted underline">pm-AMM market {m.onchain_pubkey.slice(0, 8)}…</a>}
        </Card>
        {r && (
          <Card>
            <h2 className="font-semibold">Resolution {r.final ? "(final)" : "(proposed, open for dispute)"}</h2>
            <p className="mt-1 text-sm">Outcome <b className={r.outcome === "yes" ? "text-yes" : "text-no"}>{r.outcome.toUpperCase()}</b> · {Math.round(r.confidence * 100)}% confidence · by {r.proposer}</p>
            {r.reasoning && <p className="mt-1 text-sm text-muted">{r.reasoning}</p>}
            <ul className="mt-2 text-sm">{r.evidence_urls.map((u) => <li key={u}><a className="underline" href={u} target="_blank" rel="noreferrer">{u}</a></li>)}</ul>
            {!r.final && !r.disputed && new Date(r.dispute_until) > new Date() && (
              <div className="mt-3 flex gap-2">
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this wrong? Link evidence." className="flex-1 rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm" />
                <button onClick={async () => { try { await api.dispute(m.id, reason); setDisputeMsg("Dispute filed. An admin will review."); q.refetch(); } catch (e) { setDisputeMsg(String((e as Error).message)); } }} className="rounded-lg border border-no px-3 text-sm text-no">Dispute</button>
              </div>
            )}
            {r.disputed && <p className="mt-2 text-sm text-no">Disputed: {r.dispute_reason}</p>}
            {disputeMsg && <p className="mt-2 text-sm text-muted">{disputeMsg}</p>}
          </Card>
        )}
        {m.children.length > 0 && <div><h2 className="mb-2 font-semibold">Follow-up markets</h2><div className="space-y-2">{m.children.map((c) => <MarketRow key={c.id} m={c} />)}</div></div>}
      </div>
      <div><Card className="lg:sticky lg:top-20"><TradePanel m={m} acct={acct} /></Card></div>
    </div>
  );
}
