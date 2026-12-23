const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const { getConfig, normalizeExecutionMode, assertLiveExternalAllowed, ROOT_DIR } = require('../lib/config');
const { verifyAdminAccess } = require('../lib/auth');
const { sanitize } = require('../lib/logger');
const { validateEventInput, recordEvent, listEvents } = require('../services/events');
const { checkDbHealth, closePool } = require('../lib/db');
const { server } = require('../frontend/server');

function httpRequest({ port, method = 'GET', path: reqPath = '/', headers = {}, body = undefined }) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined;
    const reqHeaders = { ...headers };
    if (payload !== undefined && !reqHeaders['Content-Type']) {
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }
    const req = http.request({ hostname: '127.0.0.1', port, method, path: reqPath, headers: reqHeaders }, (res) => {
      let raw = '';
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(raw); } catch { /* leave null */ }
        resolve({ statusCode: res.statusCode, raw, json });
      });
    });
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

test('config defaults to SIMULATION mode and blocks external paid API calls', () => {
  const prev = process.env.EXECUTION_MODE;
  delete process.env.EXECUTION_MODE;
  try {
    const cfg = getConfig();
    assert.equal(cfg.executionMode, 'SIMULATION');
    assert.equal(cfg.isSimulation, true);
    assert.equal(cfg.port, 3000);
    assert.equal(cfg.voiceStudioPort, 3001);
    assert.throws(() => assertLiveExternalAllowed('Sarvam TTS'), { code: 'SIMULATION_MODE_GUARD' });
    assert.equal(normalizeExecutionMode('live'), 'LIVE');
    assert.equal(normalizeExecutionMode('anything_else'), 'SIMULATION');
  } finally {
    if (prev !== undefined) process.env.EXECUTION_MODE = prev;
  }
});

test('auth guard allows requests when ADMIN_API_KEY unset and enforces when set', () => {
  assert.equal(verifyAdminAccess({ headers: {} }, '').allowed, true);
  assert.equal(verifyAdminAccess({ headers: {} }, 'secret-123').allowed, false);
  assert.equal(verifyAdminAccess({ headers: { 'x-admin-api-key': 'wrong' } }, 'secret-123').allowed, false);
  assert.equal(verifyAdminAccess({ headers: { 'x-admin-api-key': 'secret-123' } }, 'secret-123').allowed, true);
  assert.equal(verifyAdminAccess({ headers: { authorization: 'Bearer secret-123' } }, 'secret-123').allowed, true);
});

test('logger sanitize redacts sensitive credentials recursively', () => {
  const cleaned = sanitize({
    event: 'test',
    apiKey: 'sk-123',
    nested: { password: 'pw', authorization: 'Bearer abc', safe: 'ok' }
  });
  assert.equal(cleaned.apiKey, '[REDACTED]');
  assert.equal(cleaned.nested.password, '[REDACTED]');
  assert.equal(cleaned.nested.authorization, '[REDACTED]');
  assert.equal(cleaned.nested.safe, 'ok');
});

