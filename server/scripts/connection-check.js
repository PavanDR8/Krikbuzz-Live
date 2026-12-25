
import 'dotenv/config';
import pg from 'pg';
import WebSocket from 'ws';
import { spawnSync } from 'node:child_process';

const PORT = Number(process.env.PORT || 4000);
const API = `http://localhost:${PORT}`;
const FRONTEND = 'http://localhost:5173';
const MATCH_ID = 'demo';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
});

let passed = 0;
let failed = 0;
let lastSeq = 0;

function report(name, ok, detail = '') {
  if (ok) passed++;
  else failed++;

  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`);
}

async function check(name, fn) {
  try {
    const detail = await fn();
    report(name, true, detail || '');
  } catch (error) {
    report(name, false, error.message);
  }
}

async function getJson(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(5000),
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  return response.json();
}

async function main() {
  console.log('\n===== KRIKBUZZ CONNECTION CHECK =====\n');

  await check('Backend health', async () => {
    const data = await getJson(`${API}/api/health`);
    if (data.status !== 'ok') throw new Error('Unexpected health response');
    return 'API is healthy';
  });

  await check('PostgreSQL database', async () => {
    const result = await pool.query('SELECT current_database() AS db');
    return `Connected to ${result.rows[0].db}`;
  });

  await check('Matches API', async () => {
    const data = await getJson(`${API}/api/matches`);
    if (!data.matches?.some((m) => m.id === MATCH_ID)) {
      throw new Error('Demo match not found');
    }
    return 'Demo match found';
  });

  await check('Scoreboard API', async () => {
    const data = await getJson(`${API}/api/matches/${MATCH_ID}/scoreboard`);
    if (!data.matchId || data.matchId !== MATCH_ID) {
      throw new Error('Invalid scoreboard response');
    }
    lastSeq = Number(data.lastSeq || 0);
    return `Scoreboard OK; lastSeq=${lastSeq}`;
  });

  await check('Frontend availability', async () => {
    const response = await fetch(FRONTEND, {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return 'Frontend responds';
  });

  await check('WebSocket live ball', async () => {
    const url = `ws://localhost:${PORT}/ws?matchId=${MATCH_ID}&since=${lastSeq}`;

    await new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      let live = false;
      let connected = false;
      let finished = false;

      const timer = setTimeout(() => {
        finish(new Error('Timed out waiting for live ball'));
      }, 10000);

      function finish(error) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        ws.close();
        if (error) reject(error);
        else resolve();
      }

      ws.on('message', (raw) => {
        let message;
        try {
          message = JSON.parse(raw.toString());
        } catch {
          return finish(new Error('Invalid WebSocket JSON'));
        }

        if (message.type === 'connected') connected = true;
        if (message.type === 'live') live = true;

        if (message.type === 'ball' && connected && live) {
          finish();
        }
      });

      ws.on('error', (error) => finish(error));
      ws.on('close', (code) => {
        if (!finished) finish(new Error(`Socket closed: ${code}`));
      });
    });

    return 'Connected and received a live ball';
  });

  await check('GitHub branch sync', async () => {
    const root = process.cwd().replace(/[\\/]+server$/, '');

    const result = spawnSync(
      'git',
      ['rev-list', '--left-right', '--count', 'HEAD...@{upstream}'],
      { cwd: root, encoding: 'utf8', shell: true },
    );

    if (result.status !== 0) {
      throw new Error('Could not read Git upstream status');
    }

    const [ahead, behind] = result.stdout.trim().split(/\s+/).map(Number);

    if (ahead !== 0 || behind !== 0) {
      throw new Error(`Local ahead=${ahead}, behind=${behind}`);
    }

    return 'Local branch matches GitHub';
  });

  console.log('\n===== SUMMARY =====');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`Total:  ${passed + failed}`);
  console.log('===================\n');

  await pool.end();
  if (failed > 0) process.exitCode = 1;
}

main().catch(async (error) => {
  console.error('Checker error:', error.message);
  await pool.end();
  process.exitCode = 1;
});
