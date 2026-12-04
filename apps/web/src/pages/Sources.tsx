import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { Card, Empty } from "../components/ui";

export function Sources() {
  const q = useQuery({ queryKey: ["leaderboard"], queryFn: api.leaderboard });
  const rows = (q.data ?? []).filter((s) => s.calls > 0);
  return (
    <div>
      <h1 className="text-2xl font-bold">Source reliability</h1>
      <p className="mt-1 max-w-2xl text-muted">When an outlet or account is first to report a claim, a confirmation market grades it. Scores come from settled markets, not opinions.</p>
      <div className="mt-6">
        {rows.length === 0 ? <Empty title="No graded sources yet">Scores appear after the first confirmation markets resolve.</Empty> : (
          <Card className="p-0">
            <table className="w-full text-sm">
              <thead className="text-left text-muted"><tr><th className="p-3">#</th><th>Source</th><th className="text-right">Confirmed</th><th className="p-3 text-right">Reliability</th></tr></thead>
              <tbody>{rows.map((s, i) => (
                <tr key={s.id} className="border-t border-line"><td className="p-3 text-muted">{i + 1}</td><td className="font-medium">{s.handle}</td><td className="text-right">{s.correct}/{s.calls}</td>
                  <td className="p-3 text-right"><span className={s.score >= 0.6 ? "text-yes" : s.score < 0.4 ? "text-no" : ""}>{Math.round(s.score * 100)}%</span></td></tr>
              ))}</tbody>
            </table>
          </Card>
        )}
      </div>
    </div>
  );
}
