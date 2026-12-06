import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useWallet as useAdapterWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { ExternalLink, HandCoins, Share2 } from "lucide-react";
import { signText } from "../lib/extras";
import { shareWin } from "../lib/shareCard";
import { Link } from "react-router-dom";
import { api, type ComboT } from "../lib/api";
import { useBalances, useOnchainMarkets, useWallet } from "../lib/hooks";
import { marketState } from "../lib/pm";
import { explorerTx, USDC_MINT } from "../lib/config";
import { fmtX } from "../lib/combo";
import { clock, usd } from "../lib/format";
import { MarketRow } from "../components/MarketCard";
import { Card, Empty, PageTitle } from "../components/ui";

const net = (c: ComboT) => (c.payout ?? 0) - c.stake;
const isSettled = (c: ComboT) => c.result !== "pending";

function Stat({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "yes" | "no" | "gold" }) {
  return (
    <Card>
      <p className="text-xs font-semibold text-ink-2">{label}</p>
      <p className={`tnum mt-2 font-display text-4xl font-bold leading-none ${tone === "yes" ? "text-yes" : tone === "no" ? "text-no" : tone === "gold" ? "text-gold" : ""}`}>{value}</p>
      <p className="mt-2 text-xs text-muted">{note}</p>
    </Card>
  );
}

