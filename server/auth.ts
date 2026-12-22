import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { addAuditLog, getDb, saveDb } from './store';

interface SessionEntry {
  tokenHash: string;
  username: string;
  expiresAt: number;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
const sessions = new Map<string, SessionEntry>();

// Login rate limit per client IP
const loginAttempts = new Map<string, { count: number; lockedUntil: number }>();
const MAX_ATTEMPTS = 5;
const LOCK_DURATION_MS = 1000 * 60 * 5;

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function getEnvAdminPassword(): string | null {
  const envPass = process.env.ADMIN_PASSWORD;
  if (envPass && envPass.trim().length > 0) return envPass.trim();
  return null;
}

export function getConfiguredUsername(): string {
  const envUser = process.env.ADMIN_USERNAME;
  if (envUser && envUser.trim().length > 0) return envUser.trim();
  const db = getDb();
  return db.adminUser?.username || 'admin';
}

export function needsFirstRunSetup(): boolean {
  if (getEnvAdminPassword()) return false;
  const db = getDb();
  return !db.adminUser;
}

export function createSession(username: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  sessions.set(tokenHash, {
    tokenHash,
    username,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return token;
}

export function destroySession(token: string | null): void {
  if (!token) return;
  sessions.delete(hashToken(token));
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const queryToken = typeof req.query.token === 'string' ? req.query.token : null;
  if (queryToken && queryToken.length > 0 && req.path.endsWith('/preview')) {
    return queryToken;
  }
  return null;
}

export function getAuthenticatedUser(req: Request): string | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  const entry = sessions.get(hashToken(token));
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    sessions.delete(entry.tokenHash);
    return null;
  }
  return entry.username;
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const username = getAuthenticatedUser(req);
  if (!username) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  (req as Request & { adminUser?: string }).adminUser = username;
  next();
}

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const record = loginAttempts.get(ip);
  if (!record) return { allowed: true, retryAfterSec: 0 };
  if (record.lockedUntil > Date.now()) {
    return { allowed: false, retryAfterSec: Math.ceil((record.lockedUntil - Date.now()) / 1000) };
  }
  if (record.lockedUntil > 0 && record.lockedUntil <= Date.now()) {
    loginAttempts.delete(ip);
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(ip: string) {
  const record = loginAttempts.get(ip) || { count: 0, lockedUntil: 0 };
  record.count += 1;
  if (record.count >= MAX_ATTEMPTS) {
    record.lockedUntil = Date.now() + LOCK_DURATION_MS;
  }
  loginAttempts.set(ip, record);
}

export function clearLoginFailures(ip: string) {
  loginAttempts.delete(ip);
}

export function verifyCredentials(username: string, password: string): boolean {
  const expectedUsername = getConfiguredUsername();
  if (username !== expectedUsername) return false;

  const envPassword = getEnvAdminPassword();
  if (envPassword) {
    const a = Buffer.from(password, 'utf-8');
    const b = Buffer.from(envPassword, 'utf-8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  const db = getDb();
  if (!db.adminUser) return false;
  return verifyPassword(password, db.adminUser.passwordHash, db.adminUser.salt);
}

export function claimFirstAdmin(username: string, password: string): { ok: boolean; error?: string } {
  if (getEnvAdminPassword()) {
    return { ok: false, error: 'Admin password is managed by server environment configuration.' };
  }
  const db = getDb();
  if (db.adminUser) {
    return { ok: false, error: 'Admin account has already been initialized.' };
  }
  const cleanUser = username.trim() || 'admin';
  if (password.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters.' };
  }
  const now = new Date().toISOString();
  const { hash, salt } = hashPassword(password);
  db.adminUser = {
    id: 'admin-1',
    username: cleanUser,
    passwordHash: hash,
    salt,
    createdAt: now,
    updatedAt: now,
  };
  addAuditLog(db, cleanUser, 'ADMIN_CLAIMED', 'ADMIN', 'admin-1', 'Initialized first-run administrator account.');
  saveDb(db);
  return { ok: true };
}

export function updateAdminPassword(username: string, currentPassword: string, newPassword: string): { ok: boolean; error?: string } {
  if (getEnvAdminPassword()) {
    return { ok: false, error: 'Password is locked by ADMIN_PASSWORD environment variable.' };
  }
  if (!verifyCredentials(username, currentPassword)) {
    return { ok: false, error: 'Current password is incorrect.' };
  }
  if (newPassword.length < 8) {
    return { ok: false, error: 'New password must be at least 8 characters.' };
  }
  const db = getDb();
  if (!db.adminUser) {
    return { ok: false, error: 'Admin record not found.' };
  }
  const { hash, salt } = hashPassword(newPassword);
  db.adminUser.passwordHash = hash;
  db.adminUser.salt = salt;
  db.adminUser.updatedAt = new Date().toISOString();
  addAuditLog(db, username, 'PASSWORD_CHANGED', 'ADMIN', db.adminUser.id, 'Administrator password updated.');
  saveDb(db);
  return { ok: true };
}
