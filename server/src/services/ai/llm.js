import { env } from '../../config/env.js';

export class LlmUnavailable extends Error {}

export const isConfigured = () => Boolean(env.groqApiKey);

/**
 * Minimal Groq (OpenAI-compatible) chat client with timeout and retry on 429/5xx/network errors.
 * Throws LlmUnavailable when it cannot produce an answer; callers decide the fallback.
 */
export async function chat({ system, user, json = false, maxTokens = 120, temperature = 0.4, retries = 2, timeoutMs = 8000 }) {
  if (!isConfigured()) throw new LlmUnavailable('GROQ_API_KEY not set');
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.groqApiKey}` },
        body: JSON.stringify({
          model: env.groqModel, temperature, max_tokens: maxTokens,
          ...(json ? { response_format: { type: 'json_object' } } : {}),
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        }),
        signal: ctrl.signal,
      });
      if (res.status === 429 || res.status >= 500) throw new Error(`LLM HTTP ${res.status}`);
      if (!res.ok) throw new LlmUnavailable(`LLM HTTP ${res.status}`);
      const data = await res.json();
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!text) throw new Error('empty LLM response');
      return text;
    } catch (err) {
      lastErr = err;
      if (err instanceof LlmUnavailable) break; // non-retryable
      await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof LlmUnavailable ? lastErr : new LlmUnavailable(lastErr?.message || 'LLM failed');
}
