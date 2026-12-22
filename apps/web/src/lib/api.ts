import { create } from "zustand";
import { engineUrl, forgetEngineUrl, SAVED_NEWS } from "./config";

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
  group_title: string | null; option_label: string | null; house: boolean; created_at?: string;
  /** Wikipedia reader questions: points only, because anyone can add page views */
  free_play?: boolean; cheat_usd?: number | null; cheat_label?: string; recipe_hash?: string; seal_sig?: string | null;
  claim_source: SourceT | null; resolution: ResolutionT | null;
  story?: { id: number; title: string; category: string; stage: string; image_url?: string };
};
export type EventT = { kind: string; text: string; url: string; at: string };
export type StoryT = {
  id: number; title: string; category: string; stage: string; status: string; is_demo: boolean;
  image_url: string; summary: string; created_at: string; updated_at: string; article_count: number; outlets: string[]; first_source: SourceT | null;
  markets: MarketT[];
  articles?: { id: number; title: string; url: string; outlet: string; summary: string; image_url: string; published_at: string }[];
  events?: EventT[]; ethics_flags?: string[];
};
export type MarketDetailT = MarketT & { snapshots: { yes_price: number; at: string }[]; events: EventT[]; children: MarketT[] };

export type ComboLegT = {
  market_id: number; question: string; option_label: string | null; group_title: string | null; story_id: number;
  side: "yes" | "no"; price: number; odds: number; result: "pending" | "won" | "lost" | "void";
};
export type ComboT = {
  id: number; wallet: string; stake: number; odds: number; potential_payout: number; payout: number | null;
  status: "quoted" | "open" | "settled" | "paying" | "paid" | "expired"; result: "pending" | "won" | "lost" | "void" | "refund" | "cashout";
  expires_at: string; deposit_sig: string | null; payout_sig: string | null; created_at: string; settled_at: string | null;
  paid_at: string | null; memo: string; legs: ComboLegT[];
};
export type ComboConfigT = { house: string; mint: string; edge: number; max_payout: number; max_odds: number; min_legs: number; max_legs: number; quote_secs: number };
export type DailyOptionT = { market_id: number; label: string; price: number; odds: number; base_odds: number; status: string; result: string };
export type DailyT = {
  day: string; boost: number; boosted_market_id: number; group_title: string; close_time: string; rules_text: string; status: string;
  story: { id: number; title: string; category: string; image_url: string }; options: DailyOptionT[];
};
export type PlayerStatsT = {
  points: number; won: number; lost: number; streak: number; today_market_id: number | null; free_play_ids?: number[];
  history: { day: string; market_id: number; label: string; question: string; result: string }[];
};
export type PlayerT = { wallet: string; points: number; won: number; lost: number; streak: number };
export type CashoutT = { value: number | null; reason: string; message: string | null };
export type StatT = { bets: number; staked: number };
export type QuestionOptionT = MarketT & { history: { p: number; at: string }[]; bets: number; staked: number };
export type ActivityT = { at: string; wallet: string; market_id: number; label: string; side: "yes" | "no"; odds: number; stake: number; picks: number; result: string };
export type IntegrityT = {
  recipe: string; recipe_hash: string; matches: boolean; seal_sig: string | null; sealed_at: string | null; memo_prefix: string;
  cheat_usd: number | null; cheat_label: string; free_play: boolean; threshold_usd: number; multiple: number;
};
export type QuestionT = { story: StoryT; title: string; options: QuestionOptionT[]; activity: ActivityT[]; integrity?: IntegrityT };
export type WinT = { id: number; wallet: string; payout: number; odds: number; legs: number; paid_at: string; payout_sig: string };

async function req<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const base = await engineUrl();
  let res: Response;
  try {
    res = await fetch(base + path, {
      ...init,
      headers: { "content-type": "application/json", ...(token ? { "x-admin-token": token } : {}), ...(init.headers ?? {}) },
    });
  } catch (e) {
    forgetEngineUrl();
    throw e;
  }
  if (!res.ok) {
    const text = await res.text();
    let detail = text;
    try { const j = JSON.parse(text); detail = typeof j.detail === "string" ? j.detail : text; } catch { /* plain text */ }
    throw new Error(detail || res.statusText);
  }
  return res.json() as Promise<T>;
}

