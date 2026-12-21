import { toBallMessage } from './balls.js';

/**
 * Connects internal events to the WebSocket hub.
 * Order matters: the ball is broadcast FIRST; commentary is enqueued afterwards and never awaited,
 * so AI latency or failure can never delay live scoring.
 */
export function wireRealtime({ bus, hub, commentary, matchId = 'demo' }) {
  bus.on('ball', (row) => { hub.broadcast(matchId, toBallMessage(row)); commentary.enqueue(row); });
  bus.on('commentary', (m) => hub.broadcast(matchId, m));
  bus.on('chat', (m) => hub.broadcast(m.matchId, m));
  bus.on('over_scored', (m) => hub.broadcast(m.matchId, m));
}
