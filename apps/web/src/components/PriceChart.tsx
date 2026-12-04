import type { EventT } from "../lib/api";

/** YES-price line with storyline events as markers, so every move links to the news that caused it. */
export function PriceChart({ points, events }: { points: { yes_price: number; at: string }[]; events: EventT[] }) {
  const W = 640, H = 180, P = 8;
  if (points.length < 1) return <div className="grid h-[180px] place-items-center text-sm text-muted">No trades yet</div>;
  const pts = points.length === 1 ? [points[0], { ...points[0], at: new Date().toISOString() }] : points;
  const t0 = new Date(pts[0].at).getTime(), t1 = Math.max(new Date(pts[pts.length - 1].at).getTime(), Date.now());
  const x = (t: number) => P + ((t - t0) / Math.max(t1 - t0, 1)) * (W - 2 * P);
  const y = (p: number) => P + (1 - p) * (H - 2 * P);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(new Date(p.at).getTime()).toFixed(1)},${y(p.yes_price).toFixed(1)}`).join(" ");
  const marks = events.filter((e) => ["article", "stage", "proposed", "resolved", "market", "unlocked"].includes(e.kind))
    .map((e) => ({ ...e, t: new Date(e.at).getTime() })).filter((e) => e.t >= t0 && e.t <= t1);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[180px] w-full" role="img" aria-label="YES price over time">
      {[0.25, 0.5, 0.75].map((g) => <line key={g} x1={P} x2={W - P} y1={y(g)} y2={y(g)} stroke="var(--color-line)" strokeDasharray="3 4" />)}
      {marks.map((m, i) => (
        <g key={i}><line x1={x(m.t)} x2={x(m.t)} y1={P} y2={H - P} stroke="var(--color-accent)" strokeOpacity="0.35" />
          <circle cx={x(m.t)} cy={P + 3} r="3" fill="var(--color-accent)"><title>{m.text}</title></circle></g>
      ))}
      <path d={d} fill="none" stroke="var(--color-yes)" strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  );
}
