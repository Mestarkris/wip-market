import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, type MarketT, type StoryT } from "../lib/api";
import { useOnchainMarkets } from "../lib/hooks";
import { clock } from "../lib/format";
import { decodeSlip, useSlip } from "../lib/slip";
import { isOpen } from "../components/MarketCard";
import { LeadStory, NewsRow, StoryCard } from "../components/NewsCard";
import { SlipBody } from "../components/SlipBody";
import { WinsTicker } from "../components/Wins";
import { Card, Empty, Skeleton } from "../components/ui";

const CATS = ["all", "politics", "crypto", "economy", "tech", "business", "entertainment", "sports"] as const;
type Cat = (typeof CATS)[number];

const shown = (m: MarketT) => m.status !== "draft" && m.status !== "rejected" && m.status !== "voided";
const upcoming = (m: MarketT) => m.status === "approved" || m.status === "locked";

/** Puts a shared slip (?slip=10y10,12n5) on this visitor's slip once the markets are known. */
function useSharedSlip(stories: StoryT[]) {
  const [params, setParams] = useSearchParams();
  const done = useRef(false);
  const { add, setOpen } = useSlip();
  useEffect(() => {
    const raw = params.get("slip");
    const markets = stories.flatMap((s) => s.markets);
    if (!raw || done.current || markets.length === 0) return;
    done.current = true;
    for (const leg of decodeSlip(raw)) {
      const m = markets.find((x) => x.id === leg.marketId);
      if (m && (m.onchain_pubkey || m.house) && isOpen(m)) {
        add({ marketId: m.id, marketPda: m.onchain_pubkey ?? "", price: m.last_yes_price ?? m.initial_probability, storyId: m.story_id, side: leg.side, usdc: leg.usdc,
          question: m.option_label ? `${m.group_title}: ${m.option_label}` : m.question });
      }
    }
    params.delete("slip");
    setParams(params, { replace: true });
    if (window.innerWidth < 1024) setOpen(true);
  }, [params, stories, add, setOpen, setParams]);
}

