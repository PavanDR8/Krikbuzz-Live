import { Router } from 'express';
import { query } from '../config/db.js';
import { asyncHandler, HttpError } from '../utils/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import * as auth from '../services/auth.js';
import { getBallsSince, getLastBalls } from '../services/balls.js';
import { getScoreboard } from '../services/scoreboard.js';
import { getLeaderboard, getMyPredictions, submitPrediction } from '../services/predictions.js';
import { postChat, recentChat } from '../services/chat.js';
import { askTheMatch } from '../services/ai/ask.js';
import { getSimulator } from '../services/simulator.js';

const r = Router();

r.get('/health', (_req, res) => res.json({ status: 'ok' }));

// ---- auth
r.post('/auth/signup', asyncHandler(async (req, res) => res.status(201).json(await auth.signup(req.body))));
r.post('/auth/login', asyncHandler(async (req, res) => res.json(await auth.login(req.body))));

// ---- matches
r.get('/matches', asyncHandler(async (_req, res) => {
  const { rows } = await query('SELECT id, title, team_a, team_b, status, current_innings, created_at FROM matches ORDER BY created_at');
  res.json({ matches: rows });
}));

/** Validates :id for every /matches/:id/* route. */
r.param('id', (req, _res, next, id) => {
  query('SELECT 1 FROM matches WHERE id=$1', [id])
    .then(({ rowCount }) => next(rowCount ? undefined : new HttpError(404, 'Match not found')))
    .catch(next);
});

r.get('/matches/:id/balls', asyncHandler(async (req, res) => {
  if (req.query.last !== undefined) { // convenience for first page load: newest N balls, ascending
    const n = Math.min(Math.max(parseInt(req.query.last, 10) || 60, 1), 300);
    return res.json({ balls: await getLastBalls(req.params.id, n) });
  }
  const since = req.query.since === undefined ? 0 : Number(req.query.since);
  if (!Number.isInteger(since) || since < 0) throw new HttpError(400, 'since must be a non-negative integer');
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 1000, 1), 5000);
  res.json({ balls: await getBallsSince(req.params.id, since, limit) });
}));

r.get('/matches/:id/scoreboard', asyncHandler(async (req, res) => res.json(await getScoreboard(req.params.id))));

// ---- predictions & leaderboard
r.post('/matches/:id/predictions', requireAuth, asyncHandler(async (req, res) =>
  res.status(201).json({ prediction: await submitPrediction(req.user.id, req.params.id, req.body) })));
r.get('/matches/:id/predictions/me', requireAuth, asyncHandler(async (req, res) => res.json(await getMyPredictions(req.user.id, req.params.id))));
r.get('/matches/:id/leaderboard', asyncHandler(async (req, res) => res.json({ leaderboard: await getLeaderboard(req.params.id) })));

// ---- chat
r.get('/matches/:id/chat', asyncHandler(async (req, res) => res.json({ messages: await recentChat(req.params.id, parseInt(req.query.limit, 10) || 50) })));
r.post('/matches/:id/chat', requireAuth, asyncHandler(async (req, res) => {
  const msg = await postChat(req.user, req.params.id, req.body?.text);
  res.status(201).json({ message: msg });
}));

// ---- Ask the Match
r.post('/matches/:id/ask', requireAuth, asyncHandler(async (req, res) => {
  const q = req.body?.question;
  if (typeof q !== 'string' || !q.trim() || q.length > 300) throw new HttpError(400, 'question is required (max 300 characters)');
  const out = await askTheMatch(req.params.id, q.trim());
  res.json({ answer: out.answer, source: out.source });
}));

// ---- admin simulation: bowl N extra deliveries on demand
r.post('/matches/:id/simulate', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
  if (req.params.id !== 'demo') throw new HttpError(404, 'Only the demo match can be simulated');
  const balls = Math.min(Math.max(parseInt(req.body?.balls, 10) || 1, 1), 30);
  const rows = await getSimulator().bowl(balls);
  res.json({ generated: rows.map((b) => b.seq) });
}));

export default r;
