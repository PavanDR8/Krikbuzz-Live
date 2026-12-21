import { pool } from './setup.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { createHub } from '../src/services/hub.js';
import { attachWebSocket } from '../src/services/wsServer.js';
import { wireRealtime } from '../src/services/wiring.js';
import { bus } from '../src/services/bus.js';
import { getBallsSince } from '../src/services/balls.js';
import { verifyToken } from '../src/middleware/auth.js';
import { createCommentaryQueue } from '../src/services/ai/commentary.js';
import { getSimulator } from '../src/services/simulator.js';

let server; let base; let port;
const sim = getSimulator();
sim.rng = () => 0.5; // deterministic: every delivery is a legal single (1 run)
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  const hub = createHub({ getBallsSince, matchExists: async (id) => (await pool.query('SELECT 1 FROM matches WHERE id=$1', [id])).rowCount > 0 });
  wireRealtime({ bus, hub, commentary: createCommentaryQueue({ llm: { chat: async () => { throw new Error('no ai'); } } }) });
  server = http.createServer(createApp());
  attachWebSocket(server, hub, { allowedOrigins: [], verifyToken });
  await new Promise((r) => server.listen(0, r));
  port = server.address().port; base = `http://localhost:${port}`;
});
after(async () => { server.close(); await pool.end(); });

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
const signup = async (n) => (await api('/api/auth/signup', { method: 'POST', body: { email: `${n}@x.com`, password: 'password123', name: n } })).body;

test('health endpoint matches the contract', async () => {
  assert.deepEqual((await api('/api/health')).body, { status: 'ok' });
});

