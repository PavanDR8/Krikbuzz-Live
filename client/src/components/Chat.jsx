import { useEffect, useRef, useState } from 'react';
import { api } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function Chat({ matchId, incoming }) {
  const { token } = useAuth();
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const end = useRef(null);

  useEffect(() => { api(`/matches/${matchId}/chat?limit=50`).then((d) => setMessages(d.messages)).catch(() => {}); }, [matchId]);
  useEffect(() => { // live messages pushed over the WebSocket (dedupe by id, since our own POST also arrives here)
    if (!incoming) return;
    const m = { id: incoming.id, userId: incoming.userId, name: incoming.name, text: incoming.text, created_at: incoming.created_at };
    setMessages((prev) => (prev.some((p) => p.id === m.id) ? prev : [...prev, m].slice(-100)));
  }, [incoming]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages]);

  const send = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true); setErr(null);
    try { await api(`/matches/${matchId}/chat`, { method: 'POST', token, body: { text } }); setText(''); }
    catch (ex) {
      setErr(ex.status === 422 ? 'Your message was blocked by moderation. Please keep it friendly.'
        : ex.status === 429 ? 'Slow down a little: max 5 messages every 10 seconds.'
        : ex.status === 503 ? 'Chat moderation is busy. Try again in a moment.' : ex.message);
    } finally { setBusy(false); }
  };

  return (
    <section className="card flex flex-col" aria-labelledby="chat-h">
      <h2 id="chat-h" className="mb-2 font-semibold">Fan chat</h2>
      <ul className="h-72 space-y-2 overflow-y-auto pr-1" aria-live="polite" aria-label="Chat messages">
        {messages.length === 0 && <li className="text-sm text-slate-500">No messages yet. Say hello!</li>}
        {messages.map((m) => (
          <li key={m.id} className="text-sm"><span className="font-semibold text-ai">{m.name}</span>{' '}
            <time className="text-[10px] text-slate-500" dateTime={m.created_at}>{new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
            <p className="break-words text-slate-200">{m.text}</p></li>
        ))}
        <li ref={end} aria-hidden="true" />
      </ul>
      <form onSubmit={send} className="mt-3 flex gap-2">
        <label htmlFor="chat-input" className="sr-only">Chat message</label>
        <input id="chat-input" className="input" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder="Cheer on your team…" autoComplete="off" />
        <button className="btn btn-primary" disabled={busy || !text.trim()}>Send</button>
      </form>
      {err && <p role="alert" className="mt-2 text-sm text-red-400">{err}</p>}
    </section>
  );
}
