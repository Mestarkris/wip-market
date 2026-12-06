import { useEffect, useRef } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Database } from "lucide-react";
import { api, type MarketT } from "../lib/api";
import { fmtX, multiplier } from "../lib/combo";
import { timeLeft } from "../lib/format";
import { yesPrice } from "../components/MarketCard";
import { settlesFrom } from "../components/NewsCard";

const site = () => `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}`;

/** The odds for one story, small enough to sit inside any article. A tap opens WIP MARKET with that pick on the slip. */
export function Embed() {
  const id = Number(useParams().id);
  const q = useQuery({ queryKey: ["embed", id], queryFn: () => api.embedStory(id), refetchInterval: 30_000 });
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    document.body.style.background = "transparent";
    const el = root.current;
    if (!el) return;
    const post = () => window.parent?.postMessage({ type: "wip-embed-height", id, height: el.offsetHeight }, "*");
    const ro = new ResizeObserver(post);
    ro.observe(el);
    post();
    return () => ro.disconnect();
  }, [id, q.data]);

  const s = q.data;
  const groups = new Map<string, MarketT[]>();
  for (const m of s?.markets ?? []) groups.set(m.group_title ?? m.question, [...(groups.get(m.group_title ?? m.question) ?? []), m]);
  const blocks = [...groups.entries()].slice(0, 2);
  const open = (m: MarketT, side: "yes" | "no") => `${site()}/?slip=${m.id}${side === "yes" ? "y" : "n"}10`;

  return (
    <div ref={root} className="rounded-xl bg-panel p-4 font-sans text-ink">
      <a href={`${site()}/story/${id}`} target="_blank" rel="noopener" className="flex items-center gap-2 text-xs font-bold">
        <span className="h-4 w-1.5 rounded-sm bg-accent" aria-hidden /><span className="font-display text-base tracking-wide">WIP MARKET</span>
        <span className="ml-auto font-semibold text-muted">Bet on this story</span>
      </a>
      {!s ? <p className="mt-3 text-sm text-muted">{q.isError ? "This story could not be loaded" : "Loading odds"}</p> : (
        <>
          <p className="mt-3 line-clamp-2 text-[15px] font-bold leading-snug">{s.title}</p>
          {blocks.length === 0 && <p className="mt-2 text-sm text-ink-2">No open questions on this story right now</p>}
          {blocks.map(([title, ms]) => {
            const src = settlesFrom(ms[0]);
            return (
              <div key={title} className="mt-3">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <p className="text-[13px] font-semibold text-ink-2">{ms[0].group_title ?? ms[0].question}</p>
                  <span className="tnum ml-auto text-[11px] font-semibold text-muted">{timeLeft(ms[0].close_time)}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {(ms.length > 1 ? ms.map((m) => [m, "yes", m.option_label ?? "Yes", yesPrice(m)] as const)
                    : [[ms[0], "yes", "Yes", yesPrice(ms[0])] as const, [ms[0], "no", "No", 1 - yesPrice(ms[0])] as const]).map(([m, side, label, p]) => (
                    <a key={`${m.id}${side}`} href={open(m, side)} target="_blank" rel="noopener"
                      className="press flex h-10 items-center justify-between gap-2 rounded-lg bg-panel-2 px-3 hover:bg-panel-3">
                      <span className="truncate text-[13px] font-semibold text-ink-2">{label}</span>
                      <span className="tnum text-[15px] font-bold">{fmtX(multiplier(p))}</span>
                    </a>
                  ))}
                </div>
                {src && <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-muted"><Database size={11} strokeWidth={2} className="text-accent" aria-hidden />Settled from {src}</p>}
              </div>
            );
          })}
          <p className="mt-3 text-[11px] text-muted">Test USDC on Solana devnet. Odds move with every bet</p>
        </>
      )}
    </div>
  );
}
