import crypto from 'node:crypto';
import { HttpError, httpErrors } from './errors.js';

// ---------- passwords ----------

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored ?? '').split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(String(password ?? ''), Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// ---------- tokens (JWT, HS256) ----------

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const sign = (data, secret) => crypto.createHmac('sha256', secret).update(data).digest('base64url');

export function createToken(claims, secret, ttlMinutes) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const payload = { ...claims, iat: issuedAt, exp: issuedAt + Math.round(ttlMinutes * 60) };
  const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}`;
  return { token: `${unsigned}.${sign(unsigned, secret)}`, expiresAt: new Date(payload.exp * 1000).toISOString() };
}

export function readToken(token, secret) {
  const parts = String(token).split('.');
  if (parts.length !== 3) return { error: 'invalid' };
  const [header, payload, signature] = parts;
  const expected = Buffer.from(sign(`${header}.${payload}`, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return { error: 'invalid' };
  let claims;
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return { error: 'invalid' };
  }
  if (typeof claims.exp !== 'number') return { error: 'invalid' };
  if (claims.exp * 1000 <= Date.now()) return { error: 'expired', claims };
  return { claims };
}

// ---------- middleware ----------

/**
 * publicPaths: routes that ignore any Authorization header (login, register), so a stale token
 * left in the browser never blocks logging in again.
 */
export function createAuth({ secret, ttlMinutes, users, toUserView, isActive = () => true, publicPaths = [] }) {
  function issueSession(user) {
    const { token, expiresAt } = createToken({ sub: String(user.id), role: user.role, name: user.name }, secret, ttlMinutes);
    return { accessToken: token, tokenType: 'Bearer', expiresAt, user: toUserView(user) };
  }

  function identify(req, res, next) {
    req.user = null;
    const header = req.get('authorization');
    if (!header || publicPaths.includes(req.path)) return next();

    const [scheme, token] = header.trim().split(/\s+/);
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      throw new HttpError(401, 'INVALID_TOKEN', 'The Authorization header must look like "Bearer <token>".');
    }
    const result = readToken(token, secret);
    if (result.error === 'expired') {
      throw new HttpError(401, 'TOKEN_EXPIRED', 'Your session has expired. Please log in again.');
    }
    const user = result.error ? undefined : users.get(result.claims.sub);
    if (!user) throw new HttpError(401, 'INVALID_TOKEN', 'Your session is not valid. Please log in again.');
    if (!isActive(user)) {
      throw new HttpError(401, 'ACCOUNT_DEACTIVATED', 'Your account has been deactivated. Contact your administrator.');
    }
    req.user = user;
    next();
  }

  function requireAuth(req, res, next) {
    if (!req.user) throw httpErrors.unauthenticated();
    next();
  }

  function requireRole(...roles) {
    const who = roles.map((role) => `${role}s`).join(' and ');
    return (req, res, next) => {
      if (!req.user) throw httpErrors.unauthenticated();
      if (!roles.includes(req.user.role)) throw httpErrors.forbidden(`Only ${who} can do this.`);
      next();
    };
  }

  return { issueSession, identify, requireAuth, requireRole };
}
