
import { withTransaction, query } from '../config/db.js';
import { env } from '../config/env.js';
import { bus } from './bus.js';
import { loadLiveState } from './liveState.js';
import { scoreOver } from './predictions.js';
import {
  TEAM_PLAYERS,
  applyBall,
  battingSide,
  bowlingSide,
  newInningsState,
  randomOutcome,
} from '../utils/cricket.js';

const BALL_COLS = 'id, seq, innings, "over", ball, batsman, bowler, runs, extras, extra_type, wicket, wicket_type, legal, created_at';

export async function ensureDemoMatch() {
  await query(
    `INSERT INTO matches (id, title, team_a, team_b, status, current_innings)
     VALUES ('demo', 'Krikbuzz Demo T20: Mumbai Mavericks vs Delhi Dynamos', 'Mumbai Mavericks', 'Delhi Dynamos', 'live', 1)
     ON CONFLICT (id) DO NOTHING`,
  );
}

/**
 * Every bowling operation obtains a PostgreSQL transaction-level
 * advisory lock before reading state or inserting a ball.
 */
export class Simulator {
  constructor({
    matchId = 'demo',
    intervalMs = env.ballIntervalMs,
    overs = env.matchOvers,
    rng = Math.random,
  } = {}) {
    this.matchId = matchId;
    this.intervalMs = intervalMs;
    this.overs = overs;
    this.rng = rng;

    this.chain = Promise.resolve();
    this.running = false;
    this.timer = null;
    this.loaded = false;
  }

  async load(db) {
    const ls = await loadLiveState(this.matchId, db);

    if (!ls) {
      throw new Error(`match ${this.matchId} does not exist`);
    }

    this.seq = ls.lastSeq;
    this.innings = ls.innings;
    this.state = ls.state;
    this.target = ls.target;
    this.loaded = true;

    return ls;
  }

  /** Bowl n deliveries, serialised within this process. */
  bowl(n = 1) {
    const p = this.chain.then(async () => {
      const out = [];

      for (let i = 0; i < n; i++) {
        out.push(await this.#bowlOne());
      }

      return out;
    });

    this.chain = p.catch(() => {});
    return p;
  }

  async #bowlOne() {
    let row;
    let scored = null;

    try {
      ({ row, scored } = await withTransaction(async (client) => {
        // The same match can only be processed by one transaction at a time.
        await client.query(
          `SELECT pg_advisory_xact_lock(
            hashtext('krikbuzz-live-simulator'),
            hashtext($1)
          )`,
          [this.matchId],
        );

        // Reload state AFTER acquiring the lock.
        const ls = await this.load(client);

        let { innings, state, target } = ls;

        if (state.complete) {
          target = innings % 2 === 1 ? state.runs + 1 : null;
          innings += 1;
          state = newInningsState();
        }

        const rules = {
          maxOvers: this.overs,
          maxWickets: 10,
          target,
        };

        const out = randomOutcome(this.rng);
        const over = Math.floor(state.legalBalls / 6);

        const batters = TEAM_PLAYERS[battingSide(innings)];
        const bowlers = TEAM_PLAYERS[bowlingSide(innings)].slice(6);

        const ball = {
          ...out,
          innings,
          over,
          ball: (state.legalBalls % 6) + 1,
          batsman: batters[state.striker % batters.length],
          bowler: bowlers[over % bowlers.length],
        };

        const next = applyBall(state, ball, rules);
        const seq = ls.lastSeq + 1;
        const overDone =
          (ball.legal && ball.ball === 6) || next.complete;

        const inserted = await client.query(
          `INSERT INTO balls
           (match_id, seq, innings, "over", ball, batsman, bowler,
            runs, extras, extra_type, wicket, wicket_type, legal)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
           RETURNING ${BALL_COLS}`,
          [
            this.matchId,
            seq,
            innings,
            over,
            ball.ball,
            ball.batsman,
            ball.bowler,
            ball.runs,
            ball.extras,
            ball.extra_type,
            ball.wicket,
            ball.wicket_type,
            ball.legal,
          ],
        );

        await client.query(
          'UPDATE matches SET current_innings=$2, status=$3 WHERE id=$1',
          [this.matchId, innings, 'live'],
        );

        const overScore = overDone
          ? await scoreOver(client, this.matchId, innings, over, next.complete)
          : null;

        return {
          row: inserted.rows[0],
          scored: overScore,
          seq,
          innings,
          state: next,
          target,
        };
      }));

      // Update local cache only after the transaction commits.
      this.seq = row.seq;
      this.loaded = true;

      bus.emit('ball', row);

      if (scored) {
        bus.emit('over_scored', scored);
      }

      return row;
    } catch (err) {
      this.loaded = false;
      throw err;
    }
  }

  /** Start the background loop. */
  start() {
    if (this.running) return false;

    this.running = true;

    const tick = async () => {
      if (!this.running) return;

      try {
        await this.bowl(1);
      } catch (e) {
        console.error('[sim] bowl failed:', e.message);
      }

      if (this.running) {
        this.timer = setTimeout(tick, this.intervalMs);
      }
    };

    this.timer = setTimeout(tick, 0);
    return true;
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
  }
}

let singleton = null;

export const getSimulator = () =>
  (singleton ||= new Simulator());
