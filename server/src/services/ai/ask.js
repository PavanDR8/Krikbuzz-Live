import { loadLiveState } from '../liveState.js';
import { lastCompletedOver, oversString, runRate, summarizeInnings, topScorers } from '../../utils/cricket.js';
import * as realLlm from './llm.js';

const NO_DATA = "I don't have enough match data to answer that.";

/** Map a free-text question to a supported intent (deterministic: the LLM never decides what to query). */
export function detectIntent(q) {
  const t = q.toLowerCase();
  if (/top scor|most runs|highest scor|best bat|leading (run|bat)|who scored/.test(t)) return 'top_scorer';
  if (/last over|previous over|recent over/.test(t)) return 'last_over';
  if (/run ?rate|\brr\b|\bcrr\b/.test(t)) return 'run_rate';
  if (/wicket|\bout\b/.test(t)) return 'wickets';
  if (/runs|score|total/.test(t)) return 'score';
  return null;
}

/** Facts come from the database via the same summary code as the scoreboard. */
export function gatherFacts(intent, ls) {
  const sum = summarizeInnings(ls.balls);
  const scope = `innings ${ls.innings}`;
  if (!ls.balls.length) return { available: false };
  switch (intent) {
    case 'score': return { available: true, facts: { innings: ls.innings, runs: sum.runs, wickets: sum.wickets, overs: oversString(sum.legalBalls) },
      template: `In ${scope}, the batting side is ${sum.runs}/${sum.wickets} after ${oversString(sum.legalBalls)} overs.` };
    case 'wickets': return { available: true, facts: { innings: ls.innings, wickets: sum.wickets },
      template: `${sum.wickets} wicket${sum.wickets === 1 ? ' has' : 's have'} fallen in ${scope}.` };
    case 'run_rate': {
      const rr = runRate(sum.runs, sum.legalBalls);
      if (rr == null) return { available: false };
      return { available: true, facts: { innings: ls.innings, runs: sum.runs, legal_balls: sum.legalBalls, run_rate: rr },
        template: `The current run rate in ${scope} is ${rr.toFixed(2)} (${sum.runs} runs from ${sum.legalBalls} legal balls).` };
    }
    case 'last_over': {
      const o = lastCompletedOver(sum);
      if (!o) return { available: false };
      return { available: true, facts: { innings: ls.innings, over_number: o.over + 1, runs_in_over: o.runs },
        template: `${o.runs} run${o.runs === 1 ? ' was' : 's were'} scored in the last completed over (over ${o.over + 1}) of ${scope}.` };
    }
    case 'top_scorer': {
      const t = topScorers(sum);
      return { available: true, facts: { innings: ls.innings, top_scorers: t.players, runs: t.runs },
        template: `${t.players.join(' and ')} ${t.players.length > 1 ? 'are' : 'is'} the top scorer${t.players.length > 1 ? 's' : ''} in ${scope} with ${t.runs} run${t.runs === 1 ? '' : 's'}.` };
    }
    default: return { available: false };
  }
}

const numbersIn = (s) => new Set((String(s).match(/\d+(\.\d+)?/g) || []).map((n) => String(Number(n))));

/** Every number in the answer must appear in the retrieved facts; otherwise the LLM answer is discarded. */
export function answerIsGrounded(answer, facts) {
  const allowed = numbersIn(JSON.stringify(facts));
  for (const n of numbersIn(answer)) if (!allowed.has(n)) return false;
  return true;
}

const SYSTEM = 'You answer cricket questions. Use ONLY the provided FACTS. Never add numbers, names or events not present in FACTS. Reply in one or two short sentences.';

export async function askTheMatch(matchId, question, { llm = realLlm, loadState = loadLiveState } = {}) {
  const ls = await loadState(matchId);
  if (!ls) return null;
  const intent = detectIntent(question);
  if (!intent) return { answer: `${NO_DATA} I can answer about score, wickets, run rate, the last over, and the top scorer.`, source: 'refusal' };
  const g = gatherFacts(intent, ls);
  if (!g.available) return { answer: NO_DATA, source: 'refusal' };
  try {
    const text = await llm.chat({ system: SYSTEM, user: `QUESTION: ${question}\nFACTS: ${JSON.stringify(g.facts)}`, maxTokens: 100, temperature: 0 });
    if (answerIsGrounded(text, g.facts)) return { answer: text, source: 'ai', facts: g.facts };
  } catch { /* use template */ }
  return { answer: g.template, source: 'database', facts: g.facts };
}
