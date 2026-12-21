import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { createHub } from '../src/services/hub.js';
import { attachWebSocket } from '../src/services/wsServer.js';

// Fake store lets us control timing to prove replay-to-live has no gaps/duplicates.
function setup({ slowReplayMs = 0 } = {}) {
  const store = [];
  const row = (seq) => ({ seq, innings: 1, over: Math.floor((seq - 1) / 6), ball: ((seq - 1) % 6) + 1, batsman: 'A', bowler: 'B', runs: seq % 5, extras: 0, extra_type: null, wicket: false, wicket_type: null, legal: true, commentary: null });
  const hub = createHub({
    matchExists: async (id) => id === 'demo',
    getBallsSince: async (_id, since, limit) => { const rows = store.filter((r) => r.seq > since).slice(0, limit); if (slowReplayMs) await new Promise((r) => setTimeout(r, slowReplayMs)); return rows; },
  });
  const server = http.createServer();
  attachWebSocket(server, hub, { allowedOrigins: ['http://ok.test'], verifyToken: (t) => (t === 'good' ? { id: 1 } : null) });
  const emit = (seq) => { const r = row(seq); store.push(r); return hub.broadcast('demo', { type: 'ball', ...r }); };
  return new Promise((res) => server.listen(0, () => res({ hub, emit, store, port: server.address().port, close: () => server.close() })));
}
function client(port, qs, opts) {
  const ws = new WebSocket(`ws://localhost:${port}/ws?${qs}`, opts);
  const seqs = []; const all = [];
  ws.on('message', (d) => { const m = JSON.parse(d); all.push(m); if (m.type === 'ball') seqs.push(m.seq); });
  const opened = new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
  const live = () => new Promise((r) => { const iv = setInterval(() => { if (all.some((m) => m.type === 'live')) { clearInterval(iv); r(); } }, 5); });
  return { ws, seqs, all, opened, live };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('multiple clients receive every live ball in order', async () => {
  const s = await setup();
  const cs = [client(s.port, 'matchId=demo&since=0'), client(s.port, 'matchId=demo&since=0'), client(s.port, 'matchId=demo&since=0')];
  await Promise.all(cs.map((c) => c.live()));
  for (let i = 1; i <= 5; i++) s.emit(i);
  await wait(100);
  for (const c of cs) assert.deepEqual(c.seqs, [1, 2, 3, 4, 5]);
  cs.forEach((c) => c.ws.close()); s.close();
});

test('reconnect since=10 replays 11-14 in order, then continues live with no duplicates', async () => {
  const s = await setup();
  for (let i = 1; i <= 14; i++) s.emit(i);
  const c = client(s.port, 'matchId=demo&since=10');
  await c.live();
  s.emit(15); s.emit(16);
  await wait(100);
  assert.deepEqual(c.seqs, [11, 12, 13, 14, 15, 16]);
  c.ws.close(); s.close();
});

test('balls generated DURING replay are buffered, de-duplicated and delivered in order', async () => {
  const s = await setup({ slowReplayMs: 150 });
  for (let i = 1; i <= 5; i++) s.emit(i);
  const c = client(s.port, 'matchId=demo&since=2');
  await c.opened;
  await wait(30);
  s.emit(6); s.emit(7);
  await c.live();
  s.emit(8);
  await wait(100);
  assert.deepEqual(c.seqs, [3, 4, 5, 6, 7, 8]);
  c.ws.close(); s.close();
});

test('unknown match closes with 4404; malformed message gets an error, connection survives', async () => {
  const s = await setup();
  const bad = client(s.port, 'matchId=nope&since=0');
  const code = await new Promise((r) => bad.ws.on('close', r));
  assert.equal(code, 4404);
  const c = client(s.port, 'matchId=demo');
  await c.live();
  c.ws.send('{{not json');
  await wait(60);
  assert.ok(c.all.some((m) => m.type === 'error'));
  c.ws.send(JSON.stringify({ type: 'ping' }));
  await wait(60);
  assert.ok(c.all.some((m) => m.type === 'pong'));
  c.ws.close(); s.close();
});

test('disconnects cleaned up; bad token and bad origin rejected', async () => {
  const s = await setup();
  const c = client(s.port, 'matchId=demo'); await c.live();
  assert.equal(s.hub.connectionCount('demo'), 1);
  c.ws.close(); await wait(80);
  assert.equal(s.hub.connectionCount('demo'), 0);
  const badTok = new WebSocket(`ws://localhost:${s.port}/ws?matchId=demo&token=evil`);
  await new Promise((r) => badTok.on('error', r));
  const badOrigin = new WebSocket(`ws://localhost:${s.port}/ws?matchId=demo`, { origin: 'http://evil.test' });
  await new Promise((r) => badOrigin.on('error', r));
  const goodTok = client(s.port, 'matchId=demo&token=good', { origin: 'http://ok.test' });
  await goodTok.live();
  goodTok.ws.close(); s.close();
});

test('50-client load: all clients get all balls in order within 1s', async () => {
  const s = await setup();
  const cs = Array.from({ length: 50 }, () => client(s.port, 'matchId=demo&since=0'));
  await Promise.all(cs.map((c) => c.live()));
  const t0 = Date.now();
  for (let i = 1; i <= 20; i++) s.emit(i);
  while (cs.some((c) => c.seqs.length < 20) && Date.now() - t0 < 1000) await wait(10);
  for (const c of cs) assert.deepEqual(c.seqs, Array.from({ length: 20 }, (_, i) => i + 1));
  cs.forEach((c) => c.ws.close()); s.close();
});
