import { useState } from 'react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';

const EXAMPLES = ['Who is the top scorer?', 'How many wickets have fallen?', 'What is the current run rate?', 'How many runs were scored in the last over?'];

export default function AskMatch({ matchId }) {
  const { token } = useAuth();
  const [q, setQ] = useState('');
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(false);

  const ask = async (question) => {
    if (!question.trim()) return;
    setBusy(true);
    try {
      const { answer, source } = await api(`/matches/${matchId}/ask`, { method: 'POST', token, body: { question } });
      setLog((l) => [{ q: question, a: answer, source }, ...l]);
      setQ('');
    } catch (e) { setLog((l) => [{ q: question, a: e.message, error: true }, ...l]); } finally { setBusy(false); }
  };

  return (
    <section className="card space-y-3" aria-labelledby="ask-h">
      <div>
        <h2 id="ask-h" className="font-semibold">Ask the Match <span className="ml-1 rounded bg-ai/20 px-1.5 text-[10px] font-bold text-ai">AI</span></h2>
        <p className="text-xs text-slate-400">Answers are computed from stored match data, never invented.</p>
      </div>
      <div className="flex flex-wrap gap-2">{EXAMPLES.map((e) => <button key={e} className="btn btn-ghost !py-1 text-xs" disabled={busy} onClick={() => ask(e)}>{e}</button>)}</div>
      <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="flex gap-2">
        <label htmlFor="ask-input" className="sr-only">Your question</label>
        <input id="ask-input" className="input" value={q} maxLength={300} onChange={(e) => setQ(e.target.value)} placeholder="Ask about the score, wickets, run rate…" />
        <button className="btn btn-primary" disabled={busy || !q.trim()}>{busy ? 'Thinking…' : 'Ask'}</button>
      </form>
      <ul className="space-y-3" aria-live="polite">
        {log.length === 0 && <li className="text-sm text-slate-500">No questions yet.</li>}
        {log.map((x, i) => (
          <li key={i} className="rounded-xl bg-white/5 p-3 text-sm">
            <p className="text-slate-400">Q: {x.q}</p>
            <p className={x.error ? 'text-red-400' : 'text-white'}>{x.a}</p>
            {x.source && <p className="mt-1 text-[10px] uppercase text-slate-500">source: {x.source}</p>}
          </li>))}
      </ul>
    </section>
  );
}