/** When the news on screen is the saved copy, the time it was saved; null while the engine answers. */
export const useSavedNews = create<{ at: string | null }>(() => ({ at: null }));
const LIVE_WAIT_MS = 10_000;
const FIRST_WAIT_MS = 2_500;      // a first visit has an empty page, so it reaches for the saved copy sooner
let answered = false;

/** The live answer, or the same thing from the saved copy of the news when the engine is down or too slow. */
async function liveOrSaved<T>(path: string, pick: (stories: StoryT[]) => T | undefined): Promise<T> {
  const live = req<T>(path, { signal: AbortSignal.timeout(LIVE_WAIT_MS) });
  live.catch(() => {});      // it may fail after the saved copy is already on screen
  const useLive = async () => {
    const v = await live;
    answered = true;
    useSavedNews.setState({ at: null });
    return v;
  };
  const late = Symbol();
  const wait = new Promise<typeof late>((r) => setTimeout(() => r(late), answered ? LIVE_WAIT_MS : FIRST_WAIT_MS));
  try {
    const first = await Promise.race([live, wait]);
    if (first !== late) return await useLive();
  } catch { forgetEngineUrl(); }
  try {
    const r = await fetch(SAVED_NEWS, { signal: AbortSignal.timeout(15_000) });
    const saved = await r.json() as { saved_at: string; stories: StoryT[] };
    const found = pick(saved.stories);
    if (found === undefined) return await useLive();
    answered = true;
    useSavedNews.setState({ at: saved.saved_at });
    return found;
  } catch { return useLive(); }
}

/** How often to ask again: sooner while the saved copy is on screen, so live prices return quickly. */
export const newsRefresh = () => (useSavedNews.getState().at ? 8_000 : 30_000);

export const api = {
  stories: (category?: string) => liveOrSaved<StoryT[]>(`/stories?limit=150${category ? `&category=${category}` : ""}`,
    (all) => category ? all.filter((s) => s.category === category) : all),
  story: (id: number) => liveOrSaved<StoryT>(`/stories/${id}`, (all) => all.find((s) => s.id === id)),
  markets: (status = "live") => req<MarketT[]>(`/markets?status=${status}`),
  market: (id: number) => req<MarketDetailT>(`/markets/${id}`),
  leaderboard: () => req<SourceT[]>("/sources/leaderboard"),
  combos: {
    config: () => req<ComboConfigT>("/combos/config"),
    quote: (wallet: string, stake: number, legs: { market_id: number; side: "yes" | "no" }[]) =>
      req<ComboT>("/combos/quote", { method: "POST", body: JSON.stringify({ wallet, stake, legs }) }),
    pay: (id: number, signature: string) => req<ComboT>(`/combos/${id}/pay`, { method: "POST", body: JSON.stringify({ signature }) }),
    mine: (wallet: string) => req<ComboT[]>(`/combos?wallet=${wallet}`),
    wins: () => req<WinT[]>("/wins"),
  },
  stats: () => req<Record<string, StatT>>("/stats/markets"),
  question: (id: number) => req<QuestionT>(`/questions/${id}`),
  daily: () => req<DailyT | null>("/daily"),
  dailyMessage: (marketId: number) => req<{ message: string }>(`/daily/message?market_id=${marketId}`),
  dailyPick: (wallet: string, marketId: number, signature: string) =>
    req<PlayerStatsT>("/daily/pick", { method: "POST", body: JSON.stringify({ wallet, market_id: marketId, signature }) }),
  dailyMe: (wallet: string) => req<PlayerStatsT>(`/daily/me?wallet=${wallet}`),
  playMessage: (marketId: number) => req<{ message: string }>(`/play/message?market_id=${marketId}`),
  playPick: (wallet: string, marketId: number, signature: string) =>
    req<PlayerStatsT>("/play/pick", { method: "POST", body: JSON.stringify({ wallet, market_id: marketId, signature }) }),
  players: () => req<PlayerT[]>("/players"),
  cashoutQuote: (id: number) => req<CashoutT>(`/combos/${id}/cashout`),
  cashout: (id: number, value: number, signature: string) =>
    req<ComboT>(`/combos/${id}/cashout`, { method: "POST", body: JSON.stringify({ value, signature }) }),
  flash: () => req<{ open: MarketT[]; recent: MarketT[] }>("/flash"),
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
