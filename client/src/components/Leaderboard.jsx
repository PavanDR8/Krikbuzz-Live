import { useEffect, useState } from 'react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function Leaderboard({ matchId, refreshKey }) {
  const { user } = useAuth();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { api(`/matches/${matchId}/leaderboard`).then((d) => setRows(d.leaderboard)).catch((e) => setError(e.message)); }, [matchId, refreshKey]);

  return (
    <section className="card" aria-labelledby="lb-h">
      <h2 id="lb-h" className="mb-2 font-semibold">Leaderboard</h2>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {!rows && !error && <p className="text-sm text-slate-400" aria-busy="true">Loading…</p>}
      {rows && rows.length === 0 && <p className="text-sm text-slate-500">No predictions scored yet. Be the first to predict an over!</p>}
      {rows && rows.length > 0 && (
        <table className="w-full text-sm">
          <caption className="sr-only">Prediction leaderboard</caption>
          <thead className="text-left text-xs text-slate-400"><tr><th scope="col">#</th><th scope="col">Fan</th><th scope="col" className="text-right">Correct</th><th scope="col" className="text-right">Points</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.userId} className={`border-t border-white/5 ${r.userId === user?.id ? 'bg-ai/10' : ''}`}>
              <td className="py-1.5">{r.rank}</td><td>{r.name}{r.userId === user?.id && ' (you)'}</td>
              <td className="text-right">{r.correct}</td><td className="text-right font-bold">{r.points}</td>
            </tr>))}</tbody>
        </table>
      )}
    </section>
  );
}
