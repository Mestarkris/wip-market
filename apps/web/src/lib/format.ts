/** One format for every number and time on screen: $1,234.56, 35%, and UTC datelines like "6 Dec 23:03 UTC". */
export const pct = (p: number | null | undefined) => (p == null ? "–" : `${Math.round(p * 100)}%`);
export const cents = (p: number) => `${Math.round(p * 100)}¢`;
export const usd = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "6 Dec 23:03 UTC". Markets settle at a UTC moment, so every deadline is shown in UTC. */
export function utc(iso: string) {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** "14:02 UTC" for today, otherwise "3 Dec 14:02 UTC". */
export function clock(iso: string) {
  const d = new Date(iso), now = new Date();
  const today = d.getUTCFullYear() === now.getUTCFullYear() && d.getUTCMonth() === now.getUTCMonth()
    && d.getUTCDate() === now.getUTCDate();
  return today ? `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC` : utc(iso);
}

export function timeLeft(iso: string) {
  const s = Math.floor((new Date(iso).getTime() - Date.now()) / 1000);
  if (s <= 0) return "Closed";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h left` : h ? `${h}h ${m}m left` : `${m}m left`;
}

export function ago(iso: string) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export const outlet = (s: string) => s.replace(/^www\./, "");

/** Human name of a resolution source, without the machine rule some carry, e.g. "(bitcoin >= 49400)". */
export const sourceName = (s: string) => s.replace(/\s*\([^)]*(>=|<=)[^)]*\)\s*$/, "").trim();

export const hostname = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
