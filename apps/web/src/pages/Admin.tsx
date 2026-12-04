import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type MarketT } from "../lib/api";
import { pct, timeLeft } from "../lib/format";
import { Card, DemoTag, Empty, Tag } from "../components/ui";

function useToken() {
  const [t, set] = useState(() => { try { return localStorage.getItem("wip-admin") ?? ""; } catch { return ""; } });
  return [t, (v: string) => { set(v); try { localStorage.setItem("wip-admin", v); } catch { /* ignore */ } }] as const;
}

export function Admin() {
  const [token, setToken] = useToken();
  const qc = useQueryClient();
  const drafts = useQuery({ queryKey: ["drafts", token], queryFn: () => api.admin.drafts(token), enabled: !!token, refetchInterval: 15_000 });
  const markets = useQuery({ queryKey: ["admin-markets", token], queryFn: () => api.admin.markets(token), enabled: !!token, refetchInterval: 15_000 });
  const [msg, setMsg] = useState("");
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg("Working…");
    try { await fn(); setMsg(ok); qc.invalidateQueries(); } catch (e) { setMsg(String((e as Error).message)); }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div><h1 className="text-2xl font-bold">Admin</h1><p className="text-sm text-muted">Approve AI-drafted markets, propose and finalize results.</p></div>
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Admin token" className="ml-auto rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm" />
        <button disabled={!token} onClick={() => act(() => api.admin.runCycle(token), "News cycle done")} className="rounded-lg border border-line px-3 py-2 text-sm">Run news cycle now</button>
      </div>
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
      {!token ? <Empty title="Enter the admin token" /> : drafts.isError ? <Empty title="Token rejected or engine offline" /> : (
        <>
          <section>
            <h2 className="mb-3 font-semibold">Approval queue ({drafts.data?.length ?? 0})</h2>
            <div className="space-y-3">
              {(drafts.data ?? []).map((m) => <DraftCard key={m.id} m={m} onApprove={() => act(() => api.admin.approve(token, m.id), "Approved: the keeper will open it on-chain")} onReject={() => act(() => api.admin.reject(token, m.id), "Rejected")} />)}
              {drafts.data?.length === 0 && <p className="text-sm text-muted">Queue is empty.</p>}
            </div>
          </section>
          <section>
            <h2 className="mb-3 font-semibold">Markets</h2>
            <div className="space-y-3">{(markets.data ?? []).map((m) => <ManageCard key={m.id} m={m} token={token} act={act} />)}</div>
          </section>
          <DemoForm token={token} act={act} />
        </>
      )}
    </div>
  );
}

