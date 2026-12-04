import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useOnchainMarkets } from "../lib/hooks";
import { ago } from "../lib/format";
import { MarketRow } from "../components/MarketCard";
import { Card, DemoTag, Empty, StageBadge, Tag } from "../components/ui";

const CATS = ["all", "crypto", "economy", "tech", "business", "entertainment", "sports"];

export function Feed() {
  const [cat, setCat] = useState("all");
  const [onlyMarkets, setOnlyMarkets] = useState(true);
  const stories = useQuery({ queryKey: ["stories", cat], queryFn: () => api.stories(cat === "all" ? undefined : cat), refetchInterval: 30_000 });
  const list = (stories.data ?? []).filter((s) => !onlyMarkets || s.markets.length > 0);
  const onchain = useOnchainMarkets(list.flatMap((s) => s.markets.map((m) => m.onchain_pubkey)));

  return (
    <div>
      <section className="mb-6">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">The news breaks, the market opens.</h1>
        <p className="mt-2 max-w-2xl text-muted">Every major story becomes a live market in minutes. Follow a storyline, bet on what happens next, and cash out any time.</p>
      </section>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {CATS.map((c) => <button key={c} onClick={() => setCat(c)} className={`rounded-full px-3 py-1 text-sm capitalize ${cat === c ? "bg-accent text-black" : "bg-panel-2 text-muted hover:text-ink"}`}>{c}</button>)}
        <label className="ml-auto flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={onlyMarkets} onChange={(e) => setOnlyMarkets(e.target.checked)} /> Only stories with markets</label>
      </div>
      {stories.isLoading ? <p className="text-muted">Loading stories…</p> : stories.isError ? <Empty title="Can't reach the news engine">Start it with <code>npm run engine</code>.</Empty> :
        list.length === 0 ? <Empty title="No markets yet">New stories are turned into markets as soon as they're approved. Untick the filter to see all incoming news.</Empty> : (
        <div className="grid gap-4 md:grid-cols-2">
          {list.map((s) => (
            <Card key={s.id}>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <StageBadge stage={s.stage} /><Tag>{s.category}</Tag>{s.is_demo && <DemoTag />}
                <span>{s.article_count} report{s.article_count === 1 ? "" : "s"} · {s.outlets.slice(0, 3).join(", ")}</span>
                <span className="ml-auto">{ago(s.updated_at)}</span>
              </div>
              <Link to={`/story/${s.id}`} className="mt-2 block text-lg font-semibold leading-snug hover:text-accent">{s.title}</Link>
              <div className="mt-3 space-y-2">{s.markets.slice(0, 3).map((m) => <MarketRow key={m.id} m={m} acct={m.onchain_pubkey ? onchain.data?.get(m.onchain_pubkey) : undefined} />)}</div>
              {s.markets.length === 0 && <p className="mt-3 text-sm text-muted">No market yet.</p>}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
