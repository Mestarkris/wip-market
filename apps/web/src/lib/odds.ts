import { create } from "zustand";
import { persist } from "zustand/middleware";

/** How odds read across the app: as a multiplier ("2.10x", what $1 returns) or as a chance ("48%"). */
export type OddsFormat = "x" | "pct";

export const useOddsFormat = create<{ format: OddsFormat; setFormat: (f: OddsFormat) => void }>()(persist(
  (set) => ({ format: "x", setFormat: (format) => set({ format }) }), { name: "wip-odds-format" }));

/** How the feed lays out stories: a grid of question cards (scan many prices) or full-width rows (read the news). */
export type FeedLayout = "grid" | "rows";

export const useFeedLayout = create<{ layout: FeedLayout; setLayout: (l: FeedLayout) => void }>()(persist(
  (set) => ({ layout: "grid", setLayout: (layout) => set({ layout }) }), { name: "wip-feed-layout" }));