/** Running profit and loss over settled combos, one step per settlement. */
function PnlChart({ combos }: { combos: ComboT[] }) {
  const done = combos.filter(isSettled).sort((a, b) => +new Date(a.settled_at ?? a.created_at) - +new Date(b.settled_at ?? b.created_at));
  if (done.length < 2) {
    return <p className="grid h-48 place-items-center text-sm text-muted">The chart starts after your second settled bet</p>;
  }
  let run = 0;
  const pts = [0, ...done.map((c) => (run += net(c)))];
  const W = 640, H = 200, P = 8;
  const lo = Math.min(0, ...pts), hi = Math.max(0, ...pts), span = hi - lo || 1;
  const x = (i: number) => P + (i / (pts.length - 1)) * (W - 2 * P);
  const y = (v: number) => P + (1 - (v - lo) / span) * (H - 2 * P);
  const line = pts.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  const tone = last >= 0 ? "var(--color-yes)" : "var(--color-no)";
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-48 w-full" preserveAspectRatio="none" role="img" aria-label={`Net result ${usd(last)} over ${done.length} settled bets`}>
        <line x1={P} x2={W - P} y1={y(0)} y2={y(0)} stroke="var(--color-line-strong)" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
        <path d={`${line} L${x(pts.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill={tone} opacity="0.08" />
        <path d={line} fill="none" stroke={tone} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="tnum mt-2 flex justify-between font-mono text-xs text-muted">
        <span>first bet</span><span>{done.length} settled</span>
      </div>
    </div>
  );
}

const RESULT: Record<ComboT["result"], [string, string]> = {
  pending: ["In play", "text-accent"], won: ["Won", "text-gold"], cashout: ["Cashed out", "text-gold"], lost: ["Lost", "text-no"], void: ["Refunded", "text-ink-2"], refund: ["Refunded", "text-ink-2"],
};
const LEG_DOT: Record<string, string> = { won: "bg-gold", lost: "bg-no", void: "bg-muted", pending: "bg-line-strong" };

/** Sell an open bet back to the house: shows today's value, asks the wallet to sign the amount, then the house pays it. */
function CashOut({ c }: { c: ComboT }) {
  const qc = useQueryClient();
  const { signMessage } = useAdapterWallet();
  const [state, setState] = useState<"idle" | "confirm" | "busy">("idle");
  const [err, setErr] = useState("");
  const quote = useQuery({ queryKey: ["cashout", c.id], queryFn: () => api.cashoutQuote(c.id), refetchInterval: 15_000 });
  const q = quote.data;
  if (!q) return null;
  if (!q.value) return <span className="text-xs font-semibold text-muted">{q.reason}</span>;
  async function go() {
    if (state === "idle") return setState("confirm");
    setState("busy"); setErr("");
    try {
      const fresh = await api.cashoutQuote(c.id);
      if (!fresh.value || !fresh.message) throw new Error(fresh.reason || "Cash out is not available");
      const sig = await signText(signMessage, fresh.message);
      await api.cashout(c.id, fresh.value, sig);
      qc.invalidateQueries({ queryKey: ["combos"] });
    } catch (e) { setErr((e as Error).message); setState("idle"); }
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <button onClick={go} disabled={state === "busy"} className={`press inline-flex h-9 items-center gap-2 rounded-lg px-3 text-[13px] font-bold disabled:opacity-60 ${
        state === "confirm" ? "bg-accent text-accent-ink hover:bg-accent-hover" : "bg-panel-2 text-ink hover:bg-panel-3"}`}>
        <HandCoins size={15} strokeWidth={2} aria-hidden />
        <span className="tnum">{state === "busy" ? "Cashing out" : state === "confirm" ? `Confirm ${usd(q.value)}` : `Cash out ${usd(q.value)}`}</span>
      </button>
      {state === "confirm" && <button onClick={() => setState("idle")} className="text-xs font-semibold text-muted hover:text-ink">Keep the bet</button>}
      {err && <span role="alert" className="text-xs font-semibold text-no">{err}</span>}
    </span>
  );
}

function ComboRow({ c }: { c: ComboT }) {
  const [text, color] = RESULT[c.result];
  const paying = (c.result === "won" || c.result === "void" || c.result === "refund" || c.result === "cashout") && c.status !== "paid";
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-bold">{c.legs.length > 1 ? "Combo" : "Bet"} #{c.id}</span>
        <span className="tnum font-mono text-xs text-muted">{c.legs.length} pick{c.legs.length === 1 ? "" : "s"} · {fmtX(c.odds)} · {clock(c.created_at)}</span>
        <span className={`tnum ml-auto text-sm font-bold ${color}`}>
          {text} {c.result === "pending" ? `· to win ${usd(c.potential_payout)}` : c.result === "lost" ? `· ${usd(-c.stake)}` : `· ${usd(c.payout ?? 0)}`}
        </span>
      </div>
      <ul className="mt-3 space-y-1.5">
        {c.legs.map((l) => (
          <li key={l.market_id} className="grid grid-cols-[8px_minmax(0,1fr)_auto] items-center gap-3 text-sm">
            <span className={`h-2 w-2 rounded-full ${LEG_DOT[l.result]}`} aria-label={l.result} />
            <Link to={`/market/${l.market_id}`} className="truncate text-ink-2 transition-colors duration-150 hover:text-ink">
              {l.option_label ? `${l.group_title}: ${l.option_label}` : l.question}
            </Link>
            <span className="tnum font-mono text-xs text-muted">{l.side === "yes" ? "Yes" : "No"} {fmtX(l.odds)}</span>
          </li>
        ))}
      </ul>
      <p className="tnum mt-3 flex flex-wrap gap-x-4 font-mono text-xs text-muted">
        <span>Stake {usd(c.stake)}</span>
        {c.deposit_sig && <a href={explorerTx(c.deposit_sig)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-ink">stake tx <ExternalLink size={12} strokeWidth={1.5} aria-hidden /></a>}
        {c.payout_sig && <a href={explorerTx(c.payout_sig)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-gold hover:text-ink">payout tx <ExternalLink size={12} strokeWidth={1.5} aria-hidden /></a>}
        {paying && <span className="text-accent">payout on its way</span>}
      </p>
      {(c.status === "open" || c.result === "won" || c.result === "cashout") && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {c.status === "open" && <CashOut c={c} />}
          {(c.result === "won" || c.result === "cashout") && (
            <button onClick={() => shareWin(c)} className="press inline-flex h-9 items-center gap-2 rounded-lg bg-panel-2 px-3 text-[13px] font-bold text-ink hover:bg-panel-3">
              <Share2 size={15} strokeWidth={2} className="text-gold" aria-hidden />Share card
            </button>
          )}
        </div>
      )}
    </li>
  );
}

export function Portfolio() {
  const wallet = useWallet();
  const key = wallet?.publicKey.toBase58();
  const { setVisible } = useWalletModal();
  const markets = useQuery({ queryKey: ["markets-all"], queryFn: () => api.markets("live,proposed,final"), refetchInterval: 20_000 });
  const combos = useQuery({ queryKey: ["combos", key], queryFn: () => api.combos.mine(key!), enabled: !!key, refetchInterval: 15_000 });
  const onchain = useOnchainMarkets(markets.data?.map((m) => m.onchain_pubkey) ?? []);
  const balances = useBalances();
  if (!wallet) return <Empty title="Connect a wallet to see your dashboard"><button onClick={() => setVisible(true)} className="mt-4 h-10 press rounded-lg bg-accent px-4 text-sm font-bold text-accent-ink hover:bg-accent-hover">Connect wallet</button></Empty>;

  const rows = (markets.data ?? []).flatMap((m) => {
    const a = m.onchain_pubkey ? onchain.data?.get(m.onchain_pubkey) : undefined;
    if (!a) return [];
    const st = marketState(a);
    const yes = balances.data?.get(st.yesMint.toBase58()) ?? 0, no = balances.data?.get(st.noMint.toBase58()) ?? 0;
    if (yes + no < 0.0001) return [];
    const value = st.resolved ? (st.winningSide === 1 ? yes : no) : yes * st.yesPrice + no * (1 - st.yesPrice);
    return [{ m, a, yes, no, value, claimable: st.resolved && value > 0 }];
  });
  const list = combos.data ?? [];
  const open = list.filter((c) => c.result === "pending");
  const settled = list.filter(isSettled);
  const won = settled.filter((c) => c.result === "won" || c.result === "cashout");
  const pnl = settled.reduce((s, c) => s + net(c), 0);
  const positions = rows.reduce((s, r) => s + r.value, 0);

  return (
    <div className="rise">
      <PageTitle title="My bets">Your test USDC, bets in play and results, all on Solana devnet</PageTitle>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Wallet" value={usd(balances.data?.get(USDC_MINT) ?? 0)} note="test USDC" />
        <Stat label="In play" value={usd(open.reduce((s, c) => s + c.stake, 0) + positions)} note={`${open.length} bet${open.length === 1 ? "" : "s"}, ${rows.length} single${rows.length === 1 ? "" : "s"}`} />
        <Stat label="Won" value={usd(won.reduce((s, c) => s + (c.payout ?? 0), 0))} note={`${won.length} of ${settled.length} settled bets`} tone={won.length ? "gold" : undefined} />
        <Stat label="Net result" value={`${pnl > 0 ? "+" : ""}${usd(pnl)}`} note="settled bets, after stakes" tone={pnl > 0 ? "yes" : pnl < 0 ? "no" : undefined} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <h2 className="font-bold">Profit and loss</h2>
          <div className="mt-4"><PnlChart combos={list} /></div>
        </Card>
        <Card>
          <h2 className="font-bold">How bets pay</h2>
          <ol className="mt-4 space-y-3 text-sm text-ink-2">
            <li>Your stake goes to the house wallet with a memo naming the combo, and the engine checks it on-chain</li>
            <li>Odds lock when you place. A combo multiplies every pick, less a 5% house margin</li>
            <li>When your picks settle your way, the house sends the payout to this wallet. Nothing to claim</li>
            <li>Before a pick's event starts you can cash out at today's odds, less the same 5%. You sign the amount; no fee to send</li>
          </ol>
        </Card>
      </div>

      <section className="mt-10">
        <h2 className="mb-3 font-bold">Bets <span className="tnum font-mono text-sm text-muted">{list.length}</span></h2>
        {list.length === 0 ? <Empty title="No bets yet">Tap the odds on any story on the News page to place a bet</Empty> : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl bg-panel">{list.map((c) => <ComboRow key={c.id} c={c} />)}</ul>
        )}
      </section>

      <section className="mt-10">
        <h2 className="mb-3 font-bold">Single picks <span className="tnum font-mono text-sm text-muted">{rows.length}</span></h2>
        {rows.length === 0 ? <Empty title="No single picks">Singles trade on pm-AMM and show here as soon as the trade confirms</Empty> : rows.map((r) => (
          <div key={r.m.id} className="mt-4">
            <MarketRow m={r.m} acct={r.a} />
            <p className="tnum mt-2 px-1 font-mono text-xs text-muted">{r.yes > 0 && `${r.yes.toFixed(2)} YES `}{r.no > 0 && `${r.no.toFixed(2)} NO `}· worth {usd(r.value)}{r.claimable && <span className="text-accent"> · ready to claim on the market page</span>}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
