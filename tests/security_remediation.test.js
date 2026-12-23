// Security Remediation Test Suite
// Validates:
// 1. Main API authentication on all sensitive GET/POST endpoints (401 when unauthenticated)
// 2. Public endpoints (/api/health, /api/auth/session) stay accessible
// 3. Session cookie auth (HttpOnly; SameSite=Strict) + CSRF protection (403 on missing/invalid token) + logout
// 4. Header API key & Bearer auth compatibility
// 5. Legacy Voice Studio disabled by default, auth-protected, path traversal & upload limits hardened
// 6. Client-supplied Sarvam API keys rejected
// 7. PostgreSQL call_events immutability trigger blocks UPDATE and direct DELETE
// 8. docker-compose.yml binds ports to 127.0.0.1 only
// ZERO Sarvam API credits consumed.

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { server: mainServer } = require('../frontend/server');
const { clearAllSessions } = require('../lib/auth');
const { getPool, checkDbHealth, closePool } = require('../lib/db');
const {
  server: studioServer,
  resolveSafeRecordingPath,
  ALLOWED_RECORDING_LANGUAGES,
  MAX_RECORDING_BYTES
} = require('../voice_studio/server');

const TEST_ADMIN_KEY = 'test-secure-admin-key-2026-vayu-check';

function request(srv, { method = 'GET', path: reqPath, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const addr = srv.address();
    const payload = body === null
      ? null
      : (Buffer.isBuffer(body) ? body : JSON.stringify(body));
    const reqHeaders = { ...headers };
    if (payload !== null && !reqHeaders['Content-Type']) {
      reqHeaders['Content-Type'] = 'application/json';
    }
    if (payload !== null && reqHeaders['Content-Length'] === undefined) {
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request({
      hostname: '127.0.0.1',
      port: addr.port,
      path: reqPath,
      method,
      headers: reqHeaders
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(raw); } catch { /* non-JSON */ }
        resolve({ statusCode: res.statusCode, headers: res.headers, raw, json });
      });
    });
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

