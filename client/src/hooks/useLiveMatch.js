import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../services/api.js';
import { WS_URL } from '../services/config.js';

const MAX_BALLS = 300;

/**
 * Live match state. Flow:
 *  1. REST: load the newest balls + the scoreboard.
 *  2. WebSocket: connect with since=<last processed seq>. The server replays anything missed, then goes live.
 *  3. On every new ball, refetch the scoreboard (the server owns scoring logic, the client never computes it).
 *  4. On disconnect: reconnect with exponential backoff, always using the last processed seq.
 */
export function useLiveMatch(matchId, { token, onChat } = {}) {
  const [balls, setBalls] = useState([]);
  const [scoreboard, setScoreboard] = useState(null);
  const [status, setStatus] = useState('connecting'); // connecting | live | reconnecting
  const [error, setError] = useState(null);
  const [overScored, setOverScored] = useState(0);
  const lastSeq = useRef(0);
  const onChatRef = useRef(onChat);
  onChatRef.current = onChat;
  const sbTimer = useRef(null);

  const refreshScoreboard = useCallback(() => {
    clearTimeout(sbTimer.current);
    sbTimer.current = setTimeout(() => {
      api(`/matches/${matchId}/scoreboard`).then(setScoreboard).catch(() => {});
    }, 80); // coalesce bursts (e.g. replay after reconnect) into a single request
  }, [matchId]);

  useEffect(() => {
    let closed = false; let ws; let retry = 0; let retryTimer;

    const handle = (m) => {
      if (m.type === 'ball') {
        if (m.seq <= lastSeq.current) return; // never process a seq twice
        lastSeq.current = m.seq;
        setBalls((prev) => [...prev, m].slice(-MAX_BALLS));
        refreshScoreboard();
      } else if (m.type === 'commentary') {
        setBalls((prev) => prev.map((b) => (b.seq === m.seq ? { ...b, commentary: m.text } : b)));
      } else if (m.type === 'over_scored') setOverScored((n) => n + 1);
      else if (m.type === 'chat') onChatRef.current?.(m);
      else if (m.type === 'live') { setStatus('live'); retry = 0; }
    };

    const connect = () => {
      const q = new URLSearchParams({ matchId, since: String(lastSeq.current) });
      if (token) q.set('token', token);
      ws = new WebSocket(`${WS_URL}/ws?${q}`);
      ws.onmessage = (e) => { try { handle(JSON.parse(e.data)); } catch { /* ignore bad frame */ } };
      ws.onclose = () => {
        if (closed) return;
        setStatus('reconnecting');
        retryTimer = setTimeout(connect, Math.min(1000 * 2 ** retry++, 10000));
      };
      ws.onerror = () => ws.close();
    };

    (async () => {
      try {
        const [{ balls: initial }, sb] = await Promise.all([api(`/matches/${matchId}/balls?last=60`), api(`/matches/${matchId}/scoreboard`)]);
        if (closed) return;
        setBalls(initial.map((b) => ({ type: 'ball', ...b })));
        setScoreboard(sb);
        lastSeq.current = initial.at(-1)?.seq ?? 0;
        connect();
      } catch (e) { if (!closed) setError(e.message); }
    })();

    return () => { closed = true; clearTimeout(retryTimer); clearTimeout(sbTimer.current); ws?.close(); };
  }, [matchId, token, refreshScoreboard]);

  return { balls, scoreboard, status, error, overScored };
}
