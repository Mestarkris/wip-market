import { useQuery } from "@tanstack/react-query";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { api } from "../lib/api";
import { useBalances, useOnchainMarkets, useWallet } from "../lib/hooks";
import { marketState } from "../lib/pm";
import { USDC_MINT } from "../lib/config";
import { usd } from "../lib/format";
import { MarketRow } from "../components/MarketCard";
import { Card, Empty, PageTitle } from "../components/ui";

export function Portfolio() {
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const markets = useQuery({ queryKey: ["markets-all"], queryFn: () => api.markets("live,proposed,final"), refetchInterval: 20_000 });
  const onchain = useOnchainMarkets(markets.data?.map((m) => m.onchain_pubkey) ?? []);
  const balances = useBalances();
  if (!wallet) return <Empty title="Connect a wallet to see your positions"><button onClick={() => setVisible(true)} className="mt-4 h-10 rounded-lg bg-accent px-4 text-sm font-medium text-accent-ink transition-colors duration-150 hover:bg-[#f7c457]">Connect wallet</button></Empty>;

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
    <div className="rise">
      <PageTitle title="Portfolio">Your test USDC and open positions, valued at live pm-AMM prices</PageTitle>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card><p className="text-sm text-ink-2">Cash</p><p className="tnum mt-2 font-mono text-3xl font-medium">{usd(balances.data?.get(USDC_MINT) ?? 0)}</p><p className="mt-1 text-xs text-muted">test USDC on devnet</p></Card>
        <Card><p className="text-sm text-ink-2">Positions</p><p className="tnum mt-2 font-mono text-3xl font-medium">{usd(total)}</p><p className="mt-1 text-xs text-muted">{rows.length} market{rows.length === 1 ? "" : "s"} at live prices</p></Card>
      </div>
      {rows.length === 0 ? <div className="mt-8"><Empty title="No positions yet">Pick a live market and take a side. Positions show up here as soon as the trade confirms.</Empty></div> : rows.map((r) => (
        <div key={r.m.id} className="mt-4">
          <MarketRow m={r.m} acct={r.a} />
          <p className="tnum mt-2 px-1 font-mono text-xs text-muted">{r.yes > 0 && `${r.yes.toFixed(2)} YES `}{r.no > 0 && `${r.no.toFixed(2)} NO `}· worth {usd(r.value)}{r.claimable && <span className="text-accent"> · ready to claim on the market page</span>}</p>
        </div>
      ))}
    </div>
  );
}