test('auth: signup/login succeed; role is always fan; bad credentials rejected; duplicates 409', async () => {
  const r = await api('/api/auth/signup', { method: 'POST', body: { email: 'Fan@Example.com', password: 'securepassword', name: 'Fan User', role: 'admin' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.role, 'fan'); // self-assigned admin ignored
  assert.ok(r.body.token && r.body.user.id && r.body.user.name === 'Fan User');
  const l = await api('/api/auth/login', { method: 'POST', body: { email: 'fan@example.com', password: 'securepassword' } });
  assert.equal(l.status, 200); assert.equal(l.body.user.role, 'fan');
  assert.equal((await api('/api/auth/login', { method: 'POST', body: { email: 'fan@example.com', password: 'wrong-password' } })).status, 401);
  assert.equal((await api('/api/auth/login', { method: 'POST', body: { email: 'nobody@example.com', password: 'whatever123' } })).status, 401);
  assert.equal((await api('/api/auth/signup', { method: 'POST', body: { email: 'fan@example.com', password: 'securepassword', name: 'Dup' } })).status, 409);
  assert.equal((await api('/api/auth/signup', { method: 'POST', body: { email: 'bad', password: 'short', name: '' } })).status, 400);
  const hash = (await pool.query("SELECT password_hash FROM users WHERE email='fan@example.com'")).rows[0].password_hash;
  assert.match(hash, /^\$2[aby]\$/); // bcrypt
});

test('protected routes need a token; admin routes return 403 for fans', async () => {
  assert.equal((await api('/api/matches/demo/predictions', { method: 'POST', body: {} })).status, 401);
  assert.equal((await api('/api/matches/demo/chat', { method: 'POST', body: { text: 'hi' } })).status, 401);
  assert.equal((await api('/api/matches/demo/simulate', { method: 'POST' })).status, 401);
  const fan = await signup('fan_a');
  assert.equal((await api('/api/matches/demo/simulate', { method: 'POST', token: fan.token })).status, 403);
  assert.equal((await api('/api/matches/nope/balls')).status, 404);
});

test('predictions + simulator: sequence, locking, duplicates, exact/adjacent scoring, leaderboard', async () => {
  const f1 = await signup('p_one'); const f2 = await signup('p_two');
  const pred = (u, o, b) => api('/api/matches/demo/predictions', { method: 'POST', token: u.token, body: { innings: 1, over: o, bucket: b } });
  assert.equal((await pred(f1, 0, '6-10')).status, 201);
  assert.equal((await pred(f2, 0, '0-5')).status, 201);
  assert.equal((await pred(f1, 0, '0-5')).status, 409);          // duplicate
  assert.equal((await pred(f1, 5, '0-5')).status, 409);          // not the upcoming over
  assert.equal((await pred(f1, 1, 'lots')).status, 400);         // bad bucket

  await sim.bowl(1);                                             // over 0 starts -> locked
  const locked = await pred(await signup('late'), 0, '0-5');
  assert.equal(locked.status, 409);
  assert.equal((await pred(f1, 1, '11+')).status, 201);          // next over is open

  await sim.bowl(5);                                             // over 0 done: 6 singles = 6 runs -> bucket 6-10
  let lb = (await api('/api/matches/demo/leaderboard')).body.leaderboard;
  assert.deepEqual(lb.map((r) => [r.name, r.points, r.correct]), [['p_one', 10, 1], ['p_two', 3, 0]]);
  const mine = (await api('/api/matches/demo/predictions/me', { token: f1.token })).body;
  assert.equal(mine.predictions.find((p) => p.over === 0).over_runs, 6);

  await sim.bowl(6);                                             // over 1 done: 6 runs; f1 predicted 11+ -> adjacent 3
  lb = (await api('/api/matches/demo/leaderboard')).body.leaderboard;
  assert.equal(lb[0].points, 13);
  const dbl = await pool.query("SELECT count(*)::int c FROM predictions WHERE points IS NULL AND over<=1");
  assert.equal(dbl.rows[0].c, 0);

  const { balls } = (await api('/api/matches/demo/balls?since=5')).body;   // 12 balls bowled so far
  assert.deepEqual(balls.map((b) => b.seq), [6, 7, 8, 9, 10, 11, 12]);
  assert.equal((await api('/api/matches/demo/balls?since=-1')).status, 400);
});

test('scoreboard and innings transition (3-over innings = 18 legal balls)', async () => {
  await sim.bowl(6);                                             // finish innings 1 (18 balls)
  let sb = (await api('/api/matches/demo/scoreboard')).body;
  assert.deepEqual([sb.runs, sb.wickets, sb.overs, sb.runRate, sb.inningsComplete], [18, 0, '3.0', 6, true]);
  await sim.bowl(1);
  sb = (await api('/api/matches/demo/scoreboard')).body;
  assert.equal(sb.innings, 2); assert.equal(sb.target, 19); assert.equal(sb.legalBalls, 1);
  const all = (await api('/api/matches/demo/balls?since=0')).body.balls;
  assert.deepEqual(all.map((b) => b.seq), all.map((_, i) => i + 1)); // contiguous, increasing
});

test('commentary is generated asynchronously and persisted (fallback when AI is down)', async () => {
  await wait(300);
  const { balls } = (await api('/api/matches/demo/balls?since=0&limit=3')).body;
  assert.ok(balls.every((b) => typeof b.commentary === 'string' && b.commentary.length > 0));
});

test('chat: valid message persisted and listed; abusive -> 422; rate limit -> 429', async () => {
  const u = await signup('chatter');
  const ok = await api('/api/matches/demo/chat', { method: 'POST', token: u.token, body: { text: 'Great shot!' } });
  assert.equal(ok.status, 201);
  assert.equal((await api('/api/matches/demo/chat', { method: 'POST', token: u.token, body: { text: 'you stupid idiot' } })).status, 422);
  assert.equal((await api('/api/matches/demo/chat', { method: 'POST', token: u.token, body: { text: '   ' } })).status, 400);
  assert.equal((await api('/api/matches/demo/chat', { method: 'POST', token: u.token, body: { text: 'x'.repeat(301) } })).status, 400);
  const list = (await api('/api/matches/demo/chat')).body.messages;
  assert.ok(list.some((m) => m.text === 'Great shot!' && m.name === 'chatter'));
  const rejectedStored = await pool.query("SELECT count(*)::int c FROM chat_messages WHERE text LIKE '%idiot%'");
  assert.equal(rejectedStored.rows[0].c, 0);
  const u2 = await signup('spammer'); const codes = [];
  for (let i = 0; i < 7; i++) codes.push((await api('/api/matches/demo/chat', { method: 'POST', token: u2.token, body: { text: `msg ${i}` } })).status);
  assert.deepEqual(codes, [201, 201, 201, 201, 201, 429, 429]);
});

test('ask the match: answers come from stored data; unknown questions refused', async () => {
  const u = await signup('asker');
  assert.equal((await api('/api/matches/demo/ask', { method: 'POST', body: { question: 'score?' } })).status, 401);
  const sb = (await api('/api/matches/demo/scoreboard')).body;
  const a = await api('/api/matches/demo/ask', { method: 'POST', token: u.token, body: { question: 'How many runs has the batting team scored?' } });
  assert.equal(a.status, 200);
  assert.ok(a.body.answer.includes(`${sb.runs}/${sb.wickets}`), a.body.answer);
  const wk = await api('/api/matches/demo/ask', { method: 'POST', token: u.token, body: { question: 'How many wickets have fallen?' } });
  assert.match(wk.body.answer, /^0 wickets/);
  const unk = await api('/api/matches/demo/ask', { method: 'POST', token: u.token, body: { question: 'Who will win the World Cup?' } });
  assert.match(unk.body.answer, /enough match data/);
});

test('websocket end-to-end: live balls, chat broadcast, disconnect + reconnect replays missed balls in order', async () => {
  const last = (await pool.query('SELECT max(seq)::int s FROM balls')).rows[0].s;
  const open = (since) => { const ws = new WebSocket(`ws://localhost:${port}/ws?matchId=demo&since=${since}`); const msgs = []; ws.on('message', (d) => msgs.push(JSON.parse(d))); return { ws, msgs, ready: new Promise((r) => ws.on('open', r)) }; };
  const c1 = open(last); await c1.ready; await wait(100);
  await sim.bowl(2);
  const u = await signup('wsfan');
  await api('/api/matches/demo/chat', { method: 'POST', token: u.token, body: { text: 'live!' } });
  await wait(200);
  assert.deepEqual(c1.msgs.filter((m) => m.type === 'ball').map((m) => m.seq), [last + 1, last + 2]);
  assert.ok(c1.msgs.some((m) => m.type === 'chat' && m.text === 'live!'));
  c1.ws.close(); await wait(50);
  await sim.bowl(4);                                              // missed while disconnected
  const c2 = open(last + 2); await c2.ready; await wait(100);
  await sim.bowl(1);
  await wait(200);
  assert.deepEqual(c2.msgs.filter((m) => m.type === 'ball').map((m) => m.seq), [last + 3, last + 4, last + 5, last + 6, last + 7]);
  c2.ws.close();
});

test('admin simulate endpoint works for admins only', async () => {
  const admin = (await api('/api/auth/login', { method: 'POST', body: { email: 'admin@test.dev', password: 'adminpass123' } })).body;
  assert.equal(admin.user.role, 'admin');
  const r = await api('/api/matches/demo/simulate', { method: 'POST', token: admin.token, body: { balls: 3 } });
  assert.equal(r.status, 200); assert.equal(r.body.generated.length, 3);
});

test('simulator start() is idempotent: no duplicate loops', () => {
  assert.equal(sim.start(), true);
  assert.equal(sim.start(), false);
  sim.stop();
});
