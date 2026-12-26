import 'dotenv/config';

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'dev-secret-not-for-production'),
  jwtExpiresIn: '12h',
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
  // Background commentary may use at most this many Groq calls per minute (keeps quota free for chat moderation).
  llmLowPriorityPerMin: Number(process.env.LLM_LOW_PRIORITY_PER_MIN || 4),
  // notable = AI only for wickets, boundaries and extras; all = every ball; off = never (fallback text only).
  commentaryAiMode: process.env.COMMENTARY_AI_MODE || 'notable',
  moderationFailMode: process.env.MODERATION_FAIL_MODE || 'closed',
  adminEmail: (process.env.ADMIN_EMAIL || '').toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  simulatorEnabled: process.env.SIMULATOR_ENABLED !== 'false',
  ballIntervalMs: Number(process.env.BALL_INTERVAL_MS || 3000),
  matchOvers: Number(process.env.MATCH_OVERS || 20),
};

export function assertEnv() {
  const missing = [];
  if (!env.databaseUrl) missing.push('DATABASE_URL');
  if (!env.jwtSecret) missing.push('JWT_SECRET');
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
}