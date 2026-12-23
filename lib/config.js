// Zero-dependency configuration loader
// Reads .env if present without overriding existing process.env values.
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.join(ROOT_DIR, '.env'));

function normalizeExecutionMode(raw) {
  const mode = String(raw || 'SIMULATION').trim().toUpperCase();
  return mode === 'LIVE' ? 'LIVE' : 'SIMULATION';
}

function getConfig() {
  const executionMode = normalizeExecutionMode(process.env.EXECUTION_MODE);
  const nodeEnv = String(process.env.NODE_ENV || 'development').trim().toLowerCase();
  const isProduction = nodeEnv === 'production';
  const rawOrigins = String(process.env.ALLOWED_ORIGINS || '').trim();
  const allowedOrigins = rawOrigins
    ? rawOrigins.split(',').map(s => s.trim()).filter(Boolean)
    : [];

  return {
    rootDir: ROOT_DIR,
    nodeEnv,
    isProduction,
    executionMode,
    isSimulation: executionMode === 'SIMULATION',
    isLive: executionMode === 'LIVE',
    port: Number(process.env.PORT || 3000),
    voiceStudioPort: Number(process.env.VOICE_STUDIO_PORT || 3001),
    adminApiKey: String(process.env.ADMIN_API_KEY || '').trim(),
    allowedOrigins,
    databaseUrl: process.env.DATABASE_URL || 'postgres://vayu_app:vayu_local_dev_password@localhost:5432/vayu_intelligence',
    n8nHost: process.env.N8N_HOST || 'http://localhost:5678'
  };
}

// AUD-01: Require strong ADMIN_API_KEY in production or LIVE mode
function validateSecurityConfig(cfg = getConfig()) {
  const errors = [];
  const requiresAuth = cfg.isProduction || cfg.isLive;
  if (requiresAuth) {
    if (!cfg.adminApiKey) {
      errors.push('ADMIN_API_KEY is required when NODE_ENV=production or EXECUTION_MODE=LIVE.');
    } else if (cfg.adminApiKey.length < 16) {
      errors.push('ADMIN_API_KEY must be at least 16 characters long in production/LIVE mode.');
    }
  }
  if (cfg.isProduction && cfg.allowedOrigins.length === 0) {
    errors.push('ALLOWED_ORIGINS must be explicitly configured when NODE_ENV=production (wildcard CORS is disabled).');
  }
  return { valid: errors.length === 0, errors };
}

// AUD-04: Configurable CORS origin checker (no unrestricted wildcard *)
function resolveCorsOrigin(originHeader, cfg = getConfig()) {
  if (!originHeader) return { allowed: true, allowOrigin: null };
  const origin = String(originHeader).trim();
  if (cfg.allowedOrigins.includes(origin)) {
    return { allowed: true, allowOrigin: origin };
  }
  if (!cfg.isProduction && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    return { allowed: true, allowOrigin: origin };
  }
  return { allowed: false, allowOrigin: null };
}

function assertLiveExternalAllowed(serviceName) {
  const cfg = getConfig();
  if (!cfg.isLive) {
    const err = new Error(
      `External call to "${serviceName}" blocked: EXECUTION_MODE is ${cfg.executionMode}. Set EXECUTION_MODE=LIVE to allow paid external API calls.`
    );
    err.code = 'SIMULATION_MODE_GUARD';
    err.statusCode = 403;
    throw err;
  }
}

module.exports = {
  getConfig,
  normalizeExecutionMode,
  validateSecurityConfig,
  resolveCorsOrigin,
  assertLiveExternalAllowed,
  ROOT_DIR
};
