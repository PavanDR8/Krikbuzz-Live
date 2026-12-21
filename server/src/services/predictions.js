import { query } from '../config/db.js';
import { HttpError } from '../utils/errors.js';
import { BUCKETS, bucketForRuns, predictionPoints } from '../utils/cricket.js';
import { loadLiveState, upcomingOver } from './liveState.js';

/**
 * Score every unscored prediction for a finished over. Runs INSIDE the ball-insert transaction, and
 * `points IS NULL` + FOR UPDATE make it idempotent: a prediction can never be scored twice.
 * If the innings ended, predictions for overs that will never be bowled are voided (0 points).
 */
export async function scoreOver(client, matchId, innings, over, inningsComplete = false) {
  const { rows: [{ runs }] } = await client.query(
    'SELECT COALESCE(SUM(runs+extras),0)::int AS runs FROM balls WHERE match_id=$1 AND innings=$2 AND "over"=$3', [matchId, innings, over]);
  const actual = bucketForRuns(runs);
  const preds = (await client.query(
    'SELECT id, bucket FROM predictions WHERE match_id=$1 AND innings=$2 AND "over"=$3 AND points IS NULL FOR UPDATE', [matchId, innings, over])).rows;
  const byPoints = new Map();
  for (const p of preds) {
    const pts = predictionPoints(p.bucket, actual);
    byPoints.set(pts, [...(byPoints.get(pts) || []), p.id]);
  }
  for (const [pts, ids] of byPoints) await client.query('UPDATE predictions SET points=$1 WHERE id = ANY($2::int[])', [pts, ids]);
  if (inningsComplete) {
    await client.query('UPDATE predictions SET points=0 WHERE match_id=$1 AND innings=$2 AND "over">$3 AND points IS NULL', [matchId, innings, over]);
  }
  return { type: 'over_scored', matchId, innings, over, runs, bucket: actual, scoredPredictions: preds.length };
}

export async function submitPrediction(userId, matchId, body) {
  const { innings, over, bucket } = body || {};
  if (!Number.isInteger(innings) || !Number.isInteger(over) || over < 0 || innings < 1) throw new HttpError(400, 'innings and over must be integers');
  if (!BUCKETS.includes(bucket)) throw new HttpError(400, `bucket must be one of ${BUCKETS.join(', ')}`);
  const ls = await loadLiveState(matchId);
  if (!ls) throw new HttpError(404, 'Match not found');
  const up = upcomingOver(ls);
  if (up.innings !== innings || up.over !== over) {
    throw new HttpError(409, `Predictions are only open for the upcoming over (innings ${up.innings}, over ${up.over}).`, { upcoming: up });
  }
  try {
    // The NOT EXISTS check is atomic with the insert: if the over's first ball lands first, nothing is inserted (locked).
    const r = await query(
      `INSERT INTO predictions (user_id, match_id, innings, "over", bucket)
       SELECT $1,$2,$3,$4,$5 WHERE NOT EXISTS (SELECT 1 FROM balls WHERE match_id=$2 AND innings=$3 AND "over"=$4)
       RETURNING id, innings, "over", bucket, points, created_at`,
      [userId, matchId, innings, over, bucket]);
    if (!r.rowCount) throw new HttpError(409, 'This over has already started; predictions are locked.');
    return r.rows[0];
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'You already predicted this over.');
    throw err;
  }
}

export async function getMyPredictions(userId, matchId) {
  const ls = await loadLiveState(matchId);
  if (!ls) throw new HttpError(404, 'Match not found');
  const { rows } = await query(
    `SELECT p.innings, p."over", p.bucket, p.points,
            CASE WHEN p.points IS NOT NULL THEN
              (SELECT SUM(b.runs+b.extras)::int FROM balls b WHERE b.match_id=p.match_id AND b.innings=p.innings AND b."over"=p."over") END AS over_runs,
            EXISTS (SELECT 1 FROM balls b WHERE b.match_id=p.match_id AND b.innings=p.innings AND b."over"=p."over") AS locked
     FROM predictions p WHERE p.user_id=$1 AND p.match_id=$2 ORDER BY p.innings DESC, p."over" DESC LIMIT 30`, [userId, matchId]);
  return {
    upcoming: upcomingOver(ls),
    predictions: rows.map((r) => ({ ...r, status: r.points != null ? 'scored' : r.locked ? 'locked' : 'open' })),
  };
}

export async function getLeaderboard(matchId) {
  const { rows } = await query(
    `SELECT u.id AS "userId", u.name, COALESCE(SUM(p.points),0)::int AS points,
            COUNT(*) FILTER (WHERE p.points = 10)::int AS correct, COUNT(*)::int AS predictions
     FROM predictions p JOIN users u ON u.id = p.user_id WHERE p.match_id=$1
     GROUP BY u.id, u.name ORDER BY points DESC, correct DESC, u.name ASC LIMIT 100`, [matchId]);
  return rows.map((r, i) => ({ rank: i + 1, ...r }));
}
