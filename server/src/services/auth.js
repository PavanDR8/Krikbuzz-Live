import bcrypt from 'bcryptjs';
import { query } from '../config/db.js';
import { env } from '../config/env.js';
import { HttpError } from '../utils/errors.js';
import { signToken } from '../middleware/auth.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const publicUser = (u) => ({ id: u.id, name: u.name, role: u.role });
const session = (u) => ({ token: signToken(u), user: publicUser(u) });

export async function signup({ email, password, name } = {}) {
  // NOTE: any "role" field in the body is ignored on purpose; signups are always 'fan'.
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim()) || email.length > 254) throw new HttpError(400, 'A valid email is required');
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) throw new HttpError(400, 'Password must be 8-72 characters');
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 60) throw new HttpError(400, 'Name is required (max 60 characters)');
  const hash = await bcrypt.hash(password, 10);
  try {
    const { rows } = await query(
      "INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,'fan') RETURNING id, name, role",
      [name.trim(), email.trim().toLowerCase(), hash]);
    return session(rows[0]);
  } catch (e) {
    if (e.code === '23505') throw new HttpError(409, 'An account with this email already exists');
    throw e;
  }
}

export async function login({ email, password } = {}) {
  if (typeof email !== 'string' || typeof password !== 'string') throw new HttpError(400, 'Email and password are required');
  const { rows } = await query('SELECT id, name, role, password_hash FROM users WHERE email=$1', [email.trim().toLowerCase()]);
  const u = rows[0];
  // Same message for unknown email and wrong password (no account enumeration).
  if (!u || !(await bcrypt.compare(password, u.password_hash))) throw new HttpError(401, 'Invalid email or password');
  return session(u);
}

/** Optional: create the admin from ADMIN_EMAIL / ADMIN_PASSWORD env vars (the only way to get an admin). */
export async function ensureAdmin() {
  if (!env.adminEmail || !env.adminPassword) return;
  const hash = await bcrypt.hash(env.adminPassword, 10);
  await query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ('Admin', $1, $2, 'admin')
     ON CONFLICT (email) DO UPDATE SET role='admin', password_hash=EXCLUDED.password_hash`, [env.adminEmail, hash]);
}
