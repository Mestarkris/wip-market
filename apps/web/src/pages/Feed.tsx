import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, type MarketT, type StoryT } from "../lib/api";
import { useOnchainMarkets } from "../lib/hooks";
import { clock, outlet, pct } from "../lib/format";
import { decodeSlip, useSlip } from "../lib/slip";
import { MarketLine, isOpen, yesPrice } from "../components/MarketCard";
import { SlipBody } from "../components/SlipBody";
import { Card, Empty, Skeleton, Stage } from "../components/ui";

const CATS = ["all", "crypto", "economy", "tech", "business", "entertainment", "sports"] as const;
const TABS = [["live", "Live"], ["closing", "Closing soon"], ["next", "Opening next"], ["settled", "Settled"]] as const;
type Tab = (typeof TABS)[number][0];
const DAY = 86_400_000;

type Mkt = MarketT & { story: NonNullable<MarketT["story"]> };

function inTab(m: Mkt, tab: Tab) {
  if (tab === "live") return isOpen(m);
  if (tab === "closing") return isOpen(m) && +new Date(m.close_time) - Date.now() < DAY;
  if (tab === "next") return m.status === "approved" || m.status === "locked";
  return !isOpen(m) && (!!m.resolution || m.status === "live");
}

function WireRow({ s, live }: { s: StoryT; live?: Mkt }) {
  const sources = s.outlets.length > 1 ? `${s.outlets.length} outlets` : outlet(s.outlets[0] ?? "");
  return (
    <li>
      <Link to={`/story/${s.id}`} className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-4 transition-colors duration-150 hover:bg-panel-2">
        <div className="min-w-0">
          <p className="line-clamp-2 font-medium leading-snug transition-colors duration-150 group-hover:text-accent sm:line-clamp-1">{s.title}</p>
          <p className="tnum mt-1 font-mono text-xs text-muted">
            <span className="capitalize">{s.category}</span> · {sources} · {clock(s.updated_at)}
            {s.stage === "RUMOUR" && <span className="text-accent"> · unconfirmed</span>}
          </p>
        </div>
        {live && <span className="tnum shrink-0 font-mono text-sm text-yes">{pct(yesPrice(live))} yes</span>}
      </Link>
    </li>
  );
}

/** Puts a shared slip (?slip=10y10,12n5) on this visitor's slip once the markets are known. */
function useSharedSlip(markets: Mkt[]) {
  const [params, setParams] = useSearchParams();
  const done = useRef(false);
  const { add, setOpen } = useSlip();
  useEffect(() => {
    const raw = params.get("slip");
    if (!raw || done.current || markets.length === 0) return;
    done.current = true;
    for (const leg of decodeSlip(raw)) {
      const m = markets.find((x) => x.id === leg.marketId);
      if (m && m.onchain_pubkey && isOpen(m)) add({ marketId: m.id, marketPda: m.onchain_pubkey, storyId: m.story_id, question: m.question, side: leg.side, usdc: leg.usdc });
    }
    params.delete("slip");
    setParams(params, { replace: true });
    if (window.innerWidth < 1024) setOpen(true);
  }, [params, markets, add, setOpen, setParams]);
}

