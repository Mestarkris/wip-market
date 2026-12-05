import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type MarketT } from "../lib/api";
import { pct, timeLeft } from "../lib/format";
import { typeLabel } from "../components/MarketCard";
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
        <div><h1 className="font-display text-4xl font-bold uppercase leading-none">Admin</h1><p className="mt-1 text-ink-2">Approve drafted questions, then propose and finalize results</p></div>
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Admin token" aria-label="Admin token" className="ml-auto h-9 rounded-lg border border-line bg-panel-2 px-3 font-mono text-sm outline-none focus:border-accent" />
        <button disabled={!token} onClick={() => act(() => api.admin.runCycle(token), "News cycle done")} className="h-9 press rounded-lg bg-panel-2 px-3 text-sm font-semibold hover:bg-panel-3 disabled:opacity-50">Run news cycle now</button>
      </div>
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
      {!token ? <Empty title="Enter the admin token" /> : drafts.isError ? <Empty title="Token rejected or engine offline" /> : (
        <>
          <section>
            <h2 className="mb-3 font-bold">Approval queue <span className="tnum font-mono text-sm text-muted">{drafts.data?.length ?? 0}</span></h2>
            <div className="space-y-3">
              {(drafts.data ?? []).map((m) => <DraftCard key={m.id} m={m} onApprove={() => act(() => api.admin.approve(token, m.id), "Approved: the keeper will open it on-chain")} onReject={() => act(() => api.admin.reject(token, m.id), "Rejected")} />)}
              {drafts.data?.length === 0 && <p className="text-sm text-ink-2">Nothing waiting for approval</p>}
            </div>
          </section>
          <section>
            <h2 className="mb-3 font-bold">Markets</h2>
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
      <div className="flex flex-wrap gap-2 text-xs text-muted"><Tag>{typeLabel(m)}</Tag><Tag>{m.origin}</Tag>{m.parent_market_id && <Tag>follow-up if #{m.parent_market_id} = {m.required_parent_outcome}</Tag>}<span>opens at {pct(m.initial_probability)}</span><span>{timeLeft(m.close_time)}</span></div>
      <p className="mt-2 font-semibold">{m.question}</p>
      <p className="mt-1 text-sm text-muted">{m.story?.title}</p>
      <p className="mt-2 text-sm">{m.rules_text}</p>
      <p className="mt-1 font-mono text-xs text-muted">Source: {m.resolution_source}</p>
      <div className="mt-3 flex gap-2"><button onClick={onApprove} className="h-8 rounded-lg bg-yes/15 px-3 text-sm font-semibold text-yes transition-colors duration-150 hover:bg-yes/25">Approve</button><button onClick={onReject} className="h-8 rounded-lg bg-no/10 px-3 text-sm text-no transition-colors duration-150 hover:bg-no/20">Reject</button></div>
    </Card>
  );
}

function ManageCard({ m, token, act }: { m: MarketT; token: string; act: (fn: () => Promise<unknown>, ok: string) => void }) {
  const [evidence, setEvidence] = useState("");
  const r = m.resolution;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted"><Tag>#{m.id}</Tag><Tag>{m.status}</Tag>{m.is_demo && <DemoTag />}<span>{timeLeft(m.close_time)}</span>{m.onchain_pubkey ? <span className="font-mono">on-chain</span> : <span className="font-mono">waiting for keeper</span>}</div>
      <p className="mt-2 font-semibold">{m.question}</p>
      {m.status === "live" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="Evidence URL" className="h-8 min-w-0 flex-1 rounded-lg bg-sunk px-3 text-sm outline-none ring-1 ring-inset ring-line focus:ring-accent" />
          <button onClick={() => act(() => api.admin.propose(token, m.id, "yes", evidence ? [evidence] : [], "Admin proposal"), "Proposed YES")} className="h-8 rounded-lg bg-yes/15 px-3 text-sm text-yes">Propose YES</button>
          <button onClick={() => act(() => api.admin.propose(token, m.id, "no", evidence ? [evidence] : [], "Admin proposal"), "Proposed NO")} className="h-8 rounded-lg bg-no/10 px-3 text-sm text-no">Propose NO</button>
          <button onClick={() => act(() => api.admin.aiPropose(token, m.id), "AI resolver ran")} className="h-8 rounded-lg bg-panel-2 px-3 text-sm font-semibold">Ask the resolver</button>
        </div>
      )}
      {r && !r.final && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span>Proposed {r.outcome.toUpperCase()}{r.disputed ? " · DISPUTED" : ""} · window ends {new Date(r.dispute_until).toLocaleTimeString()}</span>
          <button onClick={() => act(() => api.admin.finalize(token, m.id), "Finalized")} className="h-8 rounded-lg bg-accent px-3 text-sm font-semibold text-accent-ink">Finalize</button>
          {r.disputed && <button onClick={() => act(() => api.admin.finalize(token, m.id, r.outcome === "yes" ? "no" : "yes"), "Overturned")} className="h-8 rounded-lg bg-panel-2 px-3 font-semibold">Overturn to {r.outcome === "yes" ? "NO" : "YES"}</button>}
        </div>
      )}
      {r?.final && <p className="mt-2 text-sm text-muted">Final {r.outcome.toUpperCase()} · {r.onchain_signature ? "settled on-chain" : "keeper settles after the market's end time"}</p>}
    </Card>
  );
}