export function Feed() {
  const [cat, setCat] = useState<Cat>("all");
  const [more, setMore] = useState(false);
  const stories = useQuery({ queryKey: ["stories"], queryFn: () => api.stories(), refetchInterval: 30_000 });
  const all = useMemo(() => stories.data ?? [], [stories.data]);
  useSharedSlip(all);

  const liveKeys = all.flatMap((s) => s.markets.filter((m) => m.status === "live").map((m) => m.onchain_pubkey));
  const onchain = useOnchainMarkets(liveKeys);
  const acct = (m: MarketT) => (m.onchain_pubkey ? onchain.data?.get(m.onchain_pubkey) : undefined);

  const inCat = (s: StoryT) => cat === "all" || s.category === cat;
  const marketsOf = (s: StoryT) => s.markets.filter(shown);
  const openCount = (s: StoryT) => s.markets.filter(isOpen).length;
  // stories with a photo first, then the most widely covered, then the newest
  const rank = (a: StoryT, b: StoryT) => +!!b.image_url - +!!a.image_url || b.outlets.length - a.outlets.length
    || +new Date(b.updated_at) - +new Date(a.updated_at);

  const bettable = all.filter((s) => inCat(s) && s.markets.some((m) => isOpen(m) || upcoming(m))).sort(rank);
  const lead = bettable.find((s) => s.image_url && openCount(s) > 0) ?? bettable[0];
  const restAll = bettable.filter((s) => s !== lead);
  const rest = more ? restAll : restAll.slice(0, 12);
  const settled = all.filter((s) => inCat(s) && !bettable.includes(s) && s.markets.some((m) => m.resolution))
    .sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at)).slice(0, 4);
  const news = all.filter((s) => inCat(s) && !s.is_demo && marketsOf(s).length === 0)
    .sort((a, b) => b.outlets.length - a.outlets.length || +new Date(b.updated_at) - +new Date(a.updated_at)).slice(0, 16);

  const real = all.filter((s) => !s.is_demo);
  const outletCount = new Set(real.flatMap((s) => s.outlets)).size;
  const latest = real.reduce((t, s) => (s.updated_at > t ? s.updated_at : t), "");
  const liveTotal = all.flatMap((s) => s.markets).filter(isOpen).length;
  const catCount = (c: Cat) => all.filter((s) => c === "all" || s.category === c).flatMap((s) => s.markets).filter(isOpen).length;

  return (
    <div className="grid gap-8 lg:grid-cols-[168px_minmax(0,1fr)_340px]">
      <aside className="hidden lg:block">
        <nav className="sticky top-24" aria-label="Categories">
          <p className="mb-2 px-3 text-xs text-muted">Categories</p>
          <ul className="space-y-0.5">
            {CATS.map((c) => (
              <li key={c}>
                <button onClick={() => { setCat(c); setMore(false); }} aria-current={cat === c ? "true" : undefined}
                  className={`flex h-9 w-full items-center rounded-lg px-3 text-sm capitalize transition-colors duration-150 ${cat === c ? "bg-panel-2 text-ink" : "text-ink-2 hover:text-ink"}`}>
                  {c}<span className="tnum ml-auto font-mono text-xs text-muted">{catCount(c) || ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div className="min-w-0">
        <header className="mb-6">
          <h1 className="text-3xl font-medium leading-tight tracking-[-0.02em] sm:text-4xl">Call how today's news ends</h1>
          <p className="mt-3 max-w-xl text-ink-2">Real headlines, each with questions you can back. Tap the odds to pick, combine picks for a bigger multiplier, and winnings land in your wallet on their own.</p>
          <p className="tnum mt-4 flex flex-wrap items-center gap-x-2 font-mono text-xs text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-yes" aria-hidden />
            <span>{liveTotal} open questions</span><span>· {real.length} stories from {outletCount} outlets</span>
            {latest && <span>· last report {clock(latest)}</span>}
          </p>
        </header>

        <div className="-mx-4 mb-6 flex gap-1 overflow-x-auto px-4 lg:hidden" role="group" aria-label="Category">
          {CATS.map((c) => (
            <button key={c} onClick={() => setCat(c)} aria-pressed={cat === c}
              className={`h-8 shrink-0 rounded-lg px-3 text-sm capitalize transition-colors duration-150 ${cat === c ? "bg-panel-2 text-ink ring-1 ring-line-strong" : "text-ink-2"}`}>{c}</button>
          ))}
        </div>

        <WinsTicker />

        {stories.isLoading ? <Skeleton rows={3} /> : stories.isError ? (
          <Empty title="The news engine is not answering">It may be restarting. This page tries again every 30 seconds.</Empty>
        ) : (
          <div className="rise space-y-12">
            {lead ? (
              <section className="space-y-4" aria-label="Open questions">
                <LeadStory s={lead} markets={marketsOf(lead)} acct={acct} />
                {rest.length > 0 && <div className="grid gap-4 sm:grid-cols-2">{rest.map((s) => <StoryCard key={s.id} s={s} markets={marketsOf(s)} acct={acct} />)}</div>}
                {restAll.length > rest.length && (
                  <button onClick={() => setMore(true)} className="h-10 w-full rounded-xl text-sm text-ink-2 ring-1 ring-line transition-colors duration-150 hover:bg-panel-2 hover:text-ink">
                    Show {restAll.length - rest.length} more stories
                  </button>
                )}
              </section>
            ) : <Empty title="No open questions in this category">New questions open as stories are approved. The latest reports are below.</Empty>}

            {news.length > 0 && (
              <section>
                <div className="mb-4 flex flex-wrap items-end gap-x-3 gap-y-1">
                  <h2 className="text-lg font-medium">Latest reports</h2>
                  <span className="pb-px text-sm text-muted">No question on these yet</span>
                </div>
                <ul className="grid divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel xl:grid-cols-2 xl:divide-y-0">
                  {news.map((s) => <NewsRow key={s.id} s={s} />)}
                </ul>
              </section>
            )}

            {settled.length > 0 && (
              <section>
                <h2 className="mb-4 text-lg font-medium">Recently settled</h2>
                <div className="grid gap-4 sm:grid-cols-2">{settled.map((s) => <StoryCard key={s.id} s={s} markets={marketsOf(s)} acct={acct} />)}</div>
              </section>
            )}
          </div>
        )}
      </div>

      <aside className="hidden lg:block">
        <Card className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto"><SlipBody /></Card>
      </aside>
    </div>
  );
}
