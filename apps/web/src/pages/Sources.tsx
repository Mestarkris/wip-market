import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { Card, Empty, PageTitle } from "../components/ui";
import { outlet } from "../lib/format";

export function Sources() {
  const q = useQuery({ queryKey: ["leaderboard"], queryFn: api.leaderboard });
  const rows = (q.data ?? []).filter((s) => s.calls > 0);
  return (
    <div className="rise">
      <PageTitle title="Source reliability">When an outlet or account is first to report a claim, a confirmation market grades it. Scores come from settled markets, not opinions.</PageTitle>
      <div>
        {rows.length === 0 ? <Empty title="No graded sources yet">Scores appear once the first confirmation markets resolve</Empty> : (
          <Card className="overflow-hidden p-0">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted"><tr><th className="w-12 px-5 py-3 font-normal">Rank</th><th className="py-3 font-normal">Source</th><th className="py-3 text-right font-normal">Right</th><th className="px-5 py-3 text-right font-normal">Reliability</th></tr></thead>
              <tbody>{rows.map((s, i) => (
                <tr key={s.id} className="tnum border-t border-line"><td className="px-5 py-3 font-mono text-muted">{i + 1}</td><td className="py-3 font-semibold">{outlet(s.handle)}</td><td className="py-3 text-right font-mono text-ink-2">{s.correct} of {s.calls}</td>
                  <td className="px-5 py-3 text-right font-mono"><span className={s.score >= 0.6 ? "text-yes" : s.score < 0.4 ? "text-no" : ""}>{Math.round(s.score * 100)}%</span></td></tr>
              ))}</tbody>
            </table>
          </Card>
        )}
      </div>
    </div>
  );
}
