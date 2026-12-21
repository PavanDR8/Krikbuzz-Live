import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';

const BUCKETS = ['0-5', '6-10', '11+'];
const STATUS = { open: 'Open', locked: 'Locked (over in progress)', scored: 'Scored' };

export default function Predictions({ matchId, refreshKey, ballSeq }) {
  const { token } = useAuth();
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api(`/matches/${matchId}/predictions/me`, { token }).then(setData).catch((e) => setMsg({ err: true, text: e.message })), [matchId, token]);
  // Reload when an over is scored, and when a new over may have started (ball count changes the upcoming over).
  useEffect(() => { load(); }, [load, refreshKey, Math.floor((ballSeq || 0) / 3)]);

  const predict = async (bucket) => {
    setBusy(true); setMsg(null);
    try {
      await api(`/matches/${matchId}/predictions`, { method: 'POST', token, body: { innings: data.upcoming.innings, over: data.upcoming.over, bucket } });
      setMsg({ text: `Prediction saved: ${bucket} runs` });
      await load();
    } catch (e) { setMsg({ err: true, text: e.message }); await load(); } finally { setBusy(false); }
  };

  if (!data) return <div className="card text-sm text-slate-400" aria-busy="true">Loading predictions…</div>;
  const up = data.upcoming;
  const mine = data.predictions.find((p) => p.innings === up.innings && p.over === up.over);
  return (
    <section className="card space-y-4" aria-labelledby="pred-h">
      <div>
        <h2 id="pred-h" className="font-semibold">Predict the next over</h2>
        <p className="text-xs text-slate-400">Innings {up.innings} · Over {up.over + 1} · exact bucket 10 pts, adjacent 3 pts. Locks when the over's first ball is bowled.</p>
      </div>
      <div role="group" aria-label="Choose total runs for the upcoming over" className="grid grid-cols-3 gap-2">
        {BUCKETS.map((b) => (
          <button key={b} disabled={busy || !!mine} aria-pressed={mine?.bucket === b}
            onClick={() => predict(b)} className={`btn ${mine?.bucket === b ? 'btn-primary' : 'btn-ghost'}`}>{b}</button>
        ))}
      </div>
      {mine && <p className="text-sm text-live">You predicted <b>{mine.bucket}</b> for this over.</p>}
      {msg && <p role={msg.err ? 'alert' : 'status'} className={`text-sm ${msg.err ? 'text-red-400' : 'text-live'}`}>{msg.text}</p>}
      <div>
        <h3 className="mb-1 text-xs font-semibold uppercase text-slate-400">Your recent predictions</h3>
        {data.predictions.length === 0 ? <p className="text-sm text-slate-500">No predictions yet.</p> : (
          <table className="w-full text-sm"><thead className="text-left text-xs text-slate-400"><tr><th>Over</th><th>Pick</th><th>Status</th><th>Actual</th><th className="text-right">Pts</th></tr></thead>
            <tbody>{data.predictions.map((p) => (
              <tr key={`${p.innings}-${p.over}`} className="border-t border-white/5">
                <td className="py-1">{p.innings}.{p.over + 1}</td><td>{p.bucket}</td><td>{STATUS[p.status]}</td>
                <td>{p.over_runs ?? '–'}</td><td className="text-right font-bold">{p.points ?? '–'}</td>
              </tr>))}</tbody></table>
        )}
      </div>
    </section>
  );
}
