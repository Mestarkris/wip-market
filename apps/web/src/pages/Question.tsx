import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CircleCheck, CircleDot, CircleX, Clock, Database, ExternalLink, Scale, ShieldCheck, Users } from "lucide-react";
import { api, type IntegrityT, type QuestionOptionT } from "../lib/api";
import { bigUsd } from "../lib/extras";
import { fmtX, multiplier } from "../lib/combo";
import { useOddsFormat } from "../lib/odds";
import { ago, clock, hostname, outlet, pct, timeLeft, usd, utc } from "../lib/format";
import { isOpen } from "../components/MarketCard";
import { OddsChip, settlesFrom, StoryImage } from "../components/NewsCard";
import { SlipBody } from "../components/SlipBody";
import { Card, Empty, Skeleton } from "../components/ui";

const price = (o: QuestionOptionT) => o.last_yes_price ?? o.initial_probability;

// ---------------------------------------------------------------- chart
const RANGES = [["24h", 86_400_000], ["7d", 7 * 86_400_000], ["All", 0]] as const;
/** The leader is drawn in the accent; the rest step down through quiet neutrals so one line reads first. */
const TONES = ["var(--color-accent)", "var(--color-ink-2)", "var(--color-muted)", "var(--color-line-strong)"];

function OddsChart({ options }: { options: QuestionOptionT[] }) {
  const [range, setRange] = useState<number>(0);
  const now = Date.now();
  const series = useMemo(() => [...options].sort((a, b) => price(b) - price(a)).slice(0, 4).map((o) => {
    // every option starts at its opening line and ends at today's price
    const pts = [{ p: o.initial_probability, t: +new Date(o.history[0]?.at ?? now) - 1 }, ...o.history.map((h) => ({ p: h.p, t: +new Date(h.at) })), { p: price(o), t: now }];
    return { o, pts };
  }), [options, now]);
  const t0all = Math.min(...series.flatMap((s) => s.pts.map((p) => p.t)));
  const from = range ? Math.max(t0all, now - range) : t0all;
  const span = Math.max(now - from, 60_000);
  const W = 640, H = 220, PX = 8, PY = 12;
  const x = (t: number) => PX + ((Math.max(t, from) - from) / span) * (W - 2 * PX);
  const y = (p: number) => PY + (1 - p) * (H - 2 * PY);
  const path = (pts: { p: number; t: number }[]) => {
    // step line: a price holds until the next bet moves it
    const vis = pts.filter((q, i) => q.t >= from || pts[i + 1]?.t >= from);
    return vis.map((q, i) => (i === 0 ? `M${x(q.t).toFixed(1)},${y(q.p).toFixed(1)}` : `H${x(q.t).toFixed(1)} V${y(q.p).toFixed(1)}`)).join(" ");
  };
  const moved = options.some((o) => o.history.length > 0);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {series.map(({ o }, i) => (
          <span key={o.id} className="inline-flex items-center gap-2 text-xs font-semibold text-ink-2">
            <span className="h-2 w-2 rounded-full" style={{ background: TONES[i] }} aria-hidden />{o.option_label ?? "Yes"}
            <span className="tnum text-ink">{pct(price(o))}</span>
          </span>
        ))}
        <span className="ml-auto flex gap-1" role="group" aria-label="Chart range">
          {RANGES.map(([label, ms]) => (
            <button key={label} onClick={() => setRange(ms)} aria-pressed={range === ms}
              className={`press h-7 rounded-md px-2 text-xs font-semibold ${range === ms ? "bg-panel-3 text-ink" : "text-muted hover:text-ink"}`}>{label}</button>
          ))}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-3 h-56 w-full" role="img"
        aria-label={`Chance over time: ${series.map(({ o }) => `${o.option_label ?? "Yes"} ${pct(price(o))}`).join(", ")}`}>
        {[0.25, 0.5, 0.75].map((g) => (
          <line key={g} x1={PX} x2={W - PX} y1={y(g)} y2={y(g)} stroke="var(--color-line)" vectorEffect="non-scaling-stroke" />
        ))}
        {[...series].reverse().map(({ o, pts }) => {
          const i = series.findIndex((s) => s.o.id === o.id);
          return <path key={o.id} d={path(pts)} fill="none" stroke={TONES[i]} strokeWidth={i === 0 ? 2.25 : 1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />;
        })}
      </svg>
      <div className="tnum mt-1 flex justify-between text-[11px] font-semibold text-muted">
        <span>{clock(new Date(from).toISOString())}</span>
        <span>{moved ? "Moves with every bet" : "No bets yet: showing the opening line"}</span>
        <span>now</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- verify
async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Proof this question can't be rigged: what cheating would cost, and its settlement recipe re-hashed in the browser
 *  and compared with the hash the keeper wrote to Solana when the question opened. */
function Verify({ it }: { it: IntegrityT }) {
  const [hash, setHash] = useState<string | null>(null);
  useEffect(() => { sha256(it.recipe).then(setHash).catch(() => setHash("")); }, [it.recipe]);
  const ok = hash !== null && hash === it.recipe_hash;
  const ratio = it.cheat_usd ? Math.floor(it.cheat_usd / (it.threshold_usd / it.multiple)) : null;
  const pretty = useMemo(() => { try { return JSON.stringify(JSON.parse(it.recipe), null, 2); } catch { return it.recipe; } }, [it.recipe]);
  return (
    <div className="space-y-4 text-sm">
      <div className="grid gap-1 sm:grid-cols-[160px_1fr]">
        <dt className="font-semibold text-ink-2">Cost to cheat</dt>
        <dd>{it.free_play ? <>About $0: a script can add Wikipedia page views. <span className="font-semibold text-gold">Free play only, no money.</span></>
          : <>{it.cheat_usd ? <span className="font-bold text-accent">{bigUsd(it.cheat_usd)}</span> : null} {it.cheat_label}
            {ratio ? <span className="text-ink-2">, about {ratio.toLocaleString()} times the biggest payout</span> : null}.
            <span className="block text-xs text-muted">Real money only rides on questions that cost at least {it.multiple.toLocaleString()} times the biggest payout to cheat.</span></>}</dd>
      </div>
      <div className="grid gap-1 sm:grid-cols-[160px_1fr]">
        <dt className="font-semibold text-ink-2">Sealed recipe</dt>
        <dd className="space-y-2">
          <p className="inline-flex items-center gap-1.5 font-semibold">
            {hash === null ? "Checking…" : ok ? <><CircleCheck size={15} strokeWidth={2} className="text-accent" aria-hidden />Your browser re-hashed the recipe and it matches</>
              : <><CircleX size={15} strokeWidth={2} className="text-no" aria-hidden />The recipe does not match its hash</>}
          </p>
          <p className="tnum break-all font-mono text-xs text-ink-2">SHA-256 {it.recipe_hash}</p>
          {it.seal_sig ? (
            <a href={`https://explorer.solana.com/tx/${it.seal_sig}?cluster=devnet`} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
              Sealed on Solana{it.sealed_at ? ` ${ago(it.sealed_at)}` : ""}: see the hash in the memo<ExternalLink size={12} strokeWidth={1.75} aria-hidden />
            </a>
          ) : <p className="text-xs text-muted">Waiting for the keeper to write the hash to Solana (usually under a minute)</p>}
          <details>
            <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-ink">Show the recipe</summary>
            <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-sunk p-3 text-[11px] leading-relaxed text-ink-2">{pretty}</pre>
            <p className="mt-1 text-xs text-muted">Hash the one-line recipe exactly as served by the engine (sorted keys, no spaces) to get the same SHA-256.</p>
          </details>
        </dd>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- rules
/** Splits the house rules text into the parts people look for: where the answer comes from, and when it is void. */
function Rules({ o }: { o: QuestionOptionT }) {
  const text = o.rules_text.replace(/\s+/g, " ").trim();
  const sentences = text.split(/(?<=\.)\s+/);
  const voidRule = sentences.filter((t) => /void|postponed|push|returned|abandon/i.test(t)).join(" ");
  const url = /(https?:\/\/[^\s)]+)/.exec(text)?.[1];
  const src = settlesFrom(o);
  const rows: [string, ReactNode][] = [
    ["Betting closes", <span className="tnum">{utc(o.close_time)}</span>],
    ["Settled from", <span className="inline-flex flex-wrap items-center gap-2">{src ?? "Public data"}{url && (
      <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-ink-2 underline-offset-2 hover:text-ink hover:underline">{hostname(url)}<ExternalLink size={12} strokeWidth={1.75} aria-hidden /></a>)}</span>],
    ["If it can't be settled", voidRule || "The bet is void and stakes are returned"],
  ];
  return (
    <div>
      <dl className="divide-y divide-line">
        {rows.map(([k, v]) => (
          <div key={k} className="grid gap-1 py-3 text-sm sm:grid-cols-[160px_1fr]">
            <dt className="font-semibold text-ink-2">{k}</dt><dd className="text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <details className="mt-2 text-sm text-ink-2">
        <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-ink">Full rules</summary>
        <p className="mt-2 leading-relaxed">{text}</p>
      </details>
    </div>
  );
}

function Timeline({ o }: { o: QuestionOptionT }) {
  const r = o.resolution;
  const steps: [typeof CircleDot, string, string, boolean][] = [
    [CircleDot, "Opened", clock(o.created_at ?? o.close_time), true],
    [Clock, "Betting closes", utc(o.close_time), !isOpen(o)],
    [Scale, r ? `Result proposed: ${r.reasoning || r.outcome}` : "Result", r ? clock(r.proposed_at) : "Minutes after the data is published", !!r],
    [CircleCheck, "Paid out", r?.final ? clock(r.finalized_at ?? r.proposed_at) : "Automatically, to the winning wallets", !!r?.final],
  ];
  return (
    <ol className="space-y-4">
      {steps.map(([Icon, title, when, done]) => (
        <li key={title} className="grid grid-cols-[16px_1fr] gap-3 text-sm">
          <Icon size={16} strokeWidth={1.75} className={`mt-0.5 ${done ? "text-accent" : "text-muted"}`} aria-hidden />
          <div><p className={done ? "text-ink" : "text-ink-2"}>{title}</p><p className="tnum mt-0.5 text-xs text-muted">{when}</p></div>
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------- page
/** One question with all its options: chance over time, the odds to tap, how it settles, and who is betting. */
export function Question() {
  const id = Number(useParams().id);
  const q = useQuery({ queryKey: ["question", id], queryFn: () => api.question(id), refetchInterval: 15_000 });
  const format = useOddsFormat((s) => s.format);
  const [tab, setTab] = useState<"activity" | "news">("activity");
  if (q.isError) return <Empty title="Question not found">It may have been removed. <Link to="/" className="underline underline-offset-2">Back to the news</Link></Empty>;
  if (!q.data) return <Skeleton rows={4} />;
  const { story: s, options, activity, title } = q.data;
  const sorted = [...options].sort((a, b) => price(b) - price(a));
  const lead = sorted[0];
  const binary = options.length === 1;
  const bets = options.reduce((n, o) => n + o.bets, 0);
  const staked = options.reduce((n, o) => n + o.staked, 0);
  const open = options.some(isOpen);
  const articles = [...(s.articles ?? [])].reverse();

  return (
    <div className="rise grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-4">
        <Link to={`/story/${s.id}`} className="inline-flex max-w-full items-center gap-2 text-sm text-ink-2 transition-colors duration-150 hover:text-ink">
          <ArrowLeft size={16} strokeWidth={1.5} aria-hidden /><span className="truncate">{s.title}</span>
        </Link>

        <header className="flex gap-4">
          <StoryImage src={s.image_url} category={s.category} className="hidden h-20 w-20 shrink-0 rounded-xl sm:block" />
          <div className="min-w-0">
            <p className="tnum flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-muted">
              <span className="capitalize text-ink-2">{s.category}</span>
              {settlesFrom(lead) && <span className="inline-flex items-center gap-1"><Database size={11} strokeWidth={2} className="text-accent" aria-hidden />{settlesFrom(lead)}</span>}
              <span className="inline-flex items-center gap-1"><Clock size={11} strokeWidth={2} aria-hidden />{open ? timeLeft(lead.close_time) : lead.resolution ? "Settled" : "Awaiting result"}</span>
              {bets > 0 && <span className="inline-flex items-center gap-1"><Users size={11} strokeWidth={2} aria-hidden />{bets} bets · {usd(staked)}</span>}
            </p>
            <h1 className="mt-2 font-display text-3xl font-bold uppercase leading-[0.98] tracking-[0.005em] text-balance sm:text-4xl">{title}</h1>
          </div>
        </header>

        <Card>
          <div className="mb-4 flex items-baseline gap-3">
            <span className="tnum font-display text-5xl font-bold leading-none text-accent">{format === "pct" ? pct(price(lead)) : fmtX(multiplier(price(lead)))}</span>
            <span className="text-sm font-semibold text-ink-2">{binary ? "Yes" : lead.option_label} leads{format === "x" && `, ${pct(price(lead))} chance`}</span>
          </div>
          <OddsChart options={options} />
        </Card>

        <Card className="p-0">
          <h2 className="px-5 pt-4 font-bold">{binary ? "Pick a side" : `${options.length} options`}</h2>
          <ul className="mt-2 divide-y divide-line">
            {(binary ? [lead] : sorted).map((o) => (
              <li key={o.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                <div className="min-w-0">
                  <p className="font-semibold leading-snug">{binary ? o.question : o.option_label}</p>
                  <p className="tnum mt-0.5 text-xs text-muted">{pct(price(o))} chance{o.bets ? ` · ${o.bets} bet${o.bets === 1 ? "" : "s"}` : ""}</p>
                </div>
                <span className="hidden sm:block" />
                <div className={`grid gap-2 ${binary ? "w-56 grid-cols-2" : "w-28"}`}>
                  {o.resolution ? <span className={`text-right text-sm font-bold ${o.resolution.outcome === "yes" ? "text-gold" : "text-muted"}`}>{o.resolution.outcome === "yes" ? "Won" : "Lost"}</span> : binary ? <>
                    <OddsChip m={o} side="yes" label="Yes" price={price(o)} compact />
                    <OddsChip m={o} side="no" label="No" price={1 - price(o)} compact />
                  </> : <OddsChip m={o} side="yes" label={o.option_label ?? "Yes"} price={price(o)} compact bare />}
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Card><h2 className="mb-1 font-bold">How it settles</h2><Rules o={lead} /></Card>
          <Card><h2 className="mb-4 font-bold">Timeline</h2><Timeline o={lead} /></Card>
        </div>

        {q.data?.integrity && (
          <Card>
            <h2 className="mb-4 flex items-center gap-2 font-bold"><ShieldCheck size={18} strokeWidth={2} className="text-accent" aria-hidden />Can this be rigged?</h2>
            <Verify it={q.data.integrity} />
          </Card>
        )}

        <Card className="p-0">
          <div className="flex gap-1 border-b border-line px-3 pt-2" role="tablist">
            {(["activity", "news"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                className={`relative h-10 px-3 text-sm font-semibold ${tab === t ? "text-ink" : "text-muted hover:text-ink"}`}>
                {t === "activity" ? `Activity${activity.length ? ` ${activity.length}` : ""}` : `News ${articles.length}`}
                {tab === t && <span className="absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-accent" aria-hidden />}
              </button>
            ))}
          </div>
          {tab === "activity" ? (activity.length === 0 ? <p className="px-5 py-6 text-sm text-ink-2">No bets yet. The first one moves the line</p> : (
            <ul className="divide-y divide-line">
              {activity.map((a, i) => (
                <li key={i} className="tnum grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-5 py-3 text-sm">
                  <span className="min-w-0 truncate"><span className="font-semibold">{a.wallet}</span> <span className="text-ink-2">backed</span> {a.label}{a.picks > 1 && <span className="text-muted"> in a {a.picks}-pick bet</span>}</span>
                  <span className="text-right text-ink-2">{usd(a.stake)} at {fmtX(a.odds)} <span className="text-muted">· {ago(a.at)}</span></span>
                </li>
              ))}
            </ul>
          )) : (
            <ul className="divide-y divide-line">
              {articles.map((a) => (
                <li key={a.id}>
                  <a href={a.url} target="_blank" rel="noreferrer" className="group grid grid-cols-[1fr_16px] gap-4 px-5 py-3 transition-colors duration-150 hover:bg-panel-2">
                    <span className="min-w-0"><span className="block font-semibold leading-snug group-hover:text-accent">{a.title}</span>
                      <span className="tnum mt-1 block text-xs text-muted">{outlet(a.outlet)} · {clock(a.published_at)}</span></span>
                    <ExternalLink size={16} strokeWidth={1.5} className="mt-1 text-muted" aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <aside className="hidden xl:block" aria-label="Bet slip">
        <div className="sticky top-[88px] max-h-[calc(100vh-104px)] overflow-y-auto rounded-xl bg-panel"><SlipBody /></div>
      </aside>
    </div>
  );
}
