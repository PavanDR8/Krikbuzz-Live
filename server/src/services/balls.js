import { query } from '../config/db.js';

const COLS = `b.seq, b.innings, b."over", b.ball, b.batsman, b.bowler, b.runs, b.extras, b.extra_type,
  b.wicket, b.wicket_type, b.legal, b.created_at, c.text AS commentary`;
const FROM = 'FROM balls b LEFT JOIN commentary c ON c.ball_id = b.id';

/** Deliveries with seq > since, ascending. */
export async function getBallsSince(matchId, since = 0, limit = 1000) {
  const { rows } = await query(`SELECT ${COLS} ${FROM} WHERE b.match_id=$1 AND b.seq > $2 ORDER BY b.seq ASC LIMIT $3`, [matchId, since, limit]);
  return rows;
}

/** The newest n deliveries, returned ascending (used for the first page load). */
export async function getLastBalls(matchId, n = 60) {
  const { rows } = await query(`SELECT * FROM (SELECT ${COLS} ${FROM} WHERE b.match_id=$1 ORDER BY b.seq DESC LIMIT $2) t ORDER BY seq ASC`, [matchId, n]);
  return rows;
}

export async function getInningsBalls(matchId, innings, db = { query }) {
  const { rows } = await db.query(
    'SELECT seq, innings, "over", ball, batsman, bowler, runs, extras, extra_type, wicket, wicket_type, legal FROM balls WHERE match_id=$1 AND innings=$2 ORDER BY seq ASC',
    [matchId, innings],
  );
  return rows;
}

export const toBallMessage = (row) => ({
  type: 'ball', seq: row.seq, innings: row.innings, over: row.over, ball: row.ball,
  batsman: row.batsman, bowler: row.bowler, runs: row.runs, extras: row.extras, extra_type: row.extra_type,
  wicket: row.wicket, wicket_type: row.wicket_type, legal: row.legal, commentary: row.commentary ?? null, created_at: row.created_at,
});
