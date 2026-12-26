import test from 'node:test';
import assert from 'node:assert/strict';
import { env } from '../src/config/env.js';
import { chat, parseDurationMs, describeLimit, getLlmStatus, _resetLlmState, LlmUnavailable } from '../src/services/ai/llm.js';

const realFetch = globalThis.fetch;
const mockFetch = (fn) => { globalThis.fetch = fn; };
test.afterEach(() => { globalThis.fetch = realFetch; _resetLlmState(); env.groqApiKey = ''; env.llmLowPriorityPerMin = 4; });
const ok = (text) => new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { status: 200 });
const limited = (headers, message = 'Rate limit reached (RPM)') => new Response(JSON.stringify({ error: { message } }), { status: 429, headers });
const args = { system: 's', user: 'u' };
test('JSON Schema: sends Groq strict structured output format', async () => {
  env.groqApiKey = 'test-key';

  const schema = {
    type: 'object',
    properties: {
      allowed: { type: 'boolean' },
      reason: { type: 'string' },
    },
    required: ['allowed', 'reason'],
    additionalProperties: false,
  };

  let request;

  mockFetch(async (_url, options) => {
    request = JSON.parse(options.body);
    return ok('{"allowed":true,"reason":"Safe message"}');
  });

  const result = await chat({
    ...args,
    jsonSchema: schema,
    temperature: 0,
  });

  assert.equal(result, '{"allowed":true,"reason":"Safe message"}');
  assert.equal(request.response_format.type, 'json_schema');
  assert.equal(request.response_format.json_schema.name, 'moderation_result');
  assert.equal(request.response_format.json_schema.strict, true);
  assert.deepEqual(request.response_format.json_schema.schema, schema);
});

test('parseDurationMs understands Groq header formats', () => {
  assert.equal(parseDurationMs('2'), 2000);
  assert.equal(parseDurationMs('7.66s'), 7660);
  assert.equal(parseDurationMs('2m59.56s'), 179560);
  assert.equal(parseDurationMs('1h2m3s'), 3723000);
  assert.equal(parseDurationMs('abc'), null);
  assert.equal(parseDurationMs(undefined), null);
});

test('describeLimit names the limit that was hit', () => {
  assert.equal(describeLimit({}, 'Rate limit reached ... on requests per day (RPD): Limit 14400'), 'RPD');
  assert.match(describeLimit({ 'x-ratelimit-remaining-requests': '0' }, ''), /RPD/);
  assert.match(describeLimit({ 'x-ratelimit-remaining-tokens': '0' }, ''), /TPM/);
  assert.equal(describeLimit({}, ''), 'unknown');
});

test('429: records diagnostics, pauses, and later calls fail fast without hitting Groq', async () => {
  env.groqApiKey = 'test-key';
  let calls = 0;
  mockFetch(async () => { calls++; return limited({ 'retry-after': '30', 'x-ratelimit-remaining-requests': '0' }, 'limit (RPD)'); });
  await assert.rejects(chat(args), (e) => e instanceof LlmUnavailable && /429/.test(e.message));
  assert.equal(calls, 1);
  const st = getLlmStatus();
  assert.equal(st.last429.limit, 'RPD');
  assert.ok(st.pausedForMs > 25_000);
  assert.ok(!JSON.stringify(st).includes('test-key'));
  await assert.rejects(chat(args), /rate limited/);
  assert.equal(calls, 1);
});

test('high priority retries once when the limit clears within 3 s', async () => {
  env.groqApiKey = 'test-key';
  let calls = 0;
  mockFetch(async () => (++calls === 1 ? limited({ 'retry-after': '1' }) : ok('{"allowed": true}')));
  assert.equal(await chat(args), '{"allowed": true}');
  assert.equal(calls, 2);
});

test('low priority is skipped while paused and capped per minute', async () => {
  env.groqApiKey = 'test-key'; env.llmLowPriorityPerMin = 2;
  let calls = 0;
  mockFetch(async () => { calls++; return ok('fine'); });
  await chat({ ...args, priority: 'low' });
  await chat({ ...args, priority: 'low' });
  await assert.rejects(chat({ ...args, priority: 'low' }), /budget/);
  assert.equal(calls, 2);
  assert.equal(await chat(args), 'fine');
});

test('low priority never retries on 429', async () => {
  env.groqApiKey = 'test-key';
  let calls = 0;
  mockFetch(async () => { calls++; return limited({ 'retry-after': '1' }); });
  await assert.rejects(chat({ ...args, priority: 'low' }), /429/);
  assert.equal(calls, 1);
});