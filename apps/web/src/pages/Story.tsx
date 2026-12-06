import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, CircleCheck, CircleDot, Code2, ExternalLink, FileText, Flag, Scale, Unlock, type LucideIcon } from "lucide-react";
import { api } from "../lib/api";
import { useOnchainMarkets } from "../lib/hooks";
import { clock, outlet } from "../lib/format";
import { isOpen, MarketRow } from "../components/MarketCard";
import { StoryImage, StoryMarkets } from "../components/NewsCard";
import { Card, DemoTag, Empty, Skeleton, STAGE_LABEL } from "../components/ui";

const ICON: Record<string, LucideIcon> = {
  article: FileText, stage: CircleDot, market: CircleDot, proposed: Scale, resolved: CircleCheck, unlocked: Unlock, disputed: Flag,
};
const STAGES = ["RUMOUR", "CONFIRMED", "DEVELOPING", "RESOLVED"];

/** Copies two lines that put this story's live odds inside any article or newsletter page. */
function EmbedButton({ id }: { id: number }) {
  const [done, setDone] = useState(false);
  const base = `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}`;
  const code = `<div data-wip-story="${id}"></div>\n<script async src="${base}/embed.js"></script>`;
  async function copy() {
    try { await navigator.clipboard.writeText(code); setDone(true); setTimeout(() => setDone(false), 2000); } catch { window.prompt("Copy this code", code); }
  }
  return (
    <button onClick={copy} className="press inline-flex h-9 items-center gap-2 rounded-lg bg-panel-2 px-3 text-[13px] font-semibold text-ink-2 hover:bg-panel-3 hover:text-ink">
      {done ? <Check size={15} strokeWidth={2} className="text-accent" aria-hidden /> : <Code2 size={15} strokeWidth={2} aria-hidden />}
      {done ? "Embed code copied" : "Embed these odds"}
    </button>
  );
}

export function Story() {
  const id = Number(useParams().id);
  const story = useQuery({ queryKey: ["story", id], queryFn: () => api.story(id), refetchInterval: 20_000 });
  const onchain = useOnchainMarkets(story.data?.markets.map((m) => m.onchain_pubkey) ?? []);
  if (story.isError) return <Empty title="Story not found">It may have been merged into another storyline. <Link to="/" className="underline underline-offset-2">Back to markets</Link></Empty>;
  if (!story.data) return <Skeleton rows={4} />;
  const s = story.data;
  const at = STAGES.indexOf(s.stage);
  const articles = [...(s.articles ?? [])].reverse();
  const src = s.first_source;
  const acct = (m: (typeof s.markets)[number]) => (m.onchain_pubkey ? onchain.data?.get(m.onchain_pubkey) : undefined);
  const open = s.markets.filter(isOpen);
  const rest = s.markets.filter((m) => !isOpen(m));

  return (
    <div className="rise grid gap-8 lg:grid-cols-[1fr_360px]">
      <div className="min-w-0">
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-ink-2 transition-colors duration-150 hover:text-ink">
          <ArrowLeft size={16} strokeWidth={1.5} aria-hidden /> News
        </Link>
        <div className="mt-6 flex items-center gap-3 text-sm text-ink-2"><span className="capitalize">{s.category}</span>{s.is_demo && <DemoTag />}</div>
        <h1 className="mt-3 font-display text-4xl font-bold uppercase leading-[0.98] tracking-[0.005em] text-balance sm:text-5xl">{s.title}</h1>
        {s.image_url && <StoryImage src={s.image_url} category={s.category} className="mt-6 aspect-[16/8] w-full rounded-xl" />}

        <ol className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs" aria-label="Story stage">
          {STAGES.map((st, i) => (
            <li key={st} className="flex items-center gap-2" aria-current={i === at ? "step" : undefined}>
              <span className={i === at ? "text-accent" : i < at ? "text-ink-2" : "text-muted/60"}>{STAGE_LABEL[st]}</span>
              {i < STAGES.length - 1 && <span className="text-muted/60" aria-hidden>→</span>}
            </li>
          ))}
        </ol>

        <section className="mt-10">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <h2 className="font-bold">Questions on this story</h2>
            {open.length > 0 && <span className="ml-auto"><EmbedButton id={s.id} /></span>}
          </div>
          {open.length > 0 && <div className="mb-4 rounded-xl bg-panel p-5"><StoryMarkets markets={open} acct={acct} max={20} /></div>}
          {rest.length > 0 && <div className="space-y-2">{rest.map((m) => <MarketRow key={m.id} m={m} acct={acct(m)} />)}</div>}
          {s.markets.length === 0 && <p className="text-ink-2">Questions open shortly after a story arrives, built from the people, teams, companies or coins in it. If none can be settled from public data, this story stays news only</p>}
          {src && (
            <p className="mt-4 text-sm text-ink-2">
              First reported by <span className="text-ink">{outlet(src.handle)}</span>
              {src.calls > 0 ? <> · right on {src.correct} of {src.calls} graded calls</> : <> · no graded calls yet</>}
            </p>
          )}
        </section>

        {articles.length > 0 && (
          <section className="mt-10">
            <h2 className="mb-3 font-bold">Coverage <span className="tnum font-mono text-sm text-muted">{articles.length}</span></h2>
            <ul className="divide-y divide-line overflow-hidden rounded-xl bg-panel">
              {articles.map((a) => (
                <li key={a.id}>
                  <a href={a.url} target="_blank" rel="noreferrer" className="group grid grid-cols-[1fr_16px] gap-4 px-5 py-4 transition-colors duration-150 hover:bg-panel-2">
                    <div className="min-w-0">
                      <p className="font-semibold leading-snug transition-colors duration-150 group-hover:text-accent">{a.title}</p>
                      {a.summary && <p className="mt-1 line-clamp-2 text-sm text-ink-2">{a.summary.replace(/<[^>]+>/g, "")}</p>}
                      <p className="tnum mt-2 font-mono text-xs text-muted">{outlet(a.outlet)} · {clock(a.published_at)}</p>
                    </div>
                    <ExternalLink size={16} strokeWidth={1.5} className="mt-1 text-muted" aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <Card className="self-start lg:sticky lg:top-24">
        <h2 className="font-bold">Timeline</h2>
        <ol className="mt-5 space-y-4">
          {[...(s.events ?? [])].reverse().map((e, i) => {
            const Icon = ICON[e.kind] ?? CircleDot;
            return (
              <li key={i} className="grid grid-cols-[16px_1fr] gap-3 text-sm">
                <Icon size={16} strokeWidth={1.5} className="mt-0.5 text-muted" aria-hidden />
                <div>
                  <p className="text-ink-2">{e.url ? <a href={e.url} target="_blank" rel="noreferrer" className="transition-colors duration-150 hover:text-ink">{e.text}</a> : e.text}</p>
                  <p className="tnum mt-1 font-mono text-xs text-muted">{clock(e.at)}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </Card>
    </div>
  );
}
