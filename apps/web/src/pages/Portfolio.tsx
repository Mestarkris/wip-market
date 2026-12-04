import { useQuery } from "@tanstack/react-query";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { api } from "../lib/api";
import { useBalances, useOnchainMarkets, useWallet } from "../lib/hooks";
import { marketState } from "../lib/pm";
import { USDC_MINT } from "../lib/config";
import { usd } from "../lib/format";
import { MarketRow } from "../components/MarketCard";
import { Card, Empty } from "../components/ui";

export function Portfolio() {
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const markets = useQuery({ queryKey: ["markets-all"], queryFn: () => api.markets("live,proposed,final"), refetchInterval: 20_000 });
  const onchain = useOnchainMarkets(markets.data?.map((m) => m.onchain_pubkey) ?? []);
  const balances = useBalances();
  if (!wallet) return <Empty title="Connect a wallet to see your positions"><button onClick={() => setVisible(true)} className="mt-3 rounded-xl bg-accent px-4 py-2 font-semibold text-black">Connect wallet</button></Empty>;

  const rows = (markets.data ?? []).flatMap((m) => {
    const a = m.onchain_pubkey ? onchain.data?.get(m.onchain_pubkey) : undefined;
    if (!a) return [];
    const st = marketState(a);
    const yes = balances.data?.get(st.yesMint.toBase58()) ?? 0, no = balances.data?.get(st.noMint.toBase58()) ?? 0;
    if (yes + no < 0.0001) return [];
    const value = st.resolved ? (st.winningSide === 1 ? yes : no) : yes * st.yesPrice + no * (1 - st.yesPrice);
    return [{ m, a, yes, no, value, claimable: st.resolved && value > 0 }];
  });
  const total = rows.reduce((s, r) => s + r.value, 0);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card><p className="text-sm text-muted">Cash (test USDC)</p><p className="text-2xl font-bold">{usd(balances.data?.get(USDC_MINT) ?? 0)}</p></Card>
        <Card><p className="text-sm text-muted">Positions value (live prices)</p><p className="text-2xl font-bold">{usd(total)}</p></Card>
      </div>
      {rows.length === 0 ? <Empty title="No positions yet">Pick a story on the feed and make your first call.</Empty> : rows.map((r) => (
        <Card key={r.m.id}>
          <MarketRow m={r.m} acct={r.a} />
          <p className="mt-2 text-sm text-muted">{r.yes > 0 && `${r.yes.toFixed(2)} YES `}{r.no > 0 && `${r.no.toFixed(2)} NO `}· worth {usd(r.value)} {r.claimable && <b className="text-accent">· ready to claim on the market page</b>}</p>
        </Card>
      ))}
    </div>
  );
}
