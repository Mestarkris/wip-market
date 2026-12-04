import type { EventT } from "../lib/api";
import { clock, pct } from "../lib/format";

const SHOWN = ["article", "stage", "market", "proposed", "resolved", "unlocked", "disputed"];

/**
 * The market's moment: the YES price over time with the storyline's news pinned on it.
 * Each event gets a number on the time axis and a line in the list below, so every move has its report.
 */
export function PriceChart({ points, events, opening, openedAt }: {
  points: { yes_price: number; at: string }[]; events: EventT[]; opening: number; openedAt: string;
}) {
  const W = 720, H = 240, L = 8, R = 48, T = 16, B = 32;
  const now = Date.now();
  const series = [{ yes_price: opening, at: openedAt }, ...points]
    .map((p) => ({ p: p.yes_price, t: new Date(p.at).getTime() }))
    .filter((p) => p.t <= now).sort((a, b) => a.t - b.t);
  const t0 = series[0]?.t ?? now, t1 = Math.max(now, t0 + 60_000);
  const x = (t: number) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const y = (p: number) => T + (1 - p) * (H - T - B);
  const last = series[series.length - 1] ?? { p: opening, t: now };
  // step line: a price holds until the next trade moves it
  const d = series.map((p, i) => (i ? `H${x(p.t).toFixed(1)}V${y(p.p).toFixed(1)}` : `M${x(p.t).toFixed(1)},${y(p.p).toFixed(1)}`)).join("")
    + `H${x(t1).toFixed(1)}`;
  const area = `${d}V${y(0)}H${x(t0)}Z`;
  const marks = events.filter((e) => SHOWN.includes(e.kind)).map((e) => ({ ...e, t: new Date(e.at).getTime() }))
    .filter((e) => e.t >= t0 - 60_000 && e.t <= t1).slice(-6).map((e, i) => ({ ...e, n: i + 1, t: Math.max(e.t, t0) }));

  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Chance of yes over time, now ${pct(last.p)}`}>
        {[0, 0.5, 1].map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} stroke="currentColor" strokeOpacity={g === 0.5 ? 0.12 : 0.06} strokeDasharray={g === 0.5 ? "2 4" : undefined} className="text-ink" />
            <text x={W - R + 8} y={y(g) + 4} className="fill-muted font-mono text-[11px]">{pct(g)}</text>
          </g>
        ))}
        <path d={area} fill="var(--color-yes)" fillOpacity="0.07" />
        <path d={d} fill="none" stroke="var(--color-yes)" strokeWidth="2" strokeLinejoin="round" />
        {marks.map((m) => (
          <g key={m.n}>
            <line x1={x(m.t)} x2={x(m.t)} y1={T} y2={H - B} stroke="currentColor" strokeOpacity="0.14" className="text-ink" />
            <circle cx={x(m.t)} cy={H - B + 12} r="8" fill="var(--color-panel-2)" stroke="var(--color-line-strong)" />
            <text x={x(m.t)} y={H - B + 16} textAnchor="middle" className="fill-ink-2 font-mono text-[10px]">{m.n}</text>
          </g>
        ))}
        <circle cx={x(t1)} cy={y(last.p)} r="4" fill="var(--color-yes)" />
        <text x={W - R + 8} y={Math.min(Math.max(y(last.p) + 4, y(1) + 18), y(0) - 10)} className="fill-yes font-mono text-[12px]">{pct(last.p)}</text>
      </svg>
      <div className="tnum mt-1 flex justify-between pr-12 font-mono text-[11px] text-muted"><span>{clock(new Date(t0).toISOString())}</span><span>now</span></div>
      {marks.length > 0 && (
        <ol className="mt-5 space-y-2 border-t border-line pt-4">
          {marks.map((m) => (
            <li key={m.n} className="grid grid-cols-[20px_88px_1fr] items-baseline gap-2 text-sm">
              <span className="font-mono text-xs text-muted">{m.n}</span>
              <span className="tnum font-mono text-xs text-muted">{clock(m.at)}</span>
              {m.url ? <a href={m.url} target="_blank" rel="noreferrer" className="text-ink-2 transition-colors duration-150 hover:text-ink">{m.text}</a> : <span className="text-ink-2">{m.text}</span>}
            </li>
          ))}
        </ol>
      )}
      {series.length < 2 && <figcaption className="mt-3 text-sm text-muted">No trades yet. The line moves with the first trade.</figcaption>}
    </figure>
  );
}
