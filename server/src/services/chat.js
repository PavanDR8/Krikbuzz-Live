
import { query } from '../config/db.js';
import { HttpError } from '../utils/errors.js';
import { createRateLimiter } from '../utils/rateLimiter.js';
import { moderate } from './ai/moderation.js';
import { bus } from './bus.js';

export const chatLimiter = createRateLimiter({
  limit: 5,
  windowMs: 10_000,
});

setInterval(() => chatLimiter.sweep(), 60_000).unref();

export const MAX_CHAT_LENGTH = 300;

/**
 * Pipeline:
 * rate limit -> validate -> moderation -> store -> broadcast
 */
export async function postChat(
  user,
  matchId,
  text,
  { moderateFn = moderate, limiter = chatLimiter } = {},
) {
  const rl = limiter.take(`user:${user.id}`);

  if (!rl.allowed) {
    throw new HttpError(
      429,
      'You are sending messages too quickly. Please wait a few seconds.',
      { retryAfterMs: rl.retryAfterMs },
    );
  }

  if (typeof text !== 'string') {
    throw new HttpError(400, 'text must be a string');
  }

  const clean = text.replace(/\s+/g, ' ').trim();

  if (!clean) {
    throw new HttpError(400, 'Message cannot be empty');
  }

  if (clean.length > MAX_CHAT_LENGTH) {
    throw new HttpError(
      400,
      `Message is too long (max ${MAX_CHAT_LENGTH} characters)`,
    );
  }

  const m = await query(
    'SELECT 1 FROM matches WHERE id=$1',
    [matchId],
  );

  if (!m.rowCount) {
    throw new HttpError(404, 'Match not found');
  }

  // Diagnostic: moderation request started.
  console.info('[chat] Moderation started');

  let verdict;

  try {
    verdict = await moderateFn(clean);

    // Diagnostic: moderation Promise resolved.
    console.info('[chat] Moderation completed:', verdict.source);
  } catch (err) {
    // Diagnostic: moderation Promise rejected.
    console.error(
      '[chat] Moderation Promise rejected:',
      err?.message || 'Unknown error',
      'Status:',
      err?.status || 'unknown',
    );

    throw err;
  }

  if (!verdict.allowed) {
    throw new HttpError(
      422,
      'Your message was blocked by moderation.',
      { reason: verdict.reason },
    );
  }

  const { rows } = await query(
    `INSERT INTO chat_messages
      (user_id, match_id, text, moderation_status)
     VALUES ($1, $2, $3, 'approved')
     RETURNING id, text, created_at`,
    [user.id, matchId, clean],
  );

  const message = {
    type: 'chat',
    matchId,
    id: rows[0].id,
    userId: user.id,
    name: user.name,
    text: rows[0].text,
    created_at: rows[0].created_at,
  };

  bus.emit('chat', message);

  return message;
}

export async function recentChat(matchId, limit = 50) {
  const { rows } = await query(
    `SELECT * FROM (
      SELECT
        c.id,
        c.user_id AS "userId",
        u.name,
        c.text,
        c.created_at
      FROM chat_messages c
      JOIN users u ON u.id = c.user_id
      WHERE c.match_id = $1
        AND c.moderation_status = 'approved'
      ORDER BY c.id DESC
      LIMIT $2
    ) t
    ORDER BY id ASC`,
    [matchId, Math.min(limit, 100)],
  );

  return rows;
}
