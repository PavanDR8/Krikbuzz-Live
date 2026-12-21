import http from 'node:http';
import { assertEnv, env } from './config/env.js';
import { pool } from './config/db.js';
import { runMigrations } from './config/migrate.js';
import { createApp } from './app.js';
import { createHub } from './services/hub.js';
import { attachWebSocket } from './services/wsServer.js';
import { verifyToken } from './middleware/auth.js';
import { getBallsSince } from './services/balls.js';
import { wireRealtime } from './services/wiring.js';
import { bus } from './services/bus.js';
import { createCommentaryQueue } from './services/ai/commentary.js';
import { ensureAdmin } from './services/auth.js';
import { ensureDemoMatch, getSimulator } from './services/simulator.js';
import { query } from './config/db.js';

assertEnv();
await runMigrations();
await ensureDemoMatch();
await ensureAdmin();

const hub = createHub({
  getBallsSince,
  matchExists: async (id) => (await query('SELECT 1 FROM matches WHERE id=$1', [id])).rowCount > 0,
});
const commentary = createCommentaryQueue();

wireRealtime({ bus, hub, commentary }); // simulator -> bus -> WebSocket broadcast + async commentary

const server = http.createServer(createApp());
attachWebSocket(server, hub, { allowedOrigins: env.corsOrigins, verifyToken });
const heartbeat = setInterval(() => hub.sweep(), 30_000);

server.listen(env.port, () => {
  console.log(`[server] listening on :${env.port}`);
  if (env.simulatorEnabled) {
    const started = getSimulator().start(); // guarded: starts exactly one loop per process
    console.log(`[sim] demo match loop ${started ? 'started' : 'already running'} (every ${env.ballIntervalMs}ms)`);
  }
});

const shutdown = async () => {
  console.log('[server] shutting down');
  clearInterval(heartbeat);
  getSimulator().stop();
  server.close();
  await pool.end().catch(() => {});
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
