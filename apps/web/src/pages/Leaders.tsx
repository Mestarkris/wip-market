import { useQuery } from "@tanstack/react-query";
import { useWallet as useAdapterWallet } from "@solana/wallet-adapter-react";
import { Flame, Gift } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { Card, Empty, PageTitle } from "../components/ui";

const DOT: Record<string, string> = { won: "bg-accent", lost: "bg-no", void: "bg-muted", pending: "bg-line-strong" };

/** Best callers on the free daily pick: points for each correct call, streaks for calls in a row. */
export function Leaders() {
  const players = useQuery({ queryKey: ["players"], queryFn: api.players, refetchInterval: 60_000 });
  const { publicKey } = useAdapterWallet();
  const key = publicKey?.toBase58();
  const me = useQuery({ queryKey: ["daily-me", key], queryFn: () => api.dailyMe(key!), enabled: !!key });
  const rows = players.data ?? [];
  return (
    <div className="rise">
      <PageTitle title="Leaderboard">One free pick a day on the question of the day. 10 points for each right call, no stake needed</PageTitle>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        {rows.length === 0 ? <Empty title="No calls graded yet">Make today's free pick on the News page; the table fills as questions settle</Empty> : (
          <Card className="self-start overflow-hidden p-0">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted"><tr><th className="w-12 px-5 py-3 font-normal">Rank</th><th className="py-3 font-normal">Wallet</th><th className="py-3 text-right font-normal">Right</th><th className="py-3 text-right font-normal">Streak</th><th className="px-5 py-3 text-right font-normal">Points</th></tr></thead>
              <tbody>{rows.map((p, i) => (
                <tr key={p.wallet} className="tnum border-t border-line">
                  <td className={`px-5 py-3 font-display text-lg font-bold ${i === 0 ? "text-gold" : "text-muted"}`}>{i + 1}</td>
                  <td className="py-3 font-semibold">{p.wallet}</td>
                  <td className="py-3 text-right text-ink-2">{p.won} of {p.won + p.lost}</td>
                  <td className="py-3 text-right">{p.streak > 1 ? <span className="inline-flex items-center gap-1 text-gold"><Flame size={13} strokeWidth={2.5} aria-hidden />{p.streak}</span> : <span className="text-muted">{p.streak}</span>}</td>
                  <td className="px-5 py-3 text-right font-bold">{p.points}</td>
                </tr>
              ))}</tbody>
            </table>
          </Card>
        )}
        <Card className="self-start">
          <h2 className="flex items-center gap-2 font-bold"><Gift size={18} strokeWidth={2} className="text-accent" aria-hidden />Your calls</h2>
          {!key ? <p className="mt-3 text-sm text-ink-2">Connect a wallet to see your points and streak</p> : !me.data ? <p className="mt-3 text-sm text-muted">Loading</p> : (
            <>
              <div className="mt-4 grid grid-cols-3 gap-3">
                <div><p className="text-xs font-semibold text-ink-2">Points</p><p className="tnum font-display text-3xl font-bold">{me.data.points}</p></div>
                <div><p className="text-xs font-semibold text-ink-2">Right</p><p className="tnum font-display text-3xl font-bold">{me.data.won}</p></div>
                <div><p className="text-xs font-semibold text-ink-2">Streak</p><p className={`tnum font-display text-3xl font-bold ${me.data.streak > 1 ? "text-gold" : ""}`}>{me.data.streak}</p></div>
              </div>
              {me.data.history.length === 0 ? <p className="mt-4 text-sm text-ink-2">No picks yet. <Link to="/" className="font-semibold text-accent hover:underline">Make today's pick</Link></p> : (
                <ul className="mt-4 space-y-2">
                  {me.data.history.map((h) => (
                    <li key={h.day} className="grid grid-cols-[8px_minmax(0,1fr)_auto] items-center gap-3 text-sm">
                      <span className={`h-2 w-2 rounded-full ${DOT[h.result] ?? "bg-muted"}`} aria-label={h.result} />
                      <span className="truncate text-ink-2">{h.question}: <span className="text-ink">{h.label}</span></span>
                      <span className="tnum text-xs text-muted">{h.day.slice(5)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
