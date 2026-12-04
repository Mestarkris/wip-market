import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, type MarketT, type StoryT } from "../lib/api";
import { useOnchainMarkets } from "../lib/hooks";
import { ago, pct } from "../lib/format";
import { LiveMarketCard, Outcome, isOpen, typeLabel, yesPrice } from "../components/MarketCard";
import { Empty } from "../components/ui";

const CATS = ["all", "crypto", "economy", "tech", "business", "entertainment", "sports"];
const CAT_DOT: Record<string, string> = {
  crypto: "bg-amber-400", economy: "bg-sky-400", tech: "bg-violet-400", business: "bg-emerald-400",
  entertainment: "bg-pink-400", sports: "bg-orange-400", politics: "bg-red-400", science: "bg-teal-400",
};

const STEPS = [
  ["News comes in", "We read 14 outlets around the clock and group reports about the same event into one storyline."],
  ["A market opens", "Each storyline gets a clear yes/no question with a deadline and a named source that settles it."],
  ["You take a side", "Buy YES or NO. Prices move with every trade, so you can cash out early or hold until it settles."],
] as const;

function HowItWorks() {
  return (
    <aside className="rounded-2xl border border-dashed border-line p-5">
      <h3 className="font-display text-lg font-semibold">How it works</h3>
      <ol className="mt-4 space-y-4">
        {STEPS.map(([t, d], i) => (
          <li key={t} className="flex gap-3">
            <span className="tnum flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-panel-2 text-xs font-semibold text-accent">{i + 1}</span>
            <div><p className="font-medium">{t}</p><p className="mt-0.5 text-sm text-muted">{d}</p></div>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-xs text-muted">Free to try: connect a Solana wallet on devnet and tap “get test USDC”.</p>
    </aside>
  );
}

type Mkt = MarketT & { story: NonNullable<MarketT["story"]> };

function SectionHead({ title, note, children }: { title: string; note?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-3 mt-10 flex flex-wrap items-end gap-x-3 gap-y-2 first:mt-0">
      <h2 className="font-display text-xl font-bold">{title}</h2>
      {note && <span className="pb-0.5 text-sm text-muted">{note}</span>}
      {children && <div className="ml-auto">{children}</div>}
    </div>
  );
}

function WireRow({ s, live }: { s: StoryT; live?: Mkt }) {
  return (
    <li>
      <Link to={`/story/${s.id}`} className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-panel-2">
        <span className={`h-2 w-2 shrink-0 rounded-full ${CAT_DOT[s.category] ?? "bg-zinc-400"}`} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 font-medium leading-snug group-hover:text-accent sm:line-clamp-1">{s.title}</p>
          <p className="mt-0.5 text-xs text-muted">
            <span className="capitalize">{s.category}</span>
            {s.stage === "RUMOUR" && <span className="text-amber-300"> · unconfirmed</span>}
            {s.outlets.length > 0 && <> · {s.outlets.length > 1 ? `${s.outlets.length} outlets` : s.outlets[0]}</>}
            {" · "}{ago(s.updated_at)}
          </p>
        </div>
        {live ? (
          <span className="tnum shrink-0 rounded-lg bg-yes/12 px-2 py-1 text-xs font-semibold text-yes">Market {pct(yesPrice(live))}</span>
        ) : null}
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

  const news = all.filter((s) => !s.is_demo && (cat === "all" || s.category === cat))
    .sort((a, b) => b.outlets.length - a.outlets.length || +new Date(b.updated_at) - +new Date(a.updated_at)).slice(0, 25);
  const liveByStory = new Map(live.map((m) => [m.story_id, m]));
  const outletCount = new Set(all.flatMap((s) => s.outlets)).size;

  if (stories.isLoading) return <p className="text-muted">Loading…</p>;
  if (stories.isError) return <Empty title="Can't reach the news engine">It may be restarting. This page retries every 30 seconds.</Empty>;

  return (
    <div>
      <section className="mb-10">
        <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">Trade the news<br className="sm:hidden" /> before it's confirmed.</h1>
        <p className="mt-3 max-w-2xl text-lg text-muted">
          Every rumour, leak and announcement becomes a yes/no market. Back what you think happens next, cash out any time.
        </p>
        <p className="tnum mt-4 text-sm text-muted">
          <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-yes align-middle" aria-hidden />
          {live.length} live market{live.length === 1 ? "" : "s"} · {all.filter((s) => !s.is_demo).length} stories from {outletCount} outlets
        </p>
      </section>

      <SectionHead title="Live markets" note="Trade with test USDC on Solana devnet" />
      {live.length === 0 ? (
        <Empty title="No market is open right now">New ones open when a story is approved. Meanwhile, see what's breaking below.</Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {live.map((m) => <LiveMarketCard key={m.id} m={m} acct={m.onchain_pubkey ? onchain.data?.get(m.onchain_pubkey) : undefined} />)}
          {live.length % 2 === 1 && <HowItWorks />}
        </div>
      )}

      {upcoming.length > 0 && (
        <>
          <SectionHead title="Opening next" />
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
            {upcoming.map((m) => (
              <li key={m.id}><Link to={`/market/${m.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-panel-2">
                <span className="text-xs font-medium uppercase tracking-wide text-accent">{typeLabel(m)}</span>
                <span className="min-w-0 flex-1 truncate">{m.question}</span>
                <span className="shrink-0 text-xs text-muted">{m.status === "locked" ? `if parent is ${m.required_parent_outcome?.toUpperCase()}` : "opening…"}</span>
              </Link></li>
            ))}
          </ul>
        </>
      )}

      <SectionHead title="Breaking now" note="Stories carried by the most outlets first">
        <div className="flex flex-wrap gap-1.5">
          {CATS.map((c) => (
            <button key={c} onClick={() => setCat(c)} aria-pressed={cat === c}
              className={`rounded-full px-3 py-1 text-sm capitalize transition-colors ${cat === c ? "bg-ink text-bg" : "text-muted ring-1 ring-line hover:text-ink"}`}>{c}</button>
          ))}
        </div>
      </SectionHead>
      {news.length === 0 ? <Empty title="Nothing in this category yet" /> : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
          {news.map((s) => <WireRow key={s.id} s={s} live={liveByStory.get(s.id)} />)}
        </ul>
      )}

      {settled.length > 0 && (
        <>
          <SectionHead title="Recently settled" />
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
            {settled.map((m) => (
              <li key={m.id}><Link to={`/market/${m.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-panel-2">
                <span className="min-w-0 flex-1 truncate text-muted">{m.question}</span>
                {m.resolution ? <Outcome m={m} /> : <span className="shrink-0 text-xs text-muted">awaiting result</span>}
              </Link></li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
