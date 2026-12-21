import { withTransaction, query } from '../config/db.js';
import { env } from '../config/env.js';
import { bus } from './bus.js';
import { loadLiveState } from './liveState.js';
import { scoreOver } from './predictions.js';
import { TEAM_PLAYERS, applyBall, battingSide, bowlingSide, newInningsState, randomOutcome } from '../utils/cricket.js';

const BALL_COLS = 'id, seq, innings, "over", ball, batsman, bowler, runs, extras, extra_type, wicket, wicket_type, legal, created_at';

export async function ensureDemoMatch() {
  await query(
    `INSERT INTO matches (id, title, team_a, team_b, status, current_innings)
     VALUES ('demo', 'Krikbuzz Demo T20: Mumbai Mavericks vs Delhi Dynamos', 'Mumbai Mavericks', 'Delhi Dynamos', 'live', 1)
     ON CONFLICT (id) DO NOTHING`,
  );
}

/**
 * Generates deliveries for one match. Every delivery is serialised through a promise chain so the
 * timer and admin-triggered balls can never interleave or reuse a sequence number.
 */
export class Simulator {
  constructor({ matchId = 'demo', intervalMs = env.ballIntervalMs, overs = env.matchOvers, rng = Math.random } = {}) {
    this.matchId = matchId; this.intervalMs = intervalMs; this.overs = overs; this.rng = rng;
    this.chain = Promise.resolve();
    this.running = false; this.timer = null; this.loaded = false;
  }

  /** (Re)load in-memory state from the DB, so a restart resumes exactly where it stopped. */
  async load() {
    const ls = await loadLiveState(this.matchId);
    if (!ls) throw new Error(`match ${this.matchId} does not exist`);
    this.seq = ls.lastSeq; this.innings = ls.innings; this.state = ls.state; this.target = ls.target; this.loaded = true;
  }

  /** Bowl n deliveries (serialised). Resolves with the stored rows. */
  bowl(n = 1) {
    const p = this.chain.then(async () => {
      const out = [];
      for (let i = 0; i < n; i++) out.push(await this.#bowlOne());
      return out;
    });
    this.chain = p.catch(() => {});
    return p;
  }

  async #bowlOne() {
    if (!this.loaded) await this.load();
    let { innings, state, target } = this;
    if (state.complete) { // previous innings finished: start the next one (the demo loops forever)
      target = innings % 2 === 1 ? state.runs + 1 : null;
      innings += 1;
      state = newInningsState();
    }
    const rules = { maxOvers: this.overs, maxWickets: 10, target };
    const out = randomOutcome(this.rng);
    const over = Math.floor(state.legalBalls / 6);
    const batters = TEAM_PLAYERS[battingSide(innings)];
    const bowlers = TEAM_PLAYERS[bowlingSide(innings)].slice(6);
    const ball = {
      ...out, innings, over, ball: (state.legalBalls % 6) + 1,
      batsman: batters[state.striker % batters.length], bowler: bowlers[over % bowlers.length],
    };
    const next = applyBall(state, ball, rules);
    const seq = this.seq + 1;
    const overDone = (ball.legal && ball.ball === 6) || next.complete;

    let row; let scored = null;
    try {
      ({ row, scored } = await withTransaction(async (client) => {
        const r = (await client.query(
          `INSERT INTO balls (match_id, seq, innings, "over", ball, batsman, bowler, runs, extras, extra_type, wicket, wicket_type, legal)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING ${BALL_COLS}`,
          [this.matchId, seq, innings, over, ball.ball, ball.batsman, ball.bowler, ball.runs, ball.extras, ball.extra_type, ball.wicket, ball.wicket_type, ball.legal],
        )).rows[0];
        await client.query('UPDATE matches SET current_innings=$2, status=$3 WHERE id=$1', [this.matchId, innings, 'live']);
        const s = overDone ? await scoreOver(client, this.matchId, innings, over, next.complete) : null;
        return { row: r, scored: s };
      }));
    } catch (err) {
      this.loaded = false; // force a resync from the DB on the next attempt
      throw err;
    }
    this.seq = seq; this.innings = innings; this.state = next; this.target = target; // only after commit
    bus.emit('ball', row);
    if (scored) bus.emit('over_scored', scored);
    return row;
  }

  /** Start the background loop. Idempotent: calling twice never creates two loops. */
  start() {
    if (this.running) return false;
    this.running = true;
    const tick = async () => {
      if (!this.running) return;
      try { await this.bowl(1); } catch (e) { console.error('[sim] bowl failed:', e.message); }
      if (this.running) this.timer = setTimeout(tick, this.intervalMs);
    };
    this.timer = setTimeout(tick, 0);
    return true;
  }

  stop() { this.running = false; clearTimeout(this.timer); }
}

let singleton = null;
export const getSimulator = () => (singleton ||= new Simulator());