test('001_initial_schema.sql defines all 11 tables, events, RCA guard, and mode checks', () => {
  const sql = fs.readFileSync(path.join(ROOT_DIR, 'db/migrations/001_initial_schema.sql'), 'utf8');
  const requiredTables = [
    'campaigns', 'leads', 'agent_configurations', 'prompt_versions',
    'calls', 'call_events', 'conversation_transcripts', 'evaluation_results',
    'rca_reports', 'test_cases', 'test_executions'
  ];
  for (const tbl of requiredTables) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${tbl}`), `Missing table ${tbl}`);
  }
  const requiredEvents = [
    'lead_uploaded', 'lead_validated', 'call_initiated', 'call_connected', 'call_failed',
    'call_completed', 'conversation_evaluated', 'lead_qualified', 'site_visit_scheduled', 'follow_up_initiated'
  ];
  for (const ev of requiredEvents) {
    assert.ok(sql.includes(`'${ev}'`), `Missing event_type ${ev}`);
  }
  const rcaCategories = ['STT', 'TTS', 'LLM', 'PROMPT', 'WORKFLOW', 'API', 'CRM_SYNC', 'TELEPHONY', 'DATABASE'];
  for (const cat of rcaCategories) {
    assert.ok(sql.includes(`'${cat}'`), `Missing RCA category ${cat}`);
  }
  assert.ok(sql.includes('chk_rca_human_confirmation'), 'Missing RCA human confirmation constraint');
  assert.ok(sql.includes("execution_mode IN ('SIMULATION', 'LIVE')"), 'Missing execution_mode separation check');
});

test('events service validates inputs and separates SIMULATION vs LIVE in fallback buffer', async () => {
  const bad = validateEventInput({ event_type: 'invented_event' });
  assert.equal(bad.valid, false);

  const badUuid = validateEventInput({ event_type: 'lead_uploaded', lead_id: 'not-a-uuid' });
  assert.equal(badUuid.valid, false);

  const badCat = validateEventInput({ event_type: 'call_failed', error_category: 'ALIENS' });
  assert.equal(badCat.valid, false);

  const simSave = await recordEvent(
    { event_type: 'lead_uploaded', execution_mode: 'SIMULATION', payload: { synthetic: true } },
    { dbAvailable: false }
  );
  assert.equal(simSave.stored, 'MEMORY_FALLBACK');
  assert.equal(simSave.event.execution_mode, 'SIMULATION');

  const liveSave = await recordEvent(
    { event_type: 'call_failed', error_category: 'TELEPHONY', execution_mode: 'LIVE', payload: { synthetic: false } },
    { dbAvailable: false }
  );
  assert.equal(liveSave.event.execution_mode, 'LIVE');

  const simOnly = await listEvents({ executionMode: 'SIMULATION' }, { dbAvailable: false });
  assert.ok(simOnly.events.every(e => e.execution_mode === 'SIMULATION'));

  const liveOnly = await listEvents({ executionMode: 'LIVE' }, { dbAvailable: false });
  assert.ok(liveOnly.events.every(e => e.execution_mode === 'LIVE'));
});

test('frontend/server.js HTTP endpoints: health, events, invalid JSON 400, no leaked secrets', async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const health = await httpRequest({ port, path: '/api/health' });
    assert.equal(health.statusCode, 200);
    assert.equal(health.json.status, 'ok');
    assert.equal(health.json.executionMode, 'SIMULATION');
    assert.equal(health.json.sarvamKey, undefined);
    assert.equal(health.json.databaseUrl, undefined);
    assert.ok(health.json.memoryMB.rss > 0);

    const badJson = await httpRequest({ port, method: 'POST', path: '/api/events', body: '{not-valid-json' });
    assert.equal(badJson.statusCode, 400);

    const badEvent = await httpRequest({ port, method: 'POST', path: '/api/events', body: { event_type: 'bad_event' } });
    assert.equal(badEvent.statusCode, 400);

    const okEvent = await httpRequest({
      port,
      method: 'POST',
      path: '/api/events',
      body: { event_type: 'call_initiated', execution_mode: 'SIMULATION', payload: { test: true, _cleanup_marker: 'phase2_http_test' } }
    });
    assert.equal(okEvent.statusCode, 201);
    assert.equal(okEvent.json.event.execution_mode, 'SIMULATION');

    const listed = await httpRequest({ port, path: '/api/events?mode=SIMULATION' });
    assert.equal(listed.statusCode, 200);
    assert.ok(listed.json.events.length >= 1);

    // AUD-05: clean up synthetic test event if stored in PostgreSQL (explicit maintenance opt-in required by immutability trigger)
    if (okEvent.json.stored === 'POSTGRES' && okEvent.json.event.id) {
      const { getPool } = require('../lib/db');
      const client = await getPool().connect();
      try {
        await client.query('BEGIN');
        await client.query("SET LOCAL vayu.allow_event_cleanup = 'true'");
        await client.query('DELETE FROM call_events WHERE id = $1', [okEvent.json.event.id]);
        await client.query('COMMIT');
      } finally {
        client.release();
      }
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
    await closePool();
  }
});

test('live PostgreSQL migration & seed check (runs when DB is online)', async (t) => {
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error}); start Docker Desktop and run "docker compose up -d postgres" to execute live DB test.`);
    return;
  }
  const { runMigrations } = require('../db/migrate');
  const { runSeed } = require('../db/seed');
  await runMigrations();
  const counts = await runSeed();
  assert.ok(counts.campaigns >= 3);
  assert.ok(counts.leads >= 5);
  assert.ok(counts.calls >= 3);
  await closePool();
});
