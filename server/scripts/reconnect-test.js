// Usage: node scripts/reconnect-test.js [wsBaseUrl=ws://localhost:4000] [offlineSeconds=15]
// Connect, receive a few live balls, disconnect, wait while the simulator keeps bowling,
// reconnect with since=<last seq received>, and verify every missed ball arrives once, in order.
import WebSocket from 'ws';

const base = process.argv[2] || 'ws://localhost:4000';
const offlineSeconds = Number(process.argv[3] || 15);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const httpBase = base.replace(/^ws/, 'http');

function listen(since, ms) {
  return new Promise((resolve, reject) => {
    const seqs = [];
    const ws = new WebSocket(`${base}/ws?matchId=demo&since=${since}`);
    ws.on('error', reject);
    ws.on('message', (d) => { const m = JSON.parse(d); if (m.type === 'ball') seqs.push(m.seq); });
    setTimeout(() => { ws.close(); resolve(seqs); }, ms);
  });
}

const start = (await (await fetch(`${httpBase}/api/matches/demo/scoreboard`)).json()).lastSeq;
console.log(`1) Connecting at the live edge (since=${start}), listening 8s...`);
const first = await listen(start, 8000);
if (first.length === 0) console.log('   WARNING: no live balls in step 1 - live delivery NOT demonstrated');
const lastSeen = first.at(-1) ?? start;
console.log(`   received seq: [${first.join(', ')}]  -> last seen = ${lastSeen}`);

console.log(`2) OFFLINE for ${offlineSeconds}s (simulator keeps bowling)...`);
await wait(offlineSeconds * 1000);

console.log(`3) Reconnecting with since=${lastSeen}, listening 5s...`);
const replay = await listen(lastSeen, 5000);
console.log(`   received seq: [${replay.join(', ')}]`);

const latest = (await (await fetch(`${httpBase}/api/matches/demo/scoreboard`)).json()).lastSeq;
const expectedFirst = lastSeen + 1;
const contiguous = replay.every((v, i) => i === 0 || v === replay[i - 1] + 1);
const noDup = new Set(replay).size === replay.length;
const startsRight = replay[0] === expectedFirst;
const reachesLatest = replay.at(-1) >= latest - 2;
console.log(`\nStarts at ${expectedFirst}: ${startsRight} | contiguous: ${contiguous} | no duplicates: ${noDup} | reaches latest: ${reachesLatest}`);
console.log(startsRight && contiguous && noDup && reachesLatest ? 'RESULT: PASS - no missed balls, no duplicates' : 'RESULT: FAIL');
process.exit(startsRight && contiguous && noDup && reachesLatest ? 0 : 1);