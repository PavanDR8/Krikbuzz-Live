// Pure cricket logic: no I/O, fully unit-testable.

export const BUCKETS = ['0-5', '6-10', '11+'];
export const EXTRA_TYPES = ['wide', 'no_ball', 'bye', 'leg_bye'];

export const TEAM_PLAYERS = {
  a: ['Arjun Rao', 'Vikram Sethi', 'Rohan Mehta', 'Karan Joshi', 'Aditya Nair', 'Sameer Khan', 'Dev Patil', 'Nikhil Iyer', 'Rahul Bhat', 'Tushar Menon', 'Imran Qureshi'],
  b: ['Ishaan Verma', 'Manish Kulkarni', 'Yash Thakur', 'Harsh Pandey', 'Siddharth Rane', 'Zaid Ansari', 'Kabir Singh', 'Pranav Desai', 'Omkar Jadhav', 'Neel Shah', 'Ayaan Mirza'],
};

/** Odd innings: team A bats; even innings: team B bats (innings numbers keep increasing as the demo loops). */
export const battingSide = (innings) => (innings % 2 === 1 ? 'a' : 'b');
export const bowlingSide = (innings) => (innings % 2 === 1 ? 'b' : 'a');

export const bucketForRuns = (runs) => (runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+');

export function predictionPoints(predictedBucket, actualBucket) {
  const diff = Math.abs(BUCKETS.indexOf(predictedBucket) - BUCKETS.indexOf(actualBucket));
  return diff === 0 ? 10 : diff === 1 ? 3 : 0;
}

/** 33 legal balls -> "5.3" (a display string, NOT a decimal number). */
export const oversString = (legalBalls) => `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;

/** Run rate = runs / (legalBalls / 6). Returns null when no legal ball has been bowled. */
export function runRate(runs, legalBalls) {
  if (!legalBalls) return null;
  return Math.round((runs / (legalBalls / 6)) * 100) / 100;
}

export const newInningsState = () => ({ runs: 0, wickets: 0, legalBalls: 0, striker: 0, nonStriker: 1, nextBatter: 2, complete: false });

/**
 * Apply one delivery to an innings state (returns a new object).
 * rules: { maxOvers, maxWickets = 10, target = null }
 */
export function applyBall(state, b, rules) {
  const s = { ...state };
  s.runs += b.runs + b.extras;
  if (b.legal) s.legalBalls += 1;
  const swap = () => { [s.striker, s.nonStriker] = [s.nonStriker, s.striker]; };
  if (b.wicket) {
    s.wickets += 1;
    s.striker = s.nextBatter; // incoming batter takes the striker's end (simplification)
    s.nextBatter += 1;
  } else {
    let ran = b.runs;
    if (b.extra_type === 'bye' || b.extra_type === 'leg_bye') ran = b.extras;
    else if (b.extra_type === 'wide') ran = b.extras - 1;
    if (ran % 2 === 1) swap();
  }
  if (b.legal && s.legalBalls % 6 === 0) swap(); // end of over
  const maxWickets = rules.maxWickets ?? 10;
  s.complete = s.wickets >= maxWickets || s.legalBalls >= rules.maxOvers * 6 || (rules.target != null && s.runs >= rules.target);
  return s;
}

export const replayInnings = (balls, rules) => balls.reduce((st, b) => applyBall(st, b, rules), newInningsState());

/** Aggregate an innings' balls into totals, batsman stats and per-over runs. */
export function summarizeInnings(balls) {
  const out = { runs: 0, extras: 0, wickets: 0, legalBalls: 0, batsmen: {}, overs: {} };
  for (const b of balls) {
    out.runs += b.runs + b.extras;
    out.extras += b.extras;
    if (b.wicket) out.wickets += 1;
    if (b.legal) out.legalBalls += 1;
    const bat = (out.batsmen[b.batsman] ||= { name: b.batsman, runs: 0, balls: 0, fours: 0, sixes: 0 });
    bat.runs += b.runs;
    if (b.extra_type !== 'wide') bat.balls += 1;
    if (b.runs === 4) bat.fours += 1;
    if (b.runs === 6) bat.sixes += 1;
    const ov = (out.overs[b.over] ||= { over: b.over, runs: 0, legal: 0 });
    ov.runs += b.runs + b.extras;
    if (b.legal) ov.legal += 1;
  }
  return out;
}

/** Most recent over with 6 legal balls, or null. */
export function lastCompletedOver(summary) {
  const done = Object.values(summary.overs).filter((o) => o.legal === 6);
  return done.length ? done.reduce((a, b) => (b.over > a.over ? b : a)) : null;
}

/** Top run-scorer(s); ties are all returned. Returns null when no balls were bowled. */
export function topScorers(summary) {
  const list = Object.values(summary.batsmen);
  if (!list.length) return null;
  const max = Math.max(...list.map((b) => b.runs));
  return { runs: max, players: list.filter((b) => b.runs === max).map((b) => b.name) };
}

const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
const WEIGHTS = [['dot', 0.33], ['one', 0.28], ['two', 0.08], ['three', 0.01], ['four', 0.13], ['six', 0.07], ['wicket', 0.05], ['bye', 0.02], ['leg_bye', 0.03]];
const WICKETS = ['bowled', 'caught', 'lbw', 'run out'];

/** Random delivery outcome. rng is injectable so tests are deterministic. */
export function randomOutcome(rng = Math.random) {
  const base = { runs: 0, extras: 0, extra_type: null, wicket: false, wicket_type: null, legal: true };
  const r = rng();
  if (r < 0.04) return { ...base, extras: 1, extra_type: 'wide', legal: false };
  if (r < 0.07) return { ...base, runs: pick([0, 0, 1, 1, 2, 4, 6], rng), extras: 1, extra_type: 'no_ball', legal: false };
  const total = WEIGHTS.reduce((a, [, w]) => a + w, 0);
  let x = rng() * total;
  let kind = 'dot';
  for (const [k, w] of WEIGHTS) { if ((x -= w) < 0) { kind = k; break; } }
  switch (kind) {
    case 'one': return { ...base, runs: 1 };
    case 'two': return { ...base, runs: 2 };
    case 'three': return { ...base, runs: 3 };
    case 'four': return { ...base, runs: 4 };
    case 'six': return { ...base, runs: 6 };
    case 'wicket': return { ...base, wicket: true, wicket_type: pick(WICKETS, rng) };
    case 'bye': return { ...base, extras: 1, extra_type: 'bye' };
    case 'leg_bye': return { ...base, extras: 1, extra_type: 'leg_bye' };
    default: return base;
  }
}
