// Remediation Verification Tests (AUD-01 through AUD-06)
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { validateSecurityConfig, resolveCorsOrigin, ROOT_DIR } = require('../lib/config');
const { requestWithRetry } = require('../lib/http_retry');
const { evaluateCallById } = require('../services/evaluator');
const { checkDbHealth, closePool, getPool } = require('../lib/db');
const { server } = require('../frontend/server');

test('AUD-01: validateSecurityConfig enforces strong ADMIN_API_KEY & ALLOWED_ORIGINS in production/LIVE', () => {
  const devCfg = { isProduction: false, isLive: false, adminApiKey: '', allowedOrigins: [] };
  assert.equal(validateSecurityConfig(devCfg).valid, true);

  const prodMissing = { isProduction: true, isLive: false, adminApiKey: '', allowedOrigins: [] };
  const res1 = validateSecurityConfig(prodMissing);
  assert.equal(res1.valid, false);
  assert.equal(res1.errors.length, 2);

  const weakKey = { isProduction: true, isLive: false, adminApiKey: 'short', allowedOrigins: ['https://app.example.com'] };
  assert.equal(validateSecurityConfig(weakKey).valid, false);

  const liveNoKey = { isProduction: false, isLive: true, adminApiKey: '', allowedOrigins: [] };
  assert.equal(validateSecurityConfig(liveNoKey).valid, false);

  const validProd = { isProduction: true, isLive: true, adminApiKey: 'a-very-strong-admin-key-1234', allowedOrigins: ['https://app.example.com'] };
  assert.equal(validateSecurityConfig(validProd).valid, true);
});

test('AUD-02: requestWithRetry retries transient 503 with backoff and never retries 400', async () => {
  let hits = 0;
  const mockSrv = http.createServer((req, res) => {
    hits++;
    if (req.url === '/flaky' && hits < 3) {
      res.writeHead(503);
      return res.end('temporary');
    }
    if (req.url === '/bad') {
      res.writeHead(400);
      return res.end('bad request');
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise(r => mockSrv.listen(0, '127.0.0.1', r));
  const { port } = mockSrv.address();

  try {
    const okRes = await requestWithRetry(
      { protocol: 'http:', hostname: '127.0.0.1', port, path: '/flaky', method: 'GET' },
      { maxRetries: 2, baseDelayMs: 20, timeoutMs: 2000, serviceName: 'mock_flaky' }
    );
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.attempts, 3);

    hits = 0;
    await assert.rejects(
      requestWithRetry(
        { protocol: 'http:', hostname: '127.0.0.1', port, path: '/bad', method: 'GET' },
        { maxRetries: 2, baseDelayMs: 10, timeoutMs: 2000, serviceName: 'mock_bad' }
      ),
      { statusCode: 400 }
    );
    assert.equal(hits, 1, '400 Bad Request must NOT be retried');
  } finally {
    await new Promise(r => mockSrv.close(r));
  }
});

test('AUD-03: empty voice_studio/public/index.html placeholder is removed', () => {
  assert.equal(fs.existsSync(path.join(ROOT_DIR, 'voice_studio/public/index.html')), false);
  assert.equal(fs.existsSync(path.join(ROOT_DIR, 'voice_studio/server.js')), true);
});

test('AUD-04: CORS allows localhost in dev, configured origins in prod, and denies unauthorized origins', async () => {
  const devCfg = { isProduction: false, allowedOrigins: ['https://trusted.example.com'] };
  assert.equal(resolveCorsOrigin('http://localhost:3000', devCfg).allowed, true);
  assert.equal(resolveCorsOrigin('https://trusted.example.com', devCfg).allowed, true);
  assert.equal(resolveCorsOrigin('https://evil.example.com', devCfg).allowed, false);

  const prodCfg = { isProduction: true, allowedOrigins: ['https://trusted.example.com'] };
  assert.equal(resolveCorsOrigin('http://localhost:3000', prodCfg).allowed, false);
  assert.equal(resolveCorsOrigin('https://trusted.example.com', prodCfg).allowed, true);

  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    const denied = await new Promise((resolve, reject) => {
      http.get({ hostname: '127.0.0.1', port, path: '/api/health', headers: { Origin: 'https://evil.example.com' } }, (res) => {
        let raw = '';
        res.on('data', c => { raw += c; });
        res.on('end', () => resolve({ statusCode: res.statusCode, headers: res.headers, raw }));
      }).on('error', reject);
    });
    assert.equal(denied.statusCode, 403);
    assert.notEqual(denied.headers['access-control-allow-origin'], '*');
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('AUD-06: use_llm=true in LIVE mode returns explicit 501 instead of silent deterministic fallback', async (t) => {
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }
  const prevMode = process.env.EXECUTION_MODE;
  process.env.EXECUTION_MODE = 'LIVE';
  try {
    const res = await getPool().query(`SELECT id FROM calls LIMIT 1`);
    await assert.rejects(
      evaluateCallById(res.rows[0].id, { useLlm: true }),
      { code: 'LLM_EVALUATOR_NOT_IMPLEMENTED', statusCode: 501 }
    );
  } finally {
    if (prevMode === undefined) delete process.env.EXECUTION_MODE;
    else process.env.EXECUTION_MODE = prevMode;
    await closePool();
  }
});
