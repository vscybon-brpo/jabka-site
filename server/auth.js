import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from './db.js';

const JWT_SECRET = process.env.JWT_SECRET || 'dev-insecure-secret-change-me';
const TOKEN_TTL_DAYS = 30;

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function isValidPassword(password) {
  return typeof password === 'string' && password.length >= 8 && password.length <= 128;
}

function nowIso() {
  return new Date().toISOString();
}

function plusDaysIso(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function safeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    emailVerified: Boolean(row.email_verified_at),
    createdAt: row.created_at,
  };
}

function getUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(email);
}

function getUserById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

function createSession(userId) {
  const expiresAt = plusDaysIso(TOKEN_TTL_DAYS);
  const token = jwt.sign({ sub: String(userId), sid: crypto.randomUUID() }, JWT_SECRET, {
    expiresIn: `${TOKEN_TTL_DAYS}d`,
  });
  db.prepare('INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)').run(
    userId,
    sha256(token),
    expiresAt,
  );
  return { token, expiresAt };
}

function revokeSession(token) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

function readToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  if (req.cookies && req.cookies.session) return req.cookies.session;
  return null;
}

function setSessionCookie(res, token) {
  const secure = String(process.env.BASE_URL || '').startsWith('https://');
  res.cookie('session', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

function clearSessionCookie(res) {
  res.clearCookie('session', { path: '/' });
}

export function authMiddleware(req, _res, next) {
  const token = readToken(req);
  if (!token) return next();
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const userId = Number(payload.sub);
    const session = db
      .prepare('SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?')
      .get(sha256(token), nowIso());
    if (!session) return next();
    const user = getUserById(userId);
    if (!user) return next();
    req.user = safeUser(user);
    req.authToken = token;
  } catch {
    // ignore invalid token
  }
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'UNAUTHORIZED' });
  next();
}

export function registerRoutes(app) {
  app.post('/api/auth/register', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || '');

    if (!isValidEmail(email)) return res.status(400).json({ error: 'INVALID_EMAIL', message: 'Введите корректный email.' });
    if (!isValidPassword(password)) {
      return res.status(400).json({ error: 'WEAK_PASSWORD', message: 'Пароль должен быть не короче 8 символов.' });
    }

    const existing = getUserByEmail(email);
    if (existing) return res.status(409).json({ error: 'EMAIL_TAKEN', message: 'Этот email уже зарегистрирован.' });

    const passwordHash = await bcrypt.hash(password, 10);
    const info = db
      .prepare('INSERT INTO users (email, password_hash, email_verified_at) VALUES (?, ?, ?)')
      .run(email, passwordHash, nowIso());
    const user = getUserById(Number(info.lastInsertRowid));
    const session = createSession(user.id);
    setSessionCookie(res, session.token);
    return res.json({ ok: true, user: safeUser(user), token: session.token });
  });

  app.post('/api/auth/login', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || '');

    if (!isValidEmail(email) || typeof password !== 'string') {
      return res.status(400).json({ error: 'INVALID_CREDENTIALS', message: 'Введите email и пароль.' });
    }

    const user = getUserByEmail(email);
    if (!user || !user.password_hash) {
      return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Неверный email или пароль.' });
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Неверный email или пароль.' });

    const session = createSession(user.id);
    setSessionCookie(res, session.token);
    return res.json({ ok: true, user: safeUser(user), token: session.token });
  });

  app.get('/api/auth/me', (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'UNAUTHORIZED' });
    return res.json({ ok: true, user: req.user });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = readToken(req);
    if (token) revokeSession(token);
    clearSessionCookie(res);
    return res.json({ ok: true });
  });
}
