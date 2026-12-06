import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

/** Today's featured question; its boosted option pays more on the yes side. */
export function useDaily() {
  return useQuery({ queryKey: ["daily"], queryFn: api.daily, refetchInterval: 60_000, staleTime: 30_000 });
}

/** Odds factor for one pick: the boost when it is today's boosted option on the yes side, else 1. */
export function useBoost() {
  const d = useDaily().data;
  return (marketId: number, side: "yes" | "no") => (d && side === "yes" && d.boosted_market_id === marketId && d.status === "live" ? d.boost : 1);
}

export const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

/** Signs a plain-text message with the connected wallet (proves the wallet asked for it; nothing moves). */
export async function signText(signMessage: ((m: Uint8Array) => Promise<Uint8Array>) | undefined, text: string) {
  if (!signMessage) throw new Error("This wallet cannot sign messages. Try Phantom or Solflare");
  return toB64(await signMessage(new TextEncoder().encode(text)));
}

/** Bets and money staked per open question option (house bets), for card footers. */
export function useStats() {
  return useQuery({ queryKey: ["stats"], queryFn: api.stats, refetchInterval: 30_000, staleTime: 15_000 });
}
