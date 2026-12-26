import { query } from '../../config/db.js';
import { env } from '../../config/env.js';
import { bus } from '../bus.js';
import * as realLlm from './llm.js';

/** Deterministic commentary built only from the stored ball fields. Used when the LLM is down. */
export function fallbackCommentary(b) {
  const who = b.batsman;
  if (b.wicket) return `WICKET! ${who} is out (${b.wicket_type}).`;
  switch (b.extra_type) {
    case 'wide': return `Wide ball, ${b.extras} extra run${b.extras === 1 ? '' : 's'}.`;
    case 'no_ball': return b.runs ? `No-ball! ${who} adds ${b.runs} off the bat.` : 'No-ball, one extra run.';
    case 'bye': return `${b.extras} bye${b.extras === 1 ? '' : 's'}.`;
    case 'leg_bye': return `${b.extras} leg bye${b.extras === 1 ? '' : 's'}.`;
    default:
  }
  if (b.runs === 0) return `Dot ball, ${who} sees it off.`;
  if (b.runs === 4) return `FOUR! ${who} finds the boundary.`;
  if (b.runs === 6) return `SIX! ${who} sends it over the ropes.`;
  return `${who} takes ${b.runs} run${b.runs === 1 ? '' : 's'}.`;
}

/** Reject LLM lines that contradict the facts (a cheap guard against hallucinated events). */
export function validateCommentary(text, b) {
  if (!text || text.includes('\n') || text.length > 200) return false;
  const t = text.toLowerCase();
  if (!b.wicket && /\b(wicket|dismissed|clean bowled|lbw|caught)\b/.test(t)) return false;
  if (b.runs !== 6 && /\bsix\b/.test(t)) return false;
  if (b.runs !== 4 && /\bfour\b/.test(t)) return false;
  return true;
}

/** Wickets, boundaries and extras are worth an AI line; dot balls and singles use the fallback text. */
export const isNotable = (b) => Boolean(b.wicket || b.runs >= 4 || b.extras > 0 || b.extra_type);

const SYSTEM = 'You are a cricket commentator. Write ONE short line (max 20 words) of commentary using ONLY the delivery facts provided. Do not invent names, scores, or events. No quotes, no line breaks.';

export async function generateCommentary(ball, llm = realLlm, { mode = env.commentaryAiMode } = {}) {
  const facts = { batsman: ball.batsman, bowler: ball.bowler, over: `${ball.over}.${ball.ball}`, runs_off_bat: ball.runs, extras: ball.extras, extra_type: ball.extra_type, wicket: ball.wicket, wicket_type: ball.wicket_type, legal_delivery: ball.legal };
  if (mode === 'off' || (mode !== 'all' && !isNotable(ball))) return { text: fallbackCommentary(ball), status: 'fallback' };
  try {
    const text = (await llm.chat({ system: SYSTEM, user: JSON.stringify(facts), maxTokens: 60, priority: 'low', retries: 0 })).replace(/^["']|["']$/g, '').trim();
    if (validateCommentary(text, ball)) return { text, status: 'ai' };
  } catch { /* fall through to fallback */ }
  return { text: fallbackCommentary(ball), status: 'fallback' };
}

/** Bounded async queue: commentary never blocks ball storage/broadcast; if overloaded we store fallback text directly. */
export function createCommentaryQueue({ concurrency = 2, maxQueue = 100, llm = realLlm, save = defaultSave, onDone = (m) => bus.emit('commentary', m) } = {}) {
  const queue = []; let active = 0;
  async function run(ball, forceFallback) {
    const { text, status } = forceFallback ? { text: fallbackCommentary(ball), status: 'fallback' } : await generateCommentary(ball, llm);
    try { await save(ball, text, status); onDone({ type: 'commentary', seq: ball.seq, text, status }); }
    catch (e) { console.error('[commentary] save failed', e.message); }
  }
  function pump() {
    while (active < concurrency && queue.length) {
      const ball = queue.shift(); active++;
      run(ball, false).finally(() => { active--; pump(); });
    }
  }
  return {
    enqueue(ball) {
      if (queue.length >= maxQueue) { run(ball, true); return; }
      queue.push(ball); pump();
    },
    get size() { return queue.length + active; },
  };
}

async function defaultSave(ball, text, status) {
  await query('INSERT INTO commentary (ball_id, text, status) VALUES ($1,$2,$3) ON CONFLICT (ball_id) DO NOTHING', [ball.id, text, status]);
}