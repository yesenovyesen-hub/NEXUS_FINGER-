import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { Role, User } from '../types.js';
import type { NexusStore } from '../db/store.js';

const developmentSecret = crypto.randomBytes(48).toString('hex');
function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production' && (!secret || secret.length < 32 || secret.startsWith('dev-') || secret.startsWith('replace-'))) throw new Error('Set a random production JWT_SECRET (at least 32 characters)');
  return secret || developmentSecret;
}
export function validateAuthConfiguration() { jwtSecret(); }

export interface AuthPayload {
  sub: string;
  email: string;
  name: string;
  role: Role;
  iat: number;
  exp: number;
}

export interface AuthenticatedRequest extends Request<Record<string, string>> {
  user?: User;
  authPayload?: AuthPayload;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(base64, 'base64').toString('utf8');
}

export function signToken(user: User, ttlSeconds = 60 * 60 * 24 * 7): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload: AuthPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.globalRole,
    iat: now,
    exp: now + ttlSeconds,
  };
  const payloadEnc = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto
    .createHmac('sha256', jwtSecret())
    .update(`${header}.${payloadEnc}`)
    .digest();
  return `${header}.${payloadEnc}.${base64UrlEncode(signature)}`;
}

export function verifyToken(token: string): AuthPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, payloadEnc, sigEnc] = parts;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', jwtSecret()).update(`${header}.${payloadEnc}`).digest()
    );
    const a = Buffer.from(sigEnc);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const payload = JSON.parse(base64UrlDecode(payloadEnc)) as AuthPayload;
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function createAuthMiddleware(store: NexusStore) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
    const rawToken = header?.startsWith('Bearer ') ? header.slice(7).trim() : queryToken;

    if (!rawToken) {
      res.status(401).json({ error: 'Требуется авторизация.' });
      return;
    }
    const payload = verifyToken(rawToken);
    if (!payload) {
      res.status(401).json({ error: 'Сессия недействительна или истекла.' });
      return;
    }
    const user = store.getUserById(payload.sub);
    if (!user) {
      res.status(401).json({ error: 'Пользователь не найден.' });
      return;
    }
    req.user = user;
    req.authPayload = payload;
    next();
  };
}

export function getOrgRole(store: NexusStore, userId: string, organizationId: string): Role | null {
  const membership = store.getMembership(organizationId, userId);
  return membership ? membership.role : null;
}

export function hasRoleAtLeast(role: Role | null, allowed: Role[]): boolean {
  if (!role) return false;
  return allowed.includes(role);
}
