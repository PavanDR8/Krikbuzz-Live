import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBall, newInningsState, oversString, runRate, bucketForRuns, predictionPoints, randomOutcome, summarizeInnings, topScorers, lastCompletedOver, replayInnings } from '../src/utils/cricket.js';

const ball = (o = {}) => ({ runs: 0, extras: 0, extra_type: null, wicket: false, legal: true, over: 0, batsman: 'A', ...o });
const rules = { maxOvers: 20, maxWickets: 10, target: null };

test('run rate uses legal balls: 45 runs in 33 balls = overs 5.3, RR 8.18', () => {
  assert.equal(oversString(33), '5.3');
  assert.equal(runRate(45, 33), 8.18);
  assert.equal(runRate(10, 0), null);
});

test('legal balls increment counter; wides and no-balls do not', () => {
  let s = newInningsState();
  s = applyBall(s, ball({ runs: 1 }), rules);
  s = applyBall(s, ball({ extras: 1, extra_type: 'wide', legal: false }), rules);
  s = applyBall(s, ball({ runs: 2, extras: 1, extra_type: 'no_ball', legal: false }), rules);
  assert.equal(s.legalBalls, 1);
  assert.equal(s.runs, 1 + 1 + 3);
});

test('wickets counted, innings ends at 10 wickets', () => {
  let s = newInningsState();
  for (let i = 0; i < 10; i++) s = applyBall(s, ball({ wicket: true }), rules);
  assert.equal(s.wickets, 10);
  assert.equal(s.complete, true);
});

test('innings ends after max overs and on chase target', () => {
  let s = newInningsState();
  for (let i = 0; i < 18; i++) s = applyBall(s, ball(), { maxOvers: 3 });
  assert.equal(s.complete, true);
  const chase = applyBall(newInningsState(), ball({ runs: 6 }), { maxOvers: 20, target: 6 });
  assert.equal(chase.complete, true);
});

test('strike rotates on odd runs and at end of over', () => {
  let s = newInningsState();
  s = applyBall(s, ball({ runs: 1 }), rules);
  assert.equal(s.striker, 1);
  for (let i = 0; i < 5; i++) s = applyBall(s, ball(), rules);
  assert.equal(s.striker, 0);
});

test('prediction buckets and scoring: exact 10, adjacent 3, far 0', () => {
  assert.deepEqual([0, 5, 6, 10, 11, 20].map(bucketForRuns), ['0-5', '0-5', '6-10', '6-10', '11+', '11+']);
  assert.equal(predictionPoints('6-10', '6-10'), 10);
  assert.equal(predictionPoints('0-5', '6-10'), 3);
  assert.equal(predictionPoints('11+', '6-10'), 3);
  assert.equal(predictionPoints('0-5', '11+'), 0);
});

test('summaries: top scorer, over runs, last completed over', () => {
  const balls = [
    ...[0, 1, 4, 0, 6, 1].map((r) => ball({ runs: r, batsman: r > 1 ? 'Star' : 'Other' })),
    ball({ over: 1, runs: 2, batsman: 'Other' }),
  ];
  const sum = summarizeInnings(balls);
  assert.equal(sum.runs, 14);
  assert.equal(topScorers(sum).players[0], 'Star');
  assert.deepEqual(lastCompletedOver(sum), { over: 0, runs: 12, legal: 6 });
  assert.equal(replayInnings(balls, rules).runs, 14);
});

test('randomOutcome only produces valid deliveries (10k samples)', () => {
  for (let i = 0; i < 10000; i++) {
    const o = randomOutcome();
    assert.ok(o.runs >= 0 && o.extras >= 0);
    if (o.extra_type === 'wide' || o.extra_type === 'no_ball') assert.equal(o.legal, false);
    if (o.wicket) assert.equal(o.legal, true);
  }
});
