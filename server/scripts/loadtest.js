// Usage: node scripts/loadtest.js [wsBaseUrl=ws://localhost:4000] [clients=50] [seconds=20]
// Opens N WebSocket clients, then checks every client received a gap-free, strictly increasing ball stream
// and reports delivery latency (server created_at -> client receipt; meaningful when run on the same host or synced clocks).
import WebSocket from 'ws';

const base = process.argv[2] || 'ws://localhost:4000';
const N = Number(process.argv[3] || 50);
const seconds = Number(process.argv[4] || 20);
const stats = [];
const LIVE_ONLY = process.env.SINCE ?? (await (await fetch(base.replace('ws', 'http') + '/api/matches/demo/scoreboard')).json()).lastSeq; // start at the live edge
let connected = 0;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < N; i++) {
  const st = { seqs: [], lat: [], errors: 0 };
  stats.push(st);
  const ws = new WebSocket(`${base}/ws?matchId=demo&since=${LIVE_ONLY}`);
  ws.on('open', () => connected++);
  ws.on('error', () => st.errors++);
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.type !== 'ball') return;
    st.seqs.push(m.seq);
    if (m.created_at) st.lat.push(Date.now() - new Date(m.created_at).getTime());
  });
  st.ws = ws;
}
await wait(2000);
console.log(`connected ${connected}/${N}; collecting for ${seconds}s ...`);
await wait(seconds * 1000);
let ok = 0;
const lats = [];
for (const s of stats) {
  const inOrder = s.seqs.every((v, i) => i === 0 || v === s.seqs[i - 1] + 1);
  if (inOrder && s.seqs.length > 0 && !s.errors) ok++;
  lats.push(...s.lat);
  s.ws.close();
}
lats.sort((a, b) => a - b);
const p = (q) => lats[Math.floor(lats.length * q)] ?? 'n/a';
console.log(`clients with gap-free ordered streams: ${ok}/${N}`);
console.log(`balls per client: ${stats[0].seqs.length}; latency ms p50=${p(0.5)} p95=${p(0.95)} max=${lats.at(-1) ?? 'n/a'}`);
process.exit(ok === N ? 0 : 1);
