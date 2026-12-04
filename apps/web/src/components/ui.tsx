import type { ReactNode } from "react";

/** Story stage as plain words. The one status that matters on a news market is whether it is confirmed yet. */
export const STAGE_LABEL: Record<string, string> = {
  RUMOUR: "Unconfirmed", CONFIRMED: "Confirmed", DEVELOPING: "Developing", RESOLVED: "Settled",
};
const STAGE_DOT: Record<string, string> = {
  RUMOUR: "bg-accent", CONFIRMED: "bg-yes", DEVELOPING: "bg-ink-2", RESOLVED: "bg-muted",
};

export function Stage({ stage }: { stage: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs text-ink-2">
      <span className={`h-1.5 w-1.5 rounded-full ${STAGE_DOT[stage] ?? "bg-ink-2"}`} aria-hidden />
      {STAGE_LABEL[stage] ?? stage}
    </span>
  );
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="rounded-md bg-panel-2 px-2 py-0.5 text-xs text-ink-2">{children}</span>;
}

/** Demo markets are clearly marked, quietly. */
export function DemoTag() {
  return <span className="rounded px-1.5 font-mono text-[11px] leading-5 text-muted ring-1 ring-line-strong" title="Demo market for the hackathon walkthrough">demo</span>;
}

/** The signature: a mono wire dateline, e.g. "Reuters · 14:02 UTC". */
export function Dateline({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`font-mono text-xs text-muted tnum ${className}`}>{children}</p>;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-line bg-panel p-5 ${className}`}>{children}</div>;
}

export function ProbBar({ p }: { p: number | null }) {
  const v = p == null ? 0.5 : p;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-panel-2" aria-hidden>
      <div className="h-full rounded-full bg-yes transition-[width] duration-500" style={{ width: `${v * 100}%` }} />
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line-strong px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mx-auto mt-2 max-w-md text-sm text-ink-2">{children}</div>}
    </div>
  );
}

/** Quiet placeholder blocks while data loads, so the layout does not jump. */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-16 rounded-xl bg-panel" />)}
    </div>
  );
}

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-8">
      <h1 className="text-3xl font-medium tracking-[-0.01em]">{title}</h1>
      {children && <p className="mt-2 max-w-2xl text-ink-2">{children}</p>}
    </header>
  );
}