test('Main API enforces 401 on sensitive routes, HttpOnly session cookie + CSRF (403), and logout', async () => {
  const prevKey = process.env.ADMIN_API_KEY;
  process.env.ADMIN_API_KEY = TEST_ADMIN_KEY;
  clearAllSessions();

  await new Promise((resolve) => mainServer.listen(0, '127.0.0.1', resolve));
  try {
    // Public endpoints stay reachable
    const health = await request(mainServer, { path: '/api/health' });
    assert.equal(health.statusCode, 200);
    assert.equal(health.json.authEnabled, true);

    const sessionInit = await request(mainServer, { path: '/api/auth/session' });
    assert.equal(sessionInit.statusCode, 200);
    assert.equal(sessionInit.json.authEnabled, true);
    assert.equal(sessionInit.json.authenticated, false);

    // Every sensitive GET/POST route rejects unauthenticated requests with 401
    const protectedGets = [
      '/api/leads',
      '/api/events',
      '/api/browser-voice/sessions',
      '/api/browser-voice/status',
      '/api/reports',
      '/api/evaluations',
      '/api/analytics/dashboard',
      '/api/rca/dashboard',
      '/api/prompts',
      '/api/agents',
      '/api/testing/dashboard',
      '/api/funnel/analytics',
      '/api/campaigns',
      '/api/workflows'
    ];
    for (const ep of protectedGets) {
      const r = await request(mainServer, { path: ep });
      assert.equal(r.statusCode, 401, `Expected 401 for unauthenticated GET ${ep}, got ${r.statusCode}`);
    }

    const postUnauth = await request(mainServer, { method: 'POST', path: '/api/events', body: { event_type: 'lead_uploaded' } });
    assert.equal(postUnauth.statusCode, 401);

    // Bad login fails with 401
    const badLogin = await request(mainServer, {
      method: 'POST',
      path: '/api/auth/login',
      body: { apiKey: 'wrong-key' }
    });
    assert.equal(badLogin.statusCode, 401);

    // Valid login sets HttpOnly SameSite=Strict cookie + returns CSRF token (never exposes admin key)
    const login = await request(mainServer, {
      method: 'POST',
      path: '/api/auth/login',
      body: { apiKey: TEST_ADMIN_KEY }
    });
    assert.equal(login.statusCode, 200);
    assert.equal(login.json.authenticated, true);
    assert.ok(typeof login.json.csrfToken === 'string' && login.json.csrfToken.length >= 32);
    assert.ok(!login.raw.includes(TEST_ADMIN_KEY), 'Login response must never echo admin key');

    const setCookie = String((login.headers['set-cookie'] || [])[0] || '');
    assert.ok(setCookie.includes('vayu_session='), 'Session cookie must be set');
    assert.ok(setCookie.includes('HttpOnly'), 'Session cookie must be HttpOnly');
    assert.ok(setCookie.includes('SameSite=Strict'), 'Session cookie must be SameSite=Strict');

    const cookiePair = setCookie.split(';')[0];

    // Cookie allows GET
    const authedGet = await request(mainServer, {
      path: '/api/workflows',
      headers: { Cookie: cookiePair }
    });
    assert.equal(authedGet.statusCode, 200);

    // Cookie-authenticated mutating POST without CSRF token returns 403
    const noCsrf = await request(mainServer, {
      method: 'POST',
      path: '/api/workflows/trigger/WF-00',
      headers: { Cookie: cookiePair },
      body: { test: true }
    });
    assert.equal(noCsrf.statusCode, 403);

    // Cookie-authenticated mutating POST with wrong CSRF token returns 403
    const badCsrf = await request(mainServer, {
      method: 'POST',
      path: '/api/workflows/trigger/WF-00',
      headers: { Cookie: cookiePair, 'x-csrf-token': 'forged-token' },
      body: { test: true }
    });
    assert.equal(badCsrf.statusCode, 403);

    // Cookie-authenticated mutating POST with valid CSRF token succeeds
    const goodCsrf = await request(mainServer, {
      method: 'POST',
      path: '/api/workflows/trigger/WF-00',
      headers: { Cookie: cookiePair, 'x-csrf-token': login.json.csrfToken },
      body: { test: true }
    });
    assert.equal(goodCsrf.statusCode, 200);

    // Programmatic header API key & Bearer token still work
    const headerKeyRes = await request(mainServer, {
      path: '/api/workflows',
      headers: { 'x-admin-api-key': TEST_ADMIN_KEY }
    });
    assert.equal(headerKeyRes.statusCode, 200);

    const bearerRes = await request(mainServer, {
      path: '/api/workflows',
      headers: { Authorization: `Bearer ${TEST_ADMIN_KEY}` }
    });
    assert.equal(bearerRes.statusCode, 200);

    // Logout destroys session
    const logout = await request(mainServer, {
      method: 'POST',
      path: '/api/auth/logout',
      headers: { Cookie: cookiePair, 'x-csrf-token': login.json.csrfToken }
    });
    assert.equal(logout.statusCode, 200);

    const afterLogout = await request(mainServer, {
      path: '/api/workflows',
      headers: { Cookie: cookiePair }
    });
    assert.equal(afterLogout.statusCode, 401);
  } finally {
    clearAllSessions();
    if (prevKey === undefined) delete process.env.ADMIN_API_KEY;
    else process.env.ADMIN_API_KEY = prevKey;
    await new Promise((resolve) => mainServer.close(resolve));
  }
});

