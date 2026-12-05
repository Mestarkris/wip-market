import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Side = "yes" | "no";
/** marketPda is "" for house questions, which have no pm-AMM market; price is the yes price when tapped. */
export type SlipLeg = { marketId: number; marketPda: string; storyId: number; question: string; side: Side; usdc: number; price?: number };

export type SlipMode = "combo" | "singles";

type SlipState = {
  legs: SlipLeg[];
  open: boolean;
  acceptChanges: boolean;
  mode: SlipMode;
  comboStake: number;
  setMode: (m: SlipMode) => void;
  setComboStake: (n: number) => void;
  add: (leg: SlipLeg) => string | null;
  /** One-tap from a price button: add, switch side, or remove when the same side is tapped again. */
  toggle: (leg: SlipLeg) => string | null;
  update: (marketId: number, patch: Partial<SlipLeg>) => void;
  remove: (marketId: number) => void;
  clear: () => void;
  setOpen: (open: boolean) => void;
  setAcceptChanges: (v: boolean) => void;
};

export const MAX_LEGS = 8;
export const DEFAULT_STAKE = 10;
/** Slippage allowed when placing: 3% if the user accepts price changes, 0.5% otherwise. */
export const slippageFor = (acceptChanges: boolean) => (acceptChanges ? 0.03 : 0.005);

export const useSlip = create<SlipState>()(persist((set, get) => ({
  legs: [],
  open: false,
  acceptChanges: true,
  mode: "combo",
  comboStake: 10,
  setMode: (mode) => set({ mode }),
  setComboStake: (comboStake) => set({ comboStake }),
  add: (leg) => {
    const legs = get().legs;
    if (legs.some((l) => l.marketId === leg.marketId)) return "This market is already on your slip";
    if (legs.some((l) => l.storyId === leg.storyId))
      return "One pick per storyline: questions on the same story move together";
    if (legs.length >= MAX_LEGS) return `A slip holds at most ${MAX_LEGS} picks`;
    set({ legs: [...legs, leg] });
    return null;
  },
  toggle: (leg) => {
    const existing = get().legs.find((l) => l.marketId === leg.marketId);
    if (existing && existing.side === leg.side) { get().remove(leg.marketId); return null; }
    if (existing) { get().update(leg.marketId, { side: leg.side }); return null; }
    return get().add(leg);
  },
  update: (marketId, patch) => set({ legs: get().legs.map((l) => (l.marketId === marketId ? { ...l, ...patch } : l)) }),
  remove: (marketId) => set({ legs: get().legs.filter((l) => l.marketId !== marketId) }),
  clear: () => set({ legs: [] }),
  setOpen: (open) => set({ open }),
  setAcceptChanges: (acceptChanges) => set({ acceptChanges }),
}), { name: "wip-slip", partialize: (s) => ({ legs: s.legs, acceptChanges: s.acceptChanges, mode: s.mode, comboStake: s.comboStake }) }));

/** Share format in the URL: ?slip=10y10,12n5 (market id, side, stake). */
export const encodeSlip = (legs: SlipLeg[]) => legs.map((l) => `${l.marketId}${l.side === "yes" ? "y" : "n"}${l.usdc}`).join(",");

export function decodeSlip(s: string) {
  return s.split(",").flatMap((part) => {
    const m = /^(\d+)([yn])(\d+(?:\.\d+)?)$/.exec(part.trim());
    return m ? [{ marketId: Number(m[1]), side: (m[2] === "y" ? "yes" : "no") as Side, usdc: Number(m[3]) }] : [];
  }).slice(0, MAX_LEGS);
}
