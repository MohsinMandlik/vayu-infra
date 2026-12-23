// Admin authentication guard supporting:
// 1. Header API key (x-admin-api-key or Authorization: Bearer <token>) for programmatic/test clients
// 2. Server-side opaque session cookie (HttpOnly; SameSite=Strict; Secure in prod/HTTPS) + CSRF token for browser UI
// Uses crypto.timingSafeEqual for secret comparisons. Never exposes ADMIN_API_KEY to clients.
const crypto = require('crypto');
const { getConfig } = require('./config');

const SESSION_COOKIE_NAME = 'vayu_session';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const MAX_SESSIONS = 200;

// In-memory session store: sessionId -> { csrfToken, createdAt, expiresAt }
const sessions = new Map();

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function pruneExpiredSessions(now = Date.now()) {
  for (const [id, sess] of sessions.entries()) {
    if (sess.expiresAt <= now) sessions.delete(id);
  }
}

function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader) return result;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isHttpsRequest(req) {
  if (!req) return false;
  if (req.socket && req.socket.encrypted) return true;
  const proto = String(req.headers && req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function createSession() {
  pruneExpiredSessions();
  if (sessions.size >= MAX_SESSIONS) {
    // Evict oldest session to bound memory
    const oldestKey = sessions.keys().next().value;
    if (oldestKey) sessions.delete(oldestKey);
  }
  const sessionId = crypto.randomBytes(32).toString('hex');
  const csrfToken = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const record = { csrfToken, createdAt: now, expiresAt: now + SESSION_TTL_MS };
  sessions.set(sessionId, record);
  return { sessionId, csrfToken, expiresAt: record.expiresAt };
}

function getSessionFromRequest(req) {
  if (!req || !req.headers) return null;
  const cookies = parseCookies(req.headers.cookie);
  const sessionId = cookies[SESSION_COOKIE_NAME];
  if (!sessionId) return null;
  const sess = sessions.get(sessionId);
  if (!sess) return null;
  if (sess.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return { sessionId, ...sess };
}

function destroySessionFromRequest(req) {
  const sess = getSessionFromRequest(req);
  if (sess) {
    sessions.delete(sess.sessionId);
    return true;
  }
  return false;
}

function clearAllSessions() {
  sessions.clear();
}

function buildSessionCookie(sessionId, req) {
  const cfg = getConfig();
  const secure = cfg.isProduction || isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionId)}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function buildClearSessionCookie(req) {
  const cfg = getConfig();
  const secure = cfg.isProduction || isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    'Max-Age=0'
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function extractRequestKey(req) {
  const headerKey = req.headers && req.headers['x-admin-api-key'];
  if (headerKey) return String(headerKey).trim();
  const auth = req.headers && req.headers['authorization'];
  if (auth && String(auth).startsWith('Bearer ')) {
    return String(auth).slice(7).trim();
  }
  return '';
}

function isMutatingMethod(method) {
  const m = String(method || 'GET').toUpperCase();
  return m === 'POST' || m === 'PUT' || m === 'DELETE' || m === 'PATCH';
}

function verifyAdminKeyValue(providedKey, explicitKey = undefined) {
  const configuredKey = explicitKey !== undefined ? String(explicitKey).trim() : getConfig().adminApiKey;
  if (!configuredKey) return { valid: false, authEnabled: false };
  const provided = String(providedKey || '').trim();
  if (!provided) return { valid: false, authEnabled: true };
  return { valid: safeEqual(provided, configuredKey), authEnabled: true };
}

function verifyAdminAccess(req, explicitKey = undefined) {
  const configuredKey = explicitKey !== undefined ? String(explicitKey).trim() : getConfig().adminApiKey;
  if (!configuredKey) {
    return { allowed: true, authEnabled: false, method: 'none' };
  }

  // 1. Header API key (no CSRF required — browsers never auto-attach custom headers cross-site)
  const provided = extractRequestKey(req);
  if (provided) {
    if (!safeEqual(provided, configuredKey)) {
      return { allowed: false, authEnabled: true, statusCode: 401, reason: 'Invalid admin API key' };
    }
    return { allowed: true, authEnabled: true, method: 'api_key' };
  }

  // 2. Server-side HttpOnly session cookie (+ CSRF header on state-changing requests)
  const sess = getSessionFromRequest(req);
  if (sess) {
    if (isMutatingMethod(req.method)) {
      const csrfHeader = req.headers && req.headers['x-csrf-token'];
      if (!csrfHeader || !safeEqual(csrfHeader, sess.csrfToken)) {
        return {
          allowed: false,
          authEnabled: true,
          statusCode: 403,
          reason: 'Invalid or missing CSRF token'
        };
      }
    }
    return { allowed: true, authEnabled: true, method: 'session', session: sess };
  }

  return {
    allowed: false,
    authEnabled: true,
    statusCode: 401,
    reason: 'Authentication required. Sign in via /api/auth/login or provide x-admin-api-key / Bearer token.'
  };
}

module.exports = {
  SESSION_COOKIE_NAME,
  verifyAdminAccess,
  verifyAdminKeyValue,
  extractRequestKey,
  createSession,
  getSessionFromRequest,
  destroySessionFromRequest,
  clearAllSessions,
  buildSessionCookie,
  buildClearSessionCookie,
  parseCookies,
  safeEqual
};
