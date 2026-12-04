import { useQuery } from "@tanstack/react-query";
import { useAnchorWallet } from "@solana/wallet-adapter-react";
import type { Wallet } from "@anchor-lang/core";
import { fetchMarkets, tokenBalances } from "./pm";

export function useWallet() {
  return useAnchorWallet() as unknown as Wallet | undefined;
}

export function useOnchainMarkets(pubkeys: (string | null | undefined)[]) {
  const keys = pubkeys.filter(Boolean) as string[];
  return useQuery({ queryKey: ["onchain", keys.sort().join(",")], queryFn: () => fetchMarkets(keys), enabled: keys.length > 0, refetchInterval: 15_000 });
}

export function useBalances() {
  const w = useWallet();
  return useQuery({ queryKey: ["balances", w?.publicKey.toBase58()], queryFn: () => tokenBalances(w!.publicKey), enabled: !!w, refetchInterval: 20_000 });
}
