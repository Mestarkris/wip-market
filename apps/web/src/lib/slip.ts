import { create } from "zustand";
import { persist } from "zustand/middleware";

export type SlipLeg = { marketId: number; marketPda: string; storyId: number; question: string; side: "yes" | "no"; usdc: number };

type SlipState = {
  legs: SlipLeg[];
  open: boolean;
  add: (leg: SlipLeg) => string | null;
  update: (marketId: number, patch: Partial<SlipLeg>) => void;
  remove: (marketId: number) => void;
  clear: () => void;
  setOpen: (open: boolean) => void;
};

export const MAX_LEGS = 5;

export const useSlip = create<SlipState>()(persist((set, get) => ({
  legs: [],
  open: false,
  add: (leg) => {
    const legs = get().legs;
    if (legs.some((l) => l.marketId === leg.marketId)) return "This market is already on your slip.";
    if (legs.some((l) => l.storyId === leg.storyId))
      return "One leg per storyline: outcomes in the same story move together, so they can't be combined.";
    if (legs.length >= MAX_LEGS) return `A slip holds at most ${MAX_LEGS} legs.`;
    set({ legs: [...legs, leg], open: true });
    return null;
  },
  update: (marketId, patch) => set({ legs: get().legs.map((l) => (l.marketId === marketId ? { ...l, ...patch } : l)) }),
  remove: (marketId) => set({ legs: get().legs.filter((l) => l.marketId !== marketId) }),
  clear: () => set({ legs: [] }),
  setOpen: (open) => set({ open }),
}), { name: "wip-slip", partialize: (s) => ({ legs: s.legs }) }));
