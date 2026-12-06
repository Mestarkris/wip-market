import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, type MarketT, type StoryT } from "../lib/api";
import { useOnchainMarkets } from "../lib/hooks";
import { decodeSlip, useSlip } from "../lib/slip";
import { isOpen } from "../components/MarketCard";
import { EventRow, LeadStory, NewsRow } from "../components/NewsCard";
import { CATEGORIES } from "../lib/categories";
import { SlipBody } from "../components/SlipBody";
import { WinsTicker } from "../components/Wins";
import { DailyCard, FlashBoard, LuckySpin, Pulse } from "../components/Casino";
import { Empty, Skeleton } from "../components/ui";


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
    if (window.innerWidth < 1280) setOpen(true);
  }, [params, stories, add, setOpen, setParams]);
}

/** One category's open stories under a league-style header. */
function Group({ cat, stories, acct, marketsOf }: { cat: string; stories: StoryT[]; acct: (m: MarketT) => unknown; marketsOf: (s: StoryT) => MarketT[] }) {
  const meta = CATEGORIES.find(([c]) => c === cat);
  const Icon = meta?.[2];
  const open = stories.flatMap((s) => s.markets).filter(isOpen).length;
  return (
    <section aria-label={meta?.[1] ?? cat} className="overflow-hidden rounded-xl bg-panel">
      <header className="flex h-12 items-center gap-2 border-b border-line px-4">
        {Icon && <Icon size={18} strokeWidth={1.75} className="text-accent" aria-hidden />}
        <h2 className="text-sm font-bold capitalize">{meta?.[1] ?? cat}</h2>
        <span className="tnum text-xs font-semibold text-muted">{open} open</span>
        <Link to={`/?c=${cat}`} className="ml-auto text-xs font-semibold text-ink-2 transition-colors duration-150 hover:text-accent">View all</Link>
      </header>
      <div className="stagger divide-y divide-line">{stories.map((s) => <EventRow key={s.id} s={s} markets={marketsOf(s)} acct={acct} />)}</div>
    </section>
  );
}

function CategoryStrip({ cat, count }: { cat: string; count: (c: string) => number }) {
  const items: [string, string][] = [["all", "All"], ...CATEGORIES.map(([c, l]) => [c, l] as [string, string])];
  return (
    <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 lg:hidden" role="group" aria-label="Category">
      {items.map(([c, label]) => (
        <Link key={c} to={c === "all" ? "/" : `/?c=${c}`} aria-current={cat === c ? "true" : undefined}
          className={`press flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-[13px] font-semibold ${cat === c ? "bg-accent text-accent-ink" : "bg-panel text-ink-2 hover:bg-panel-2 hover:text-ink"}`}>
          {label}{count(c) > 0 && <span className={`tnum text-[11px] ${cat === c ? "text-accent-ink/70" : "text-muted"}`}>{count(c)}</span>}
        </Link>
      ))}
    </div>
  );
}

export function Feed() {
  const [params] = useSearchParams();
  const cat = params.get("c") ?? "all";
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [cat]);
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
  const perGroup = cat === "all" ? (more ? 99 : 4) : (more ? 999 : 16);
  const order = cat === "all" ? CATEGORIES.map(([c]) => c) : [cat];
  const groups = order.map((c) => [c, restAll.filter((s) => s.category === c)] as const).filter(([, ss]) => ss.length > 0)
    .sort((a, b) => b[1].length - a[1].length);
  const hidden = groups.reduce((n, [, ss]) => n + Math.max(0, ss.length - perGroup), 0);
  const settled = all.filter((s) => inCat(s) && !bettable.includes(s) && s.markets.some((m) => m.resolution))
    .sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at)).slice(0, 4);
  const news = all.filter((s) => inCat(s) && !s.is_demo && marketsOf(s).length === 0)
    .sort((a, b) => b.outlets.length - a.outlets.length || +new Date(b.updated_at) - +new Date(a.updated_at)).slice(0, 12);
  const byId = useMemo(() => new Map(all.flatMap((s) => s.markets).map((m) => [m.id, m])), [all]);
  const catCount = (c: string) => all.filter((s) => c === "all" || s.category === c).flatMap((s) => s.markets).filter(isOpen).length;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0">
        <CategoryStrip cat={cat} count={catCount} />
        {stories.isLoading ? <Skeleton rows={4} /> : stories.isError ? (
          <Empty title="The news engine is not answering">It may be restarting. This page tries again every 30 seconds</Empty>
        ) : (
          <div className="space-y-6">
            <Pulse stories={all.filter(inCat)} />
            {lead ? <div className="rise"><LeadStory s={lead} markets={marketsOf(lead)} acct={acct} /></div>
              : <Empty title="No open questions in this category">Questions open within minutes of a story arriving. The latest reports are below</Empty>}
            {cat === "all" && (
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
                <DailyCard markets={byId} />
                <LuckySpin stories={all} />
              </div>
            )}
            <WinsTicker />
            {(cat === "all" || cat === "crypto") && <FlashBoard />}
            {groups.map(([c, ss]) => <Group key={c} cat={c} stories={ss.slice(0, perGroup)} acct={acct} marketsOf={marketsOf} />)}
            {hidden > 0 && (
              <button onClick={() => setMore(true)} className="press h-11 w-full rounded-xl bg-panel text-sm font-semibold text-ink-2 hover:bg-panel-2 hover:text-ink">
                Show {hidden} more stories
              </button>
            )}

            {news.length > 0 && (
              <section className="overflow-hidden rounded-xl bg-panel">
                <header className="flex h-12 items-center gap-2 border-b border-line px-4">
                  <h2 className="text-sm font-bold">Latest reports</h2>
                  <span className="text-xs font-semibold text-muted">No question on these yet</span>
                </header>
                <ul className="grid divide-y divide-line md:grid-cols-2 md:divide-y-0">{news.map((s) => <NewsRow key={s.id} s={s} />)}</ul>
              </section>
            )}

            {settled.length > 0 && (
              <section className="overflow-hidden rounded-xl bg-panel">
                <header className="flex h-12 items-center border-b border-line px-4"><h2 className="text-sm font-bold">Recently settled</h2></header>
                <div className="divide-y divide-line">{settled.map((s) => <EventRow key={s.id} s={s} markets={marketsOf(s)} acct={acct} />)}</div>
              </section>
            )}
          </div>
        )}
      </div>

      <aside className="hidden xl:block" aria-label="Bet slip">
        <div className="sticky top-[88px] max-h-[calc(100vh-104px)] overflow-y-auto rounded-xl bg-panel"><SlipBody /></div>
      </aside>
    </div>
  );
}
