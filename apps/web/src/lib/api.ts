import { ENGINE_URL } from "./config";

export type SourceT = { id: number; handle: string; name: string; calls: number; correct: number; score: number };
export type ResolutionT = {
  outcome: "yes" | "no"; confidence: number; evidence_urls: string[]; reasoning: string; proposer: string;
  proposed_at: string; dispute_until: string; disputed: boolean; dispute_reason: string; final: boolean;
  finalized_at: string | null; onchain_signature: string | null;
};
export type MarketT = {
  id: number; story_id: number; template: string; question: string; short_name: string; rules_text: string;
  resolution_source: string; close_time: string; initial_probability: number; probability_method: string;
  status: string; origin: string; prompt_version: string; parent_market_id: number | null; required_parent_outcome: string | null;
  onchain_pubkey: string | null; create_signature: string | null; last_yes_price: number | null; is_demo: boolean;
  claim_source: SourceT | null; resolution: ResolutionT | null;
  story?: { id: number; title: string; category: string; stage: string };
};
export type EventT = { kind: string; text: string; url: string; at: string };
export type StoryT = {
  id: number; title: string; category: string; stage: string; status: string; is_demo: boolean;
  created_at: string; updated_at: string; article_count: number; outlets: string[]; first_source: SourceT | null;
  markets: MarketT[];
  articles?: { id: number; title: string; url: string; outlet: string; summary: string; published_at: string }[];
  events?: EventT[]; ethics_flags?: string[];
};
export type MarketDetailT = MarketT & { snapshots: { yes_price: number; at: string }[]; events: EventT[]; children: MarketT[] };

async function req<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const res = await fetch(ENGINE_URL + path, {
    ...init,
    headers: { "content-type": "application/json", ...(token ? { "x-admin-token": token } : {}), ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new Error((await res.text()) || res.statusText);
  return res.json() as Promise<T>;
}

export const api = {
  stories: (category?: string) => req<StoryT[]>(`/stories?limit=150${category ? `&category=${category}` : ""}`),
  story: (id: number) => req<StoryT>(`/stories/${id}`),
  markets: (status = "live") => req<MarketT[]>(`/markets?status=${status}`),
  market: (id: number) => req<MarketDetailT>(`/markets/${id}`),
  leaderboard: () => req<SourceT[]>("/sources/leaderboard"),
  dispute: (id: number, reason: string) => req(`/markets/${id}/dispute`, { method: "POST", body: JSON.stringify({ reason }) }),
  admin: {
    drafts: (t: string) => req<MarketT[]>("/admin/drafts", {}, t),
    markets: (t: string) => req<MarketT[]>("/admin/markets", {}, t),
    approve: (t: string, id: number) => req(`/admin/markets/${id}/approve`, { method: "POST" }, t),
    reject: (t: string, id: number) => req(`/admin/markets/${id}/reject`, { method: "POST" }, t),
    propose: (t: string, id: number, outcome: "yes" | "no", evidence: string[], reasoning: string) =>
      req(`/admin/markets/${id}/propose`, { method: "POST", body: JSON.stringify({ outcome, evidence_urls: evidence, reasoning, confidence: 1 }) }, t),
    aiPropose: (t: string, id: number) => req(`/admin/markets/${id}/ai-propose`, { method: "POST" }, t),
    finalize: (t: string, id: number, outcome?: "yes" | "no") =>
      req(`/admin/markets/${id}/finalize`, { method: "POST", body: JSON.stringify(outcome ? { outcome } : {}) }, t),
    runCycle: (t: string) => req("/admin/run-cycle", { method: "POST" }, t),
    manual: (t: string, body: Record<string, unknown>) => req<MarketT>("/admin/markets/manual", { method: "POST", body: JSON.stringify(body) }, t),
  },
};
