import { env } from '../../config/env.js';
import { HttpError } from '../../utils/errors.js';
import * as realLlm from './llm.js';

// Small deterministic pre-filter. It runs first, so blatant abuse is rejected even if the LLM is down.
const BLOCKED = /\b(kill yourself|kys|idiot|moron|scum|bastard|stupid|f+u+c+k+|sh[i1]t|retard(ed)?)\b/i;

export const localCheck = (text) => !BLOCKED.test(text);

const SYSTEM = `You moderate a live cricket fan chat. Reject: harassment, hate speech, threats, slurs, sexual content, spam/scams.
Allow: banter, criticism of players/teams without abuse, strong opinions.
Reply ONLY with JSON: {"allowed": true|false, "reason": "short reason"}`;

/**
 * @returns {Promise<{allowed:boolean, reason?:string, source:'local'|'ai'}>}
 * Fails CLOSED: if the AI is unavailable we throw HttpError(503) so unchecked content is never published
 * (unless MODERATION_FAIL_MODE=local, a development convenience that relies on the word filter alone).
 */
export async function moderate(text, { llm = realLlm, failMode = env.moderationFailMode } = {}) {
  if (!localCheck(text)) return { allowed: false, reason: 'Message contains abusive language.', source: 'local' };
  try {
    const raw = await llm.chat({ system: SYSTEM, user: text, json: true, maxTokens: 60, temperature: 0, retries: 1, timeoutMs: 5000 });
    const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());
    if (typeof parsed.allowed !== 'boolean') throw new Error('bad moderation payload');
    return { allowed: parsed.allowed, reason: parsed.allowed ? undefined : String(parsed.reason || 'Message was flagged by moderation.').slice(0, 120), source: 'ai' };
  } catch {
    if (failMode === 'local') return { allowed: true, source: 'local' };
    throw new HttpError(503, 'Chat moderation is temporarily unavailable. Please try again shortly.');
  }
}
