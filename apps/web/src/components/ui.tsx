import { TicketArt } from "./Art";
import type { ReactNode } from "react";

/** Story stage as plain words. The one status that matters on a news market is whether it is confirmed yet. */
export const STAGE_LABEL: Record<string, string> = {
  RUMOUR: "Unconfirmed", CONFIRMED: "Confirmed", DEVELOPING: "Developing", RESOLVED: "Settled",
};
const STAGE_DOT: Record<string, string> = {
  RUMOUR: "bg-gold", CONFIRMED: "bg-accent", DEVELOPING: "bg-ink-2", RESOLVED: "bg-muted",
};

export function Stage({ stage }: { stage: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs font-semibold text-ink-2">
      <span className={`h-1.5 w-1.5 rounded-full ${STAGE_DOT[stage] ?? "bg-ink-2"}`} aria-hidden />
      {STAGE_LABEL[stage] ?? stage}
    </span>
  );
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="rounded-md bg-panel-2 px-2 py-0.5 text-xs font-semibold text-ink-2">{children}</span>;
}

/** Demo markets are clearly marked, quietly. */
export function DemoTag() {
  return <span className="rounded-md bg-panel-2 px-1.5 text-[11px] font-semibold leading-5 text-muted" title="Demo market for the hackathon walkthrough">Demo</span>;
}

/** The signature: a mono wire dateline, e.g. "Reuters · 14:02 UTC". */
export function Dateline({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`text-xs font-semibold text-muted tnum ${className}`}>{children}</p>;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl bg-panel p-5 ${className}`}>{children}</div>;
}

export function ProbBar({ p }: { p: number | null }) {
  const v = p == null ? 0.5 : p;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-sunk" aria-hidden>
      <div className="h-full rounded-full bg-accent transition-[width] duration-500 ease-[var(--ease-out)]" style={{ width: `${v * 100}%` }} />
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl bg-panel px-6 py-10 text-center">
      <TicketArt className="mx-auto mb-4 h-24 w-40" />
      <p className="font-bold">{title}</p>
      {children && <div className="mx-auto mt-2 max-w-md text-sm text-ink-2">{children}</div>}
    </div>
  );
}

/** Quiet placeholder blocks while data loads, so the layout does not jump. */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-panel" style={{ animationDelay: `${i * 120}ms` }} />)}
    </div>
  );
}

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-6">
      <h1 className="font-display text-4xl font-bold uppercase leading-none tracking-[0.01em]">{title}</h1>
      {children && <p className="mt-2 max-w-2xl text-ink-2">{children}</p>}
    </header>
  );
}