function DemoForm({ token, act }: { token: string; act: (fn: () => Promise<unknown>, ok: string) => void }) {
  const [f, setF] = useState({ story_title: "", question: "", rules_text: "", resolution_source: "", minutes_open: 30, initial_probability: 0.5, source_handle: "", follow_up_question: "", category: "crypto", image_url: "", options: "" });
  const set = (k: string, v: string | number) => setF({ ...f, [k]: v });
  return (
    <Card>
      <h2 className="font-bold">Create a demo market by hand</h2>
      <p className="mt-1 text-sm text-ink-2">For walkthroughs and testing. Marked as demo everywhere it appears</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {([["story_title", "Story headline"], ["question", "Question (ends with ?)"], ["rules_text", "Rules: what counts as YES"], ["resolution_source", "Resolution source"], ["source_handle", "First source (e.g. @leaker)"], ["follow_up_question", "Optional follow-up if YES"], ["image_url", "Photo URL (https)"], ["category", "Category (politics, crypto…)"]] as const).map(([k, label]) => (
          <input key={k} value={f[k]} onChange={(e) => set(k, e.target.value)} placeholder={label} className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm" />
        ))}
        <textarea value={f.options} onChange={(e) => set("options", e.target.value)} rows={3} placeholder={"Multiple choice: one option per line with its chance\nLabour, 50\nReform, 30"}
          className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm sm:col-span-2" />
        <label className="text-sm text-muted">Minutes open <input type="number" min={10} value={f.minutes_open} onChange={(e) => set("minutes_open", Number(e.target.value))} className="ml-2 w-20 rounded-lg border border-line bg-panel-2 px-2 py-1" /></label>
        <label className="text-sm text-muted">Opening YES % <input type="number" min={5} max={95} value={Math.round(f.initial_probability * 100)} onChange={(e) => set("initial_probability", Number(e.target.value) / 100)} className="ml-2 w-20 rounded-lg border border-line bg-panel-2 px-2 py-1" /></label>
      </div>
      <button className="mt-4 h-9 rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink" onClick={() => {
        const options = f.options.split("\n").map((l) => l.split(",")).filter((p) => p[0]?.trim())
          .map(([label, chance]) => ({ label: label.trim(), probability: Math.max(1, Number(chance) || 10) / 100 }));
        act(() => api.admin.manual(token, { ...f, source_handle: f.source_handle || "demo.wip", follow_up_question: f.follow_up_question || null,
          options: options.length >= 2 ? options : null }), options.length >= 2 ? `${options.length} options approved: the keeper opens one market per option` : "Demo market approved: the keeper will open it");
      }}>Create</button>
    </Card>
  );
}
