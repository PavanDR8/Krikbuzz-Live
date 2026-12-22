import 'dotenv/config';
// Imported first by every DB test: points the app at the TEST database and resets it.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/krikbuzz_test';
process.env.JWT_SECRET = 'test-secret';
process.env.MODERATION_FAIL_MODE = 'local';
process.env.GROQ_API_KEY = '';
process.env.CORS_ORIGINS = 'http://localhost:5173';
process.env.MATCH_OVERS = '3';
process.env.ADMIN_EMAIL = 'admin@test.dev';
process.env.ADMIN_PASSWORD = 'adminpass123';

const { pool } = await import('../src/config/db.js');
const { runMigrations } = await import('../src/config/migrate.js');
const { ensureDemoMatch } = await import('../src/services/simulator.js');
const { ensureAdmin } = await import('../src/services/auth.js');
await runMigrations();
await pool.query('TRUNCATE commentary, predictions, chat_messages, balls, users RESTART IDENTITY CASCADE');
await ensureDemoMatch();
await pool.query("UPDATE matches SET current_innings=1 WHERE id='demo'");
await ensureAdmin();
export { pool };
