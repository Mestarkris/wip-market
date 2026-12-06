import { create } from "zustand";
import { persist } from "zustand/middleware";

/** How odds read across the app: as a multiplier ("2.10x", what $1 returns) or as a chance ("48%"). */
export type OddsFormat = "x" | "pct";

export const useOddsFormat = create<{ format: OddsFormat; setFormat: (f: OddsFormat) => void }>()(persist(
  (set) => ({ format: "x", setFormat: (format) => set({ format }) }), { name: "wip-odds-format" }));
