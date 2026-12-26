import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCommentary, fallbackCommentary, validateCommentary, createCommentaryQueue } from '../src/services/ai/commentary.js';
import { moderate } from '../src/services/ai/moderation.js';
import { detectIntent, gatherFacts, answerIsGrounded, askTheMatch } from '../src/services/ai/ask.js';
import { createRateLimiter } from '../src/utils/rateLimiter.js';
import { replayInnings } from '../src/utils/cricket.js';

const b = { batsman: 'Arjun Rao', bowler: 'X', over: 2, ball: 3, runs: 4, extras: 0, extra_type: null, wicket: false, legal: true };
const down = { chat: async () => { throw new Error('down'); } };
const ls = (balls) => ({ innings: 1, balls, rules: { maxOvers: 20 }, state: replayInnings(balls, { maxOvers: 20 }) });
const mk = (o) => ({ runs: 0, extras: 0, extra_type: null, wicket: false, legal: true, over: 0, ball: 1, batsman: 'P', ...o });

test('commentary: AI line used when it matches facts', async () => {
  const r = await generateCommentary(b, { chat: async () => 'FOUR! A well-timed shot races to the boundary.' }, { mode: 'all' });
  assert.equal(r.status, 'ai');
});
test('commentary: hallucinated wicket/six rejected -> fallback', async () => {
  assert.equal(validateCommentary('SIX! Clean bowled!', b), false);
  const r = await generateCommentary(b, { chat: async () => 'He is dismissed!' }, { mode: 'all' });
  assert.equal(r.status, 'fallback');
});
test('commentary: AI failure gives neutral fallback and never throws', async () => {
  const r = await generateCommentary(b, down);
  assert.deepEqual(r, { text: fallbackCommentary(b), status: 'fallback' });
});
test('commentary queue is async and saves results', async () => {
  const saved = [];
  const q = createCommentaryQueue({ llm: down, save: async (ball, text) => saved.push([ball.seq, text]), onDone: () => {} });
  q.enqueue({ ...b, seq: 7 });
  assert.equal(saved.length, 0);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(saved[0][0], 7);
});

test('moderation: abusive rejected locally; AI verdict honoured; fails closed', async () => {
  assert.equal((await moderate('you are a stupid idiot', { llm: down })).allowed, false);
  assert.equal((await moderate('Great shot!', { llm: { chat: async () => '{"allowed": true, "reason": "Safe message"}' } })).allowed, true);
  assert.equal((await moderate('hmm', { llm: { chat: async () => '{"allowed": false, "reason": "spam"}' } })).allowed, false);
  await assert.rejects(moderate('Great shot!', { llm: down, failMode: 'closed' }), (e) => e.status === 503);
  assert.equal((await moderate('Great shot!', { llm: down, failMode: 'local' })).allowed, true);
});

test('ask: intents, grounded facts, zero vs unavailable', () => {
  assert.equal(detectIntent('Who is the top scorer?'), 'top_scorer');
  assert.equal(detectIntent('How many runs were scored in the last over?'), 'last_over');
  assert.equal(detectIntent('What is the current run rate?'), 'run_rate');
  assert.equal(detectIntent('How many wickets have fallen?'), 'wickets');
  assert.equal(detectIntent('How many runs has the batting team scored?'), 'score');
  assert.equal(detectIntent('Will it rain tomorrow?'), null);
  assert.equal(gatherFacts('score', ls([])).available, false);
  const g = gatherFacts('score', ls([mk({ runs: 4 }), mk({ runs: 0, wicket: true })]));
  assert.deepEqual([g.facts.runs, g.facts.wickets, g.facts.overs], [4, 1, '0.2']);
});

test('ask: invented numbers discarded; unknown question refused; LLM down -> DB template', async () => {
  assert.equal(answerIsGrounded('4 runs for 1', { runs: 4, wickets: 1 }), true);
  assert.equal(answerIsGrounded('They have 99 runs', { runs: 4 }), false);
  const state = ls([mk({ runs: 6, batsman: 'Star' })]);
  const loadState = async () => state;
  const lie = await askTheMatch('demo', 'What is the score?', { llm: { chat: async () => 'They are 150/0' }, loadState });
  assert.equal(lie.source, 'database');
  assert.match(lie.answer, /6\/0/);
  const down2 = await askTheMatch('demo', 'Who is the top scorer?', { llm: down, loadState });
  assert.match(down2.answer, /Star/);
  const unk = await askTheMatch('demo', 'Who will win the toss?', { llm: down, loadState });
  assert.equal(unk.source, 'refusal');
  const empty = await askTheMatch('demo', 'How many wickets?', { llm: down, loadState: async () => ls([]) });
  assert.match(empty.answer, /enough match data/);
});

test('rate limiter: 5 per 10s per key, sliding window', () => {
  let t = 0;
  const rl = createRateLimiter({ limit: 5, windowMs: 10_000, now: () => t });
  for (let i = 0; i < 5; i++) assert.equal(rl.take('u1').allowed, true);
  assert.equal(rl.take('u1').allowed, false);
  assert.equal(rl.take('u2').allowed, true);
  t = 10_001;
  assert.equal(rl.take('u1').allowed, true);
});