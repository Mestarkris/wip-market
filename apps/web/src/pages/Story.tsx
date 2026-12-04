import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useOnchainMarkets } from "../lib/hooks";
import { ago } from "../lib/format";
import { MarketRow } from "../components/MarketCard";
import { Card, DemoTag, StageBadge, Tag } from "../components/ui";

const ICON: Record<string, string> = { article: "📰", stage: "⇢", market: "◎", proposed: "⚖", resolved: "✔", unlocked: "🔓", disputed: "⚠" };

export function Story() {
  const id = Number(useParams().id);
  const story = useQuery({ queryKey: ["story", id], queryFn: () => api.story(id), refetchInterval: 20_000 });
  const onchain = useOnchainMarkets(story.data?.markets.map((m) => m.onchain_pubkey) ?? []);
  if (!story.data) return <p className="text-muted">{story.isError ? "Story not found." : "Loading…"}</p>;
  const s = story.data;
  const stages = ["RUMOUR", "CONFIRMED", "DEVELOPING", "RESOLVED"];
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div>
        <div className="flex flex-wrap items-center gap-2"><StageBadge stage={s.stage} /><Tag>{s.category}</Tag>{s.is_demo && <DemoTag />}</div>
        <h1 className="mt-2 text-2xl font-bold leading-tight">{s.title}</h1>
        <ol className="mt-4 flex gap-1" aria-label="Story stage">
          {stages.map((st, i) => <li key={st} className={`flex-1 rounded-md py-1 text-center text-xs ${i <= stages.indexOf(s.stage) ? "bg-accent/20 text-accent" : "bg-panel-2 text-muted"}`}>{st.toLowerCase()}</li>)}
        </ol>
        <h2 className="mt-6 mb-3 font-semibold">Markets on this storyline</h2>
        <div className="space-y-2">{s.markets.length ? s.markets.map((m) => <MarketRow key={m.id} m={m} acct={m.onchain_pubkey ? onchain.data?.get(m.onchain_pubkey) : undefined} />) : <p className="text-sm text-muted">No approved markets yet.</p>}</div>
        {s.first_source && <p className="mt-4 text-sm text-muted">First reported by <b className="text-ink">{s.first_source.handle}</b> · reliability {Math.round(s.first_source.score * 100)}% ({s.first_source.correct}/{s.first_source.calls} calls)</p>}
      </div>
      <Card>
        <h2 className="mb-3 font-semibold">Timeline</h2>
        <ol className="space-y-3">
          {[...(s.events ?? [])].reverse().map((e, i) => (
            <li key={i} className="flex gap-3 text-sm">
              <span className="w-5 shrink-0 text-center" aria-hidden>{ICON[e.kind] ?? "•"}</span>
              <div><p>{e.url ? <a href={e.url} target="_blank" rel="noreferrer" className="hover:text-accent">{e.text}</a> : e.text}</p><p className="text-xs text-muted">{ago(e.at)}</p></div>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