function DraftCard({ m, onApprove, onReject }: { m: MarketT; onApprove: () => void; onReject: () => void }) {
  return (
    <Card>
      <div className="flex flex-wrap gap-2 text-xs text-muted"><Tag>{m.template}</Tag><Tag>{m.origin}</Tag>{m.parent_market_id && <Tag>follow-up if #{m.parent_market_id} = {m.required_parent_outcome}</Tag>}<span>opens at {pct(m.initial_probability)}</span><span>{timeLeft(m.close_time)}</span></div>
      <p className="mt-2 font-medium">{m.question}</p>
      <p className="mt-1 text-sm text-muted">{m.story?.title}</p>
      <p className="mt-2 text-sm">{m.rules_text}</p>
      <p className="mt-1 text-xs text-muted">Source: {m.resolution_source}</p>
      <div className="mt-3 flex gap-2"><button onClick={onApprove} className="rounded-lg bg-yes/20 px-3 py-1.5 text-sm font-semibold text-yes">Approve</button><button onClick={onReject} className="rounded-lg bg-no/15 px-3 py-1.5 text-sm text-no">Reject</button></div>
    </Card>
  );
}

function ManageCard({ m, token, act }: { m: MarketT; token: string; act: (fn: () => Promise<unknown>, ok: string) => void }) {
  const [evidence, setEvidence] = useState("");
  const r = m.resolution;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted"><Tag>#{m.id}</Tag><Tag>{m.status}</Tag>{m.is_demo && <DemoTag />}<span>{timeLeft(m.close_time)}</span>{m.onchain_pubkey ? <span>on-chain ✓</span> : <span>waiting for keeper</span>}</div>
      <p className="mt-2 font-medium">{m.question}</p>
      {m.status === "live" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="Evidence URL" className="min-w-0 flex-1 rounded-lg border border-line bg-panel-2 px-3 py-1.5 text-sm" />
          <button onClick={() => act(() => api.admin.propose(token, m.id, "yes", evidence ? [evidence] : [], "Admin proposal"), "Proposed YES")} className="rounded-lg bg-yes/20 px-3 py-1.5 text-sm text-yes">Propose YES</button>
          <button onClick={() => act(() => api.admin.propose(token, m.id, "no", evidence ? [evidence] : [], "Admin proposal"), "Proposed NO")} className="rounded-lg bg-no/15 px-3 py-1.5 text-sm text-no">Propose NO</button>
          <button onClick={() => act(() => api.admin.aiPropose(token, m.id), "AI resolver ran")} className="rounded-lg border border-line px-3 py-1.5 text-sm">Ask AI resolver</button>
        </div>
      )}
      {r && !r.final && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span>Proposed {r.outcome.toUpperCase()}{r.disputed ? " · DISPUTED" : ""} · window ends {new Date(r.dispute_until).toLocaleTimeString()}</span>
          <button onClick={() => act(() => api.admin.finalize(token, m.id), "Finalized")} className="rounded-lg bg-accent px-3 py-1.5 font-semibold text-black">Finalize</button>
          {r.disputed && <button onClick={() => act(() => api.admin.finalize(token, m.id, r.outcome === "yes" ? "no" : "yes"), "Overturned")} className="rounded-lg border border-line px-3 py-1.5">Overturn to {r.outcome === "yes" ? "NO" : "YES"}</button>}
        </div>
      )}
      {r?.final && <p className="mt-2 text-sm text-muted">Final {r.outcome.toUpperCase()} · {r.onchain_signature ? "settled on-chain" : "keeper settles after the market's end time"}</p>}
    </Card>
  );
}

function DemoForm({ token, act }: { token: string; act: (fn: () => Promise<unknown>, ok: string) => void }) {
  const [f, setF] = useState({ story_title: "", question: "", rules_text: "", resolution_source: "", minutes_open: 30, initial_probability: 0.5, source_handle: "", follow_up_question: "", category: "crypto" });
  const set = (k: string, v: string | number) => setF({ ...f, [k]: v });
  return (
    <Card>
      <h2 className="font-semibold">Create a DEMO market by hand</h2>
      <p className="text-sm text-muted">For demos and testing. Labeled DEMO everywhere.</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {([["story_title", "Story headline"], ["question", "Question (ends with ?)"], ["rules_text", "Rules: what counts as YES"], ["resolution_source", "Resolution source"], ["source_handle", "First source (e.g. @leaker)"], ["follow_up_question", "Optional follow-up if YES"]] as const).map(([k, label]) => (
          <input key={k} value={f[k]} onChange={(e) => set(k, e.target.value)} placeholder={label} className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm" />
        ))}
        <label className="text-sm text-muted">Minutes open <input type="number" min={10} value={f.minutes_open} onChange={(e) => set("minutes_open", Number(e.target.value))} className="ml-2 w-20 rounded-lg border border-line bg-panel-2 px-2 py-1" /></label>
        <label className="text-sm text-muted">Opening YES % <input type="number" min={5} max={95} value={Math.round(f.initial_probability * 100)} onChange={(e) => set("initial_probability", Number(e.target.value) / 100)} className="ml-2 w-20 rounded-lg border border-line bg-panel-2 px-2 py-1" /></label>
      </div>
      <button className="mt-3 rounded-lg bg-accent px-4 py-2 font-semibold text-black" onClick={() => act(() => api.admin.manual(token, { ...f, source_handle: f.source_handle || "demo.wip", follow_up_question: f.follow_up_question || null }), "Demo market approved: the keeper will open it")}>Create</button>
    </Card>
  );
}
