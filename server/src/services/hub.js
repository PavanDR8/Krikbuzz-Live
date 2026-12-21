import { toBallMessage } from './balls.js';

const OPEN = 1;
const PAGE = 500;

/**
 * WebSocket hub: per-match rooms + the reconnect algorithm.
 *   1. register the connection in BUFFERING mode (live balls are queued, not sent)
 *   2. replay stored balls with seq > since, in order (paged)
 *   3. drain the buffer in order, skipping any seq <= lastSeq (dedupe)
 *   4. switch to LIVE mode (steps 3-4 are synchronous, so nothing can slip in between)
 * Dependencies are injected so the hub is testable without a database.
 */
export function createHub({ getBallsSince, matchExists, maxBufferedBytes = 1_000_000 }) {
  const rooms = new Map(); // matchId -> Set<conn>

  const send = (conn, obj) => {
    const { ws } = conn;
    if (ws.readyState !== OPEN) return;
    if (ws.bufferedAmount > maxBufferedBytes) { ws.terminate(); return; } // backpressure: drop slow consumers
    ws.send(JSON.stringify(obj));
  };

  function sendBall(conn, msg) {
    if (msg.seq <= conn.lastSeq) return; // duplicate or stale
    conn.lastSeq = msg.seq;
    send(conn, msg);
  }

  async function handleConnection(ws, { matchId, since = 0, user = null }) {
    if (!matchId || !(await matchExists(matchId))) { ws.close(4404, 'Unknown match'); return null; }
    if (!Number.isInteger(since) || since < 0) { ws.close(4400, 'Invalid since'); return null; }
    const conn = { ws, matchId, mode: 'buffering', buffer: [], lastSeq: since, user, alive: true };
    if (!rooms.has(matchId)) rooms.set(matchId, new Set());
    rooms.get(matchId).add(conn);

    const cleanup = () => { const room = rooms.get(matchId); room?.delete(conn); if (room && !room.size) rooms.delete(matchId); };
    ws.on('close', cleanup);
    ws.on('error', cleanup);
    ws.on('pong', () => { conn.alive = true; });
    ws.on('message', (data) => {
      let msg;
      try { msg = JSON.parse(data.toString()); } catch { return send(conn, { type: 'error', message: 'Malformed message: expected JSON' }); }
      if (msg?.type === 'ping') return send(conn, { type: 'pong' });
      return send(conn, { type: 'error', message: 'Unsupported message type' });
    });

    try {
      send(conn, { type: 'connected', matchId, since });
      let cursor = since;
      for (;;) {
        const rows = await getBallsSince(matchId, cursor, PAGE);
        for (const r of rows) { sendBall(conn, toBallMessage(r)); cursor = r.seq; }
        if (rows.length < PAGE) break;
      }
      conn.buffer.sort((a, b) => a.seq - b.seq);
      for (const m of conn.buffer) sendBall(conn, m);
      conn.buffer = [];
      conn.mode = 'live';
      send(conn, { type: 'live', lastSeq: conn.lastSeq });
    } catch (err) {
      console.error('[hub] replay failed', err.message);
      ws.close(1011, 'Replay failed');
    }
    return conn;
  }

  /** Deliver a message to every connection watching the match. Returns the number of recipients. */
  function broadcast(matchId, msg) {
    const room = rooms.get(matchId);
    if (!room) return 0;
    for (const conn of room) {
      if (msg.type === 'ball' && conn.mode === 'buffering') conn.buffer.push(msg);
      else if (msg.type === 'ball') sendBall(conn, msg);
      else send(conn, msg);
    }
    return room.size;
  }

  /** Ping every connection; terminate those that did not answer the previous ping. */
  function sweep() {
    for (const room of rooms.values()) {
      for (const conn of room) {
        if (!conn.alive) { conn.ws.terminate(); continue; }
        conn.alive = false;
        try { conn.ws.ping(); } catch { /* ignore */ }
      }
    }
  }

  const connectionCount = (matchId) => rooms.get(matchId)?.size ?? 0;
  return { handleConnection, broadcast, sweep, connectionCount };
}
