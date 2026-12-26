
import { query } from '../config/db.js';
import { env } from '../config/env.js';
import { getInningsBalls } from './balls.js';
import { replayInnings } from '../utils/cricket.js';

/** Rebuild the current innings state from stored deliveries. */
export async function loadLiveState(matchId, db = { query }) {
  const match = (await db.query(
    'SELECT * FROM matches WHERE id=$1',
    [matchId],
  )).rows[0];

  if (!match) return null;

  const latest = (await db.query(
    'SELECT innings FROM balls WHERE match_id=$1 ORDER BY seq DESC LIMIT 1',
    [matchId],
  )).rows[0];

  const innings = latest ? latest.innings : 1;
  const balls = latest ? await getInningsBalls(matchId, innings, db) : [];

  let target = null;

  if (innings % 2 === 0) {
    const r = await db.query(
      'SELECT COALESCE(SUM(runs+extras),0)::int AS runs FROM balls WHERE match_id=$1 AND innings=$2',
      [matchId, innings - 1],
    );
    target = r.rows[0].runs + 1;
  }

  const rules = {
    maxOvers: env.matchOvers,
    maxWickets: 10,
    target,
  };

  const state = replayInnings(balls, rules);

  const lastSeq = (await db.query(
    'SELECT COALESCE(MAX(seq),0)::int AS s FROM balls WHERE match_id=$1',
    [matchId],
  )).rows[0].s;

  return {
    match,
    innings,
    balls,
    state,
    rules,
    target,
    lastBall: balls.at(-1) || null,
    lastSeq,
  };
}

/** The only over predictions may target: the first over not yet started. */
export function upcomingOver(ls) {
  if (!ls.lastBall) return { innings: 1, over: 0 };

  if (ls.state.complete || ls.lastBall.over + 1 >= ls.rules.maxOvers) {
    return { innings: ls.innings + 1, over: 0 };
  }

  return { innings: ls.innings, over: ls.lastBall.over + 1 };
}
