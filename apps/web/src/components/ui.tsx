import type { ReactNode } from "react";

const STAGE: Record<string, string> = {
  RUMOUR: "bg-amber-400/15 text-amber-300", CONFIRMED: "bg-emerald-400/15 text-emerald-300",
  DEVELOPING: "bg-sky-400/15 text-sky-300", RESOLVED: "bg-zinc-400/15 text-zinc-300",
};

export function StageBadge({ stage }: { stage: string }) {
  return <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${STAGE[stage] ?? STAGE.DEVELOPING}`}>{stage.toLowerCase()}</span>;
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="rounded-md bg-panel-2 px-2 py-0.5 text-xs text-muted">{children}</span>;
}

export function DemoTag() {
  return <span className="rounded-md bg-fuchsia-500/15 px-2 py-0.5 text-xs font-semibold text-fuchsia-300">DEMO</span>;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-line bg-panel p-4 ${className}`}>{children}</div>;
}

export function ProbBar({ p }: { p: number | null }) {
  const v = p == null ? 0.5 : p;
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-full bg-no/30" aria-hidden>
      <div className="bg-yes" style={{ width: `${v * 100}%` }} />
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-line p-8 text-center"><p className="font-medium">{title}</p>{children && <div className="mt-2 text-sm text-muted">{children}</div>}</div>;
}