export function Feed() {
  const [cat, setCat] = useState<(typeof CATS)[number]>("all");
  const [tab, setTab] = useState<Tab>("live");
  const stories = useQuery({ queryKey: ["stories"], queryFn: () => api.stories(), refetchInterval: 30_000 });
  const all = useMemo(() => stories.data ?? [], [stories.data]);

  const markets: Mkt[] = useMemo(() => all.flatMap((s) => s.markets.map((m) => ({
    ...m, story: { id: s.id, title: s.title, category: s.category, stage: s.stage } }))), [all]);
  useSharedSlip(markets);
  const byCat = (m: Mkt) => cat === "all" || m.story.category === cat;
  const live = markets.filter(isOpen);
  const onchain = useOnchainMarkets(markets.filter((m) => m.status === "live").map((m) => m.onchain_pubkey));
  const acctOf = (m: MarketT) => (m.onchain_pubkey ? onchain.data?.get(m.onchain_pubkey) : undefined);

  const shown = markets.filter((m) => byCat(m) && inTab(m, tab))
    .sort((a, b) => tab === "settled" ? +new Date(b.close_time) - +new Date(a.close_time) : +new Date(a.close_time) - +new Date(b.close_time));
  // group under the storyline, the way a sportsbook groups matches under their league
  const groups = [...shown.reduce((g, m) => g.set(m.story.id, [...(g.get(m.story.id) ?? []), m]), new Map<number, Mkt[]>()).values()];
  const tabCount = (t: Tab) => markets.filter((m) => byCat(m) && inTab(m, t)).length;

  const realStories = all.filter((s) => !s.is_demo);
  const news = realStories.filter((s) => cat === "all" || s.category === cat)
    .sort((a, b) => b.outlets.length - a.outlets.length || +new Date(b.updated_at) - +new Date(a.updated_at)).slice(0, 20);
  const liveByStory = new Map(live.map((m) => [m.story_id, m]));
  const outletCount = new Set(realStories.flatMap((s) => s.outlets)).size;
  const latest = realStories.reduce((t, s) => (s.updated_at > t ? s.updated_at : t), "");
  const catCount = (c: string) => live.filter((m) => c === "all" || m.story.category === c).length;

  return (
    <div className="grid gap-8 lg:grid-cols-[176px_minmax(0,1fr)_320px]">
      {/* left: categories with live counts */}
      <aside className="hidden lg:block">
        <nav className="sticky top-24" aria-label="Categories">
          <p className="mb-2 px-3 text-xs text-muted">Categories</p>
          <ul className="space-y-0.5">
            {CATS.map((c) => (
              <li key={c}>
                <button onClick={() => setCat(c)} aria-current={cat === c ? "true" : undefined}
                  className={`flex h-9 w-full items-center rounded-lg px-3 text-sm capitalize transition-colors duration-150 ${cat === c ? "bg-panel-2 text-ink" : "text-ink-2 hover:text-ink"}`}>
                  {c}<span className="tnum ml-auto font-mono text-xs text-muted">{catCount(c) || ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      {/* middle: the desk */}
      <div className="min-w-0">
        <header className="mb-8">
          <h1 className="text-3xl font-medium leading-tight tracking-[-0.02em] sm:text-4xl">Trade the news before it's confirmed</h1>
          <p className="mt-3 max-w-xl text-ink-2">Every rumour, leak and announcement becomes a yes/no question with a deadline. Tap a price to add it to your slip.</p>
          <p className="tnum mt-4 flex flex-wrap items-center gap-x-2 font-mono text-xs text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-yes" aria-hidden />
            <span>{live.length} live</span><span>· {realStories.length} stories from {outletCount} outlets</span>
            {latest && <span>· last report {clock(latest)}</span>}
          </p>
        </header>

        <div className="-mx-4 mb-4 flex gap-1 overflow-x-auto px-4 lg:hidden" role="group" aria-label="Category">
          {CATS.map((c) => (
            <button key={c} onClick={() => setCat(c)} aria-pressed={cat === c}
              className={`h-8 shrink-0 rounded-lg px-3 text-sm capitalize transition-colors duration-150 ${cat === c ? "bg-panel-2 text-ink ring-1 ring-line-strong" : "text-ink-2"}`}>{c}</button>
          ))}
        </div>

        <div className="flex gap-1 border-b border-line" role="tablist" aria-label="Markets">
          {TABS.map(([t, label]) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={`-mb-px flex h-10 items-center gap-2 border-b-2 px-3 text-sm transition-colors duration-150 ${tab === t ? "border-accent text-ink" : "border-transparent text-ink-2 hover:text-ink"}`}>
              {label}<span className="tnum font-mono text-xs text-muted">{tabCount(t)}</span>
            </button>
          ))}
        </div>

        <div className="mt-4">
          {stories.isLoading ? <Skeleton rows={3} /> : stories.isError ? (
            <Empty title="The news engine is not answering">It may be restarting. This page tries again every 30 seconds.</Empty>
          ) : groups.length === 0 ? (
            <Empty title={tab === "settled" ? "Nothing settled yet" : tab === "next" ? "Nothing waiting to open" : "No open questions here right now"}>
              {tab === "live" || tab === "closing" ? "New questions open as stories are approved. The latest reports are below." : null}
            </Empty>
          ) : (
            <div className="rise space-y-4">
              {groups.map((g) => {
                const s = g[0].story;
                return (
                  <section key={s.id} className="overflow-hidden rounded-2xl border border-line bg-panel">
                    <div className="grid items-center gap-4 border-b border-line bg-sunk px-5 py-3 sm:grid-cols-[minmax(0,1fr)_216px] sm:gap-6">
                      <div className="flex min-w-0 items-center gap-3">
                        <Link to={`/story/${s.id}`} className="truncate text-sm font-medium transition-colors duration-150 hover:text-accent">{s.title}</Link>
                        {g[0].template !== "PRICE_THRESHOLD" && <Stage stage={s.stage} />}
                      </div>
                      {tab !== "settled" && <div className="hidden grid-cols-2 gap-2 px-3 font-mono text-xs text-muted sm:grid"><span>Yes</span><span>No</span></div>}
                    </div>
                    <div className="divide-y divide-line">{g.map((m) => <MarketLine key={m.id} m={m} acct={acctOf(m)} />)}</div>
                  </section>
                );
              })}
            </div>
          )}
        </div>

        <section className="mt-16">
          <div className="mb-4 flex flex-wrap items-end gap-x-3 gap-y-1">
            <h2 className="text-lg font-medium">On the wire</h2>
            <span className="pb-px text-sm text-muted">Ranked by how many outlets carry the story</span>
          </div>
          {news.length === 0 ? <Empty title="Nothing in this category yet" /> : (
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
              {news.map((s) => <WireRow key={s.id} s={s} live={liveByStory.get(s.id)} />)}
            </ul>
          )}
          {markets.some((m) => m.status === "approved" || m.status === "locked") && tab !== "next" && (
            <p className="mt-4 text-sm text-muted">Questions waiting to open are under <button onClick={() => setTab("next")} className="text-ink-2 underline underline-offset-2 hover:text-ink">Opening next</button></p>
          )}
        </section>
      </div>

      {/* right: the slip, always in view on desktop */}
      <aside className="hidden lg:block">
        <Card className="sticky top-24"><SlipBody /></Card>
      </aside>
    </div>
  );
}


