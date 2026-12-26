import { env } from '../../config/env.js';
import { HttpError } from '../../utils/errors.js';
import * as realLlm from './llm.js';

// Local pre-filter for clearly abusive language.
const BLOCKED = /\b(kill yourself|kys|idiot|moron|scum|bastard|stupid|f+u+c+k+|sh[i1]t|retard(ed)?)\b/i;

export const localCheck = (text) => !BLOCKED.test(text);

const SYSTEM = `You moderate a live cricket fan chat. Reject: harassment, hate speech, threats, slurs, sexual content, spam/scams.
Allow: banter, criticism of players/teams without abuse, strong opinions.
Reply ONLY with JSON: {"allowed": true|false, "reason": "short reason"}`;

/**
 * Fails closed when AI moderation is unavailable.
 * Local-only fallback is allowed only when MODERATION_FAIL_MODE=local.
 */
export async function moderate(
  text,
  { llm = realLlm, failMode = env.moderationFailMode } = {},
) {
  if (!localCheck(text)) {
    return {
      allowed: false,
      reason: 'Message contains abusive language.',
      source: 'local',
    };
  }

  try {
    const raw = await llm.chat({
      system: SYSTEM,
      user: text,
      json: true,
      maxTokens: 60,
      temperature: 0,
      priority: 'high',
      retries: 1,
      timeoutMs: 5000,
    });

    const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());

    if (typeof parsed.allowed !== 'boolean') {
      throw new Error('Invalid moderation response format');
    }

    return {
      allowed: parsed.allowed,
      reason: parsed.allowed
        ? undefined
        : String(parsed.reason || 'Message was flagged by moderation.').slice(0, 120),
      source: 'ai',
    };
  } catch (err) {
    // Log the error for diagnosis without exposing API credentials.
    console.error(
      '[moderation] AI check failed:',
      err?.message || 'Unknown error',
    );

    if (failMode === 'local') {
      return { allowed: true, source: 'local' };
    }

    throw new HttpError(
      503,
      'Chat moderation is temporarily unavailable. Please try again shortly.',
    );
  }
}