import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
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

/** Free play (Wikipedia reader questions): one signed, points-only pick per question. */
export function useFreePlay() {
  const { publicKey, signMessage } = useWallet();
  const { setVisible } = useWalletModal();
  const qc = useQueryClient();
  const key = publicKey?.toBase58();
  const me = useQuery({ queryKey: ["daily-me", key], queryFn: () => api.dailyMe(key!), enabled: !!key, staleTime: 30_000 });
  const picked = new Set(me.data?.free_play_ids ?? []);
  async function pick(marketId: number): Promise<string> {
    if (!key) { setVisible(true); return ""; }
    try {
      const { message } = await api.playMessage(marketId);
      await api.playPick(key, marketId, await signText(signMessage, message));
      qc.invalidateQueries({ queryKey: ["daily-me"] });
      qc.invalidateQueries({ queryKey: ["players"] });
      return "";
    } catch (e) { return (e as Error).message; }
  }
  return { picked, pick };
}

/** "$25M" style amounts for cost-to-cheat figures. */
export function bigUsd(x: number) {
  for (const [u, n] of [["T", 1e12], ["B", 1e9], ["M", 1e6], ["k", 1e3]] as const) {
    if (x >= n) return `$${(x / n).toFixed(x / n >= 10 ? 0 : 1).replace(/\.0$/, "")}${u}`;
  }
  return `$${Math.round(x)}`;
}
