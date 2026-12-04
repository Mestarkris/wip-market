import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { api, type MarketT, type StoryT } from "../lib/api";
import { useOnchainMarkets } from "../lib/hooks";
import { clock, outlet, pct } from "../lib/format";
import { LiveMarketCard, Outcome, isOpen, typeLabel, yesPrice } from "../components/MarketCard";
import { Empty, Skeleton } from "../components/ui";

const CATS = ["all", "crypto", "economy", "tech", "business", "entertainment", "sports"];

type Mkt = MarketT & { story: NonNullable<MarketT["story"]> };

const STEPS = [
  ["A story breaks", "We read 14 outlets around the clock and group every report on the same event into one storyline"],
  ["A question opens", "Each storyline gets a yes/no question, a deadline in UTC and the named source that settles it"],
  ["You take a side", "Buy yes or no with test USDC. The price moves with every trade, so you can cash out before it settles"],
] as const;

function HowItWorks() {
  return (
    <aside className="rounded-2xl border border-line bg-sunk p-6">
      <h3 className="font-medium">How it works</h3>
      <ol className="mt-5 space-y-5">
        {STEPS.map(([t, d], i) => (
          <li key={t} className="grid grid-cols-[24px_1fr] gap-3">
            <span className="tnum pt-px font-mono text-sm text-muted">0{i + 1}</span>
            <div><p className="font-medium">{t}</p><p className="mt-1 text-sm text-ink-2">{d}</p></div>
          </li>
        ))}
      </ol>
      <p className="mt-6 border-t border-line pt-4 text-sm text-ink-2">Free to try on Solana devnet: connect a wallet, then use “Get test USDC” in the header</p>
    </aside>
  );
}

function SectionHead({ title, note, children }: { title: string; note?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end gap-x-3 gap-y-3">
      <h2 className="text-lg font-medium">{title}</h2>
      {note && <span className="pb-px text-sm text-muted">{note}</span>}
      {children && <div className="ml-auto">{children}</div>}
    </div>
  );
}

function WireRow({ s, live }: { s: StoryT; live?: Mkt }) {
  const sources = s.outlets.length > 1 ? `${s.outlets.length} outlets` : outlet(s.outlets[0] ?? "");
  return (
    <li>
      <Link to={`/story/${s.id}`} className="group grid grid-cols-[1fr_auto] items-center gap-4 px-5 py-4 transition-colors duration-150 hover:bg-panel-2">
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

export function Feed() {
  const [cat, setCat] = useState("all");
  const stories = useQuery({ queryKey: ["stories"], queryFn: () => api.stories(), refetchInterval: 30_000 });
  const all = useMemo(() => stories.data ?? [], [stories.data]);

  const markets: Mkt[] = useMemo(() => all.flatMap((s) => s.markets.map((m) => ({
    ...m, story: { id: s.id, title: s.title, category: s.category, stage: s.stage } }))), [all]);
  const live = markets.filter(isOpen).sort((a, b) => +new Date(a.close_time) - +new Date(b.close_time));
  const upcoming = markets.filter((m) => m.status === "approved" || m.status === "locked");
  const settled = markets.filter((m) => !isOpen(m) && (m.resolution || m.status === "live"))
    .sort((a, b) => +new Date(b.close_time) - +new Date(a.close_time)).slice(0, 6);
  const onchain = useOnchainMarkets(live.map((m) => m.onchain_pubkey));

  const realStories = all.filter((s) => !s.is_demo);
  const news = realStories.filter((s) => cat === "all" || s.category === cat)
    .sort((a, b) => b.outlets.length - a.outlets.length || +new Date(b.updated_at) - +new Date(a.updated_at)).slice(0, 25);
  const liveByStory = new Map(live.map((m) => [m.story_id, m]));
  const outletCount = new Set(realStories.flatMap((s) => s.outlets)).size;
  const latest = realStories.reduce((t, s) => (s.updated_at > t ? s.updated_at : t), "");

  return (
    <div>
      <section className="pt-8 pb-12 sm:pt-12">
        <h1 className="max-w-3xl text-4xl font-medium leading-[1.06] tracking-[-0.03em] sm:text-6xl">Trade the news before it's confirmed</h1>
        <p className="mt-5 max-w-xl text-lg text-ink-2">
          Every rumour, leak and announcement becomes a yes/no question with a deadline. Back what you think happens next and cash out any time.
        </p>
        <p className="tnum mt-6 flex flex-wrap items-center gap-x-2 font-mono text-xs text-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-yes" aria-hidden />
          <span>{live.length} live market{live.length === 1 ? "" : "s"}</span>
          <span>· {realStories.length} stories from {outletCount} outlets</span>
          {latest && <span>· last report {clock(latest)}</span>}
        </p>
      </section>

      {stories.isLoading ? <Skeleton rows={4} /> : stories.isError ? (
        <Empty title="The news engine is not answering">It may be restarting. This page tries again every 30 seconds.</Empty>
      ) : (
        <div className="rise space-y-16">
          <section>
            <SectionHead title="Live markets" note="Test USDC on Solana devnet" />
            {live.length === 0 ? (
              <Empty title="No market is open right now">New questions open as stories are approved. The latest reports are below.</Empty>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {live.map((m) => <LiveMarketCard key={m.id} m={m} acct={m.onchain_pubkey ? onchain.data?.get(m.onchain_pubkey) : undefined} />)}
                {live.length % 2 === 1 && <HowItWorks />}
              </div>
            )}
          </section>

          {upcoming.length > 0 && (
            <section>
              <SectionHead title="Opening next" />
              <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
                {upcoming.map((m) => (
                  <li key={m.id}><Link to={`/market/${m.id}`} className="grid grid-cols-[1fr_auto] items-center gap-4 px-5 py-4 transition-colors duration-150 hover:bg-panel-2">
                    <div className="min-w-0"><p className="truncate font-medium">{m.question}</p><p className="mt-1 text-xs text-ink-2">{typeLabel(m)}</p></div>
                    <span className="shrink-0 font-mono text-xs text-muted">{m.status === "locked" ? `if first resolves ${m.required_parent_outcome?.toUpperCase()}` : "opening"}</span>
                  </Link></li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <SectionHead title="On the wire" note="Ranked by how many outlets carry the story">
              <div className="flex flex-wrap gap-1" role="group" aria-label="Category">
                {CATS.map((c) => (
                  <button key={c} onClick={() => setCat(c)} aria-pressed={cat === c}
                    className={`h-8 rounded-lg px-3 text-sm capitalize transition-colors duration-150 ${cat === c ? "bg-panel-2 text-ink ring-1 ring-line-strong" : "text-ink-2 hover:text-ink"}`}>{c}</button>
                ))}
              </div>
            </SectionHead>
            {news.length === 0 ? <Empty title="Nothing in this category yet" /> : (
              <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
                {news.map((s) => <WireRow key={s.id} s={s} live={liveByStory.get(s.id)} />)}
              </ul>
            )}
          </section>

          {settled.length > 0 && (
            <section>
              <SectionHead title="Recently settled" />
              <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
                {settled.map((m) => (
                  <li key={m.id}><Link to={`/market/${m.id}`} className="grid grid-cols-[1fr_auto_16px] items-center gap-4 px-5 py-4 transition-colors duration-150 hover:bg-panel-2">
                    <span className="min-w-0 truncate text-ink-2">{m.question}</span>
                    {m.resolution ? <Outcome m={m} /> : <span className="font-mono text-xs text-muted">awaiting result</span>}
                    <ArrowUpRight size={16} strokeWidth={1.5} className="text-muted" aria-hidden />
                  </Link></li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
