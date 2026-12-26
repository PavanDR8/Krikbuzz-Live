import { env } from '../../config/env.js';
import { HttpError } from '../../utils/errors.js';
import * as realLlm from './llm.js';

// Local pre-filter for clearly abusive language.
const BLOCKED = /\b(kill yourself|kys|idiot|moron|scum|bastard|stupid|f+u+c+k+|sh[i1]t|retard(ed)?)\b/i;

export const localCheck = (text) => !BLOCKED.test(text);

const SYSTEM = `You moderate a live cricket fan chat.
Reject: harassment, hate speech, threats, slurs, sexual content, spam/scams.
Allow: banter, criticism of players/teams without abuse, strong opinions.
Return an accurate moderation decision.`;

// Strict JSON Schema for Groq Structured Outputs.
const MODERATION_SCHEMA = {
  type: 'object',
  properties: {
    allowed: { type: 'boolean' },
    reason: { type: 'string' },
  },
  required: ['allowed', 'reason'],
  additionalProperties: false,
};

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
      jsonSchema: MODERATION_SCHEMA,
      maxTokens: 60,
      temperature: 0,
      priority: 'high',
      retries: 1,
      timeoutMs: 5000,
    });

    const parsed = JSON.parse(raw);

    if (
      typeof parsed.allowed !== 'boolean'
      || typeof parsed.reason !== 'string'
    ) {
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