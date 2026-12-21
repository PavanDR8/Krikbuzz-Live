import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { HttpError } from '../utils/errors.js';

export const signToken = (user) => jwt.sign({ sub: user.id, role: user.role, name: user.name }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });

export function verifyToken(token) {
  try {
    const p = jwt.verify(token, env.jwtSecret);
    return { id: p.sub, role: p.role, name: p.name };
  } catch { return null; }
}

export function requireAuth(req, _res, next) {
  const h = req.headers.authorization || '';
  const user = h.startsWith('Bearer ') ? verifyToken(h.slice(7)) : null;
  if (!user) return next(new HttpError(401, 'Authentication required'));
  req.user = user;
  next();
}

export const requireRole = (...roles) => (req, _res, next) =>
  roles.includes(req.user?.role) ? next() : next(new HttpError(403, 'Forbidden: insufficient role'));