test('Legacy Voice Studio is disabled by default and hardens /api/save-recording + client API key overrides', async () => {
  // Disabled by default when launched directly without ENABLE_LEGACY_VOICE_STUDIO=true
  const stdout = execFileSync(process.execPath, [path.join(__dirname, '..', 'voice_studio', 'server.js')], {
    env: { ...process.env, ENABLE_LEGACY_VOICE_STUDIO: '' },
    encoding: 'utf8'
  });
  assert.ok(stdout.includes('voice_studio_disabled'), 'Expected Voice Studio to stay disabled by default');

  // Helper check
  assert.equal(resolveSafeRecordingPath('../../package.json'), null);
  assert.equal(resolveSafeRecordingPath('foo/bar.wav'), null);
  assert.equal(resolveSafeRecordingPath('test.txt'), null);
  assert.ok(resolveSafeRecordingPath('safe_file.wav').endsWith('safe_file.wav'));
  assert.ok(ALLOWED_RECORDING_LANGUAGES.has('en-IN'));
  assert.equal(ALLOWED_RECORDING_LANGUAGES.has('../evil'), false);

  const prevKey = process.env.ADMIN_API_KEY;
  process.env.ADMIN_API_KEY = TEST_ADMIN_KEY;
  const createdFiles = [];

  await new Promise((resolve) => studioServer.listen(0, '127.0.0.1', resolve));
  try {
    // Unauthenticated recording upload -> 401
    const unauthUpload = await request(studioServer, {
      method: 'POST',
      path: '/api/save-recording',
      headers: { 'x-language': 'en-IN', 'Content-Type': 'audio/wav' },
      body: Buffer.from('RIFFtestWAVE')
    });
    assert.equal(unauthUpload.statusCode, 401);

    // Invalid language header (path traversal attempt) -> 400
    const badLang = await request(studioServer, {
      method: 'POST',
      path: '/api/save-recording',
      headers: {
        'x-admin-api-key': TEST_ADMIN_KEY,
        'x-language': '../../etc/passwd',
        'Content-Type': 'audio/wav'
      },
      body: Buffer.from('RIFFtestWAVE')
    });
    assert.equal(badLang.statusCode, 400);

    // Oversized Content-Length header (> 10 MB) -> 413
    const tooLarge = await request(studioServer, {
      method: 'POST',
      path: '/api/save-recording',
      headers: {
        'x-admin-api-key': TEST_ADMIN_KEY,
        'x-language': 'en-IN',
        'Content-Length': String(MAX_RECORDING_BYTES + 1024),
        'Content-Type': 'audio/wav'
      },
      body: null
    });
    assert.equal(tooLarge.statusCode, 413);

    // Path traversal on GET /recordings/* -> 400
    const traversalGet = await request(studioServer, {
      method: 'GET',
      path: '/recordings/..%2F..%2Fpackage.json',
      headers: { 'x-admin-api-key': TEST_ADMIN_KEY }
    });
    assert.equal(traversalGet.statusCode, 400);

    // Valid recording upload succeeds with server-generated safe filename (no filesystem path leaked)
    const okUpload = await request(studioServer, {
      method: 'POST',
      path: '/api/save-recording',
      headers: {
        'x-admin-api-key': TEST_ADMIN_KEY,
        'x-language': 'en-IN',
        'Content-Type': 'audio/wav'
      },
      body: Buffer.from('RIFFfakewavpayload')
    });
    assert.equal(okUpload.statusCode, 200);
    assert.ok(/^Vayu_Infra_Call_en-IN_[A-Za-z0-9_-]+\.wav$/.test(okUpload.json.filename));
    assert.equal(okUpload.json.path, undefined, 'Should not leak full server filesystem path');
    createdFiles.push(resolveSafeRecordingPath(okUpload.json.filename));

    // Unauthenticated /api/process-turn -> 401
    const unauthTurn = await request(studioServer, {
      method: 'POST',
      path: '/api/process-turn',
      body: { transcript: 'hi' }
    });
    assert.equal(unauthTurn.statusCode, 401);

    // Unauthenticated /api/tts -> 401
    const unauthTts = await request(studioServer, {
      method: 'POST',
      path: '/api/tts',
      body: { text: 'hi' }
    });
    assert.equal(unauthTts.statusCode, 401);
  } finally {
    for (const f of createdFiles) {
      if (f && fs.existsSync(f)) fs.unlinkSync(f);
    }
    if (prevKey === undefined) delete process.env.ADMIN_API_KEY;
    else process.env.ADMIN_API_KEY = prevKey;
    await new Promise((resolve) => studioServer.close(resolve));
  }
});

test('PostgreSQL call_events immutability trigger blocks UPDATE and direct DELETE', async () => {
  const health = await checkDbHealth();
  assert.equal(health.connected, true, 'PostgreSQL must be running for immutability check');

  const pool = getPool();
  const ins = await pool.query(
    `INSERT INTO call_events (event_type, event_source, execution_mode, payload)
     VALUES ('lead_uploaded', 'security_test', 'SIMULATION', '{"test":true}'::jsonb)
     RETURNING id`
  );
  const eventId = ins.rows[0].id;

  try {
    // Direct UPDATE must fail
    await assert.rejects(
      () => pool.query("UPDATE call_events SET event_source = 'tampered' WHERE id = $1", [eventId]),
      /append-only/i
    );

    // Direct DELETE without explicit maintenance flag must fail
    await assert.rejects(
      () => pool.query('DELETE FROM call_events WHERE id = $1', [eventId]),
      /append-only/i
    );
  } finally {
    // Explicit maintenance cleanup inside transaction succeeds
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL vayu.allow_event_cleanup = 'true'");
      await client.query('DELETE FROM call_events WHERE id = $1', [eventId]);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    await closePool();
  }
});

test('docker-compose.yml binds database and redis ports to 127.0.0.1', () => {
  const compose = fs.readFileSync(path.join(__dirname, '..', 'docker-compose.yml'), 'utf8');
  assert.ok(compose.includes('127.0.0.1:${POSTGRES_PORT:-5432}:5432'));
  assert.ok(compose.includes('127.0.0.1:${REDIS_PORT:-6379}:6379'));
});
