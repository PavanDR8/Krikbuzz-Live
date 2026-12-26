import { env } from '../../config/env.js';

export class LlmUnavailable extends Error {}

export const isConfigured = () => Boolean(env.groqApiKey);

/** Headers that tell us WHICH Groq limit was hit and when it resets. No secrets are ever logged. */
const DIAG_HEADERS = [
  'retry-after',
  'x-ratelimit-limit-requests',
  'x-ratelimit-remaining-requests',
  'x-ratelimit-reset-requests',
  'x-ratelimit-limit-tokens',
  'x-ratelimit-remaining-tokens',
  'x-ratelimit-reset-tokens',
];

const MAX_PAUSE_MS = 15 * 60 * 1000;
const DEFAULT_PAUSE_MS = 20_000;
const SHORT_WAIT_MS = 3000;

let pausedUntil = 0;
let lastLogAt = 0;
let last429 = null;
const lowPriorityHits = [];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** "2" -> 2000, "7.66s" -> 7660, "2m59.56s" -> 179560, "1h2m3s" -> 3723000. Returns null if unreadable. */
export function parseDurationMs(v) {
  if (v == null || v === '') return null;
  const s = String(v).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 1000);
  const m = s.match(/^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?$/);
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  return Math.round((Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)) * 1000);
}

/** Works out which limit was hit: RPM/RPD/TPM/TPD. */
export function describeLimit(headers, bodyMessage) {
  const named = String(bodyMessage || '').match(/\((RPM|RPD|TPM|TPD)\)/);
  if (named) return named[1];
  if (headers['x-ratelimit-remaining-requests'] === '0') return 'RPD (daily requests)';
  if (headers['x-ratelimit-remaining-tokens'] === '0') return 'TPM (tokens per minute)';
  return 'unknown';
}

async function handleRateLimit(res) {
  const headers = {};
  for (const h of DIAG_HEADERS) {
    const v = res.headers.get(h);
    if (v != null) headers[h] = v;
  }

  let message = '';
  try {
    message = String((await res.json())?.error?.message || '').slice(0, 300);
  } catch {
    /* body not JSON */
  }

  const waitMs = parseDurationMs(headers['retry-after'])
    ?? parseDurationMs(headers['x-ratelimit-reset-tokens'])
    ?? parseDurationMs(headers['x-ratelimit-reset-requests'])
    ?? DEFAULT_PAUSE_MS;

  const pauseMs = Math.min(Math.max(waitMs, 1000), MAX_PAUSE_MS);
  pausedUntil = Date.now() + pauseMs;

  last429 = {
    at: new Date().toISOString(),
    model: env.groqModel,
    limit: describeLimit(headers, message),
    pauseMs,
    headers,
    message,
  };

  if (Date.now() - lastLogAt > 30_000) {
    lastLogAt = Date.now();
    console.error('[llm] HTTP 429 rate limited:', JSON.stringify(last429));
  }

  return pauseMs;
}

export const getLlmStatus = () => ({
  configured: isConfigured(),
  pausedForMs: Math.max(0, pausedUntil - Date.now()),
  last429,
});

/** Test helper. */
export function _resetLlmState() {
  pausedUntil = 0;
  lastLogAt = 0;
  last429 = null;
  lowPriorityHits.length = 0;
}

/**
 * Minimal Groq (OpenAI-compatible) chat client.
 * priority 'high' = user-facing calls.
 * priority 'low' = background commentary.
 */
export async function chat({
  system,
  user,
  json = false,
  jsonSchema,
  maxTokens = 120,
  temperature = 0.4,
  priority = 'high',
  retries,
  timeoutMs = 8000,
}) {
  if (!isConfigured()) throw new LlmUnavailable('GROQ_API_KEY not set');

  const low = priority === 'low';
  const maxRetries = retries ?? (low ? 0 : 1);

  const now = Date.now();

  if (now < pausedUntil) {
    const wait = pausedUntil - now;
    if (low || wait > SHORT_WAIT_MS) {
      throw new LlmUnavailable(`LLM rate limited, retry in ${Math.ceil(wait / 1000)}s`);
    }
    await sleep(wait);
  }

  if (low) {
    while (lowPriorityHits.length && now - lowPriorityHits[0] > 60_000) {
      lowPriorityHits.shift();
    }

    if (lowPriorityHits.length >= env.llmLowPriorityPerMin) {
      throw new LlmUnavailable('low-priority LLM budget used for this minute');
    }

    lowPriorityHits.push(now);
  }

  let lastErr;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);

    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.groqApiKey}`,
        },
        body: JSON.stringify({
          model: env.groqModel,
          temperature,
          max_tokens: maxTokens,

          ...(jsonSchema
            ? {
                response_format: {
                  type: 'json_schema',
                  json_schema: {
                    name: 'moderation_result',
                    strict: true,
                    schema: jsonSchema,
                  },
                },
              }
            : json
              ? { response_format: { type: 'json_object' } }
              : {}),

          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
        signal: ctrl.signal,
      });

      if (res.status === 429) {
        const pauseMs = await handleRateLimit(res);

        if (!low && attempt < maxRetries && pauseMs <= SHORT_WAIT_MS) {
          await sleep(pauseMs);
          continue;
        }

        throw new LlmUnavailable('LLM HTTP 429');
      }

      if (res.status >= 500) {
        throw new Error(`LLM HTTP ${res.status}`);
      }

      if (!res.ok) {
        let message = '';
        let failedGeneration = '';

        try {
          const body = await res.json();
          message = String(body?.error?.message || '').slice(0, 300);
          failedGeneration = String(body?.error?.failed_generation || '').slice(0, 500);
        } catch {
          message = 'Unable to read error response';
        }

        console.error(`[llm] HTTP ${res.status}:`, message || 'No error message');

        if (failedGeneration) {
          console.error('[llm] Failed generation:', failedGeneration);
        }

        throw new LlmUnavailable(
          `LLM HTTP ${res.status}: ${message || 'Unknown error'}`,
        );
      }

      const data = await res.json();
      const text = data.choices?.[0]?.message?.content?.trim();

      if (!text) throw new Error('empty LLM response');

      return text;
    } catch (err) {
      lastErr = err;

      if (err instanceof LlmUnavailable) break;

      if (attempt < maxRetries) {
        await sleep(400 * 2 ** attempt);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastErr instanceof LlmUnavailable
    ? lastErr
    : new LlmUnavailable(lastErr?.message || 'LLM failed');
}