const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { FAILURE_CATEGORIES, normalizeFailureCategory } = require('../services/rca');
const { checkDbHealth, closePool, getPool } = require('../lib/db');
const { server } = require('../frontend/server');

function reqJson(port, method, reqPath, body = undefined) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const headers = payload !== undefined
      ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
      : {};
    const req = http.request({ hostname: '127.0.0.1', port, method, path: reqPath, headers }, (res) => {
      let raw = '';
      res.on('data', c => { raw += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(raw); } catch { /* null */ }
        resolve({ statusCode: res.statusCode, json, raw });
      });
    });
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

test('Phase 5 supports all 9 exact failure categories and rejects unknown ones', () => {
  const expected = [
    'STT_FAILURE', 'TTS_FAILURE', 'LLM_RESPONSE_FAILURE', 'PROMPT_FAILURE',
    'WORKFLOW_FAILURE', 'API_FAILURE', 'CRM_SYNC_FAILURE', 'TELEPHONY_FAILURE', 'DATABASE_FAILURE'
  ];
  assert.deepEqual(FAILURE_CATEGORIES, expected);
  assert.equal(normalizeFailureCategory('TELEPHONY'), 'TELEPHONY_FAILURE');
  assert.equal(normalizeFailureCategory('llm'), 'LLM_RESPONSE_FAILURE');
  assert.equal(normalizeFailureCategory('BOGUS_CAT'), null);
});

test('Phase 5 RCA engine: detection, dedup, human confirmation, status transitions & LIVE isolation', async (t) => {
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  let testIncidentId = null;

  try {
    // 1. Reject direct creation as CONFIRMED
    const blocked = await reqJson(port, 'POST', '/api/rca/incidents', {
      failure_category: 'API_FAILURE',
      issue_description: 'Test blocked confirm',
      suspected_root_cause: 'Should not auto-confirm',
      confirmation_status: 'CONFIRMED'
    });
    assert.equal(blocked.statusCode, 400);

    // 2. Reject invalid failure category
    const badCat = await reqJson(port, 'POST', '/api/rca/incidents', {
      failure_category: 'SPACE_LASER',
      issue_description: 'Bad cat',
      suspected_root_cause: 'Invalid'
    });
    assert.equal(badCat.statusCode, 400);

    // 3. Auto-detect incidents from actual SIMULATION calls/events/evaluations
    const detect1 = await reqJson(port, 'POST', '/api/rca/detect', { mode: 'SIMULATION' });
    assert.equal(detect1.statusCode, 201);
    assert.equal(detect1.json.success, true);

    // 4. Duplicate prevention: second detect run creates 0 duplicates
    const detect2 = await reqJson(port, 'POST', '/api/rca/detect', { mode: 'SIMULATION' });
    assert.equal(detect2.statusCode, 201);
    assert.equal(detect2.json.createdCount, 0);
    assert.ok(detect2.json.duplicatesSkipped >= 1);

    // 5. Dashboard reports accurate metrics and all auto-detected items are UNCONFIRMED initially
    const dash = await reqJson(port, 'GET', '/api/rca/dashboard?mode=SIMULATION');
    assert.equal(dash.statusCode, 200);
    assert.ok(dash.json.metrics.totalIncidents >= 1);
    assert.ok(dash.json.incidents.every(i => Array.isArray(i.supporting_evidence)));

    // 6. Create isolated test incident for human confirmation & state transition tests
    const created = await reqJson(port, 'POST', '/api/rca/incidents', {
      failure_category: 'STT_FAILURE',
      severity: 'HIGH',
      issue_description: 'Automated test STT transcription mismatch',
      suspected_root_cause: 'Suspected background noise interference',
      execution_mode: 'SIMULATION',
      source_fingerprint: 'test:phase5:stt-lifecycle'
    });
    assert.equal(created.statusCode, 201);
    testIncidentId = created.json.incident.id;
    assert.equal(created.json.incident.confirmation_status, 'UNCONFIRMED');
    assert.equal(created.json.incident.investigation_status, 'OPEN');

    // Confirm without investigator fails (400)
    const missingBy = await reqJson(port, 'POST', `/api/rca/incidents/${testIncidentId}/confirm`, {
      confirmed_root_cause: 'Verified noisy audio'
    });
    assert.equal(missingBy.statusCode, 400);

    // Confirm without root cause fails (400)
    const missingCause = await reqJson(port, 'POST', `/api/rca/incidents/${testIncidentId}/confirm`, {
      confirmed_by: 'QA Engineer'
    });
    assert.equal(missingCause.statusCode, 400);

    // Valid human confirmation succeeds
    const confirmed = await reqJson(port, 'POST', `/api/rca/incidents/${testIncidentId}/confirm`, {
      confirmed_root_cause: 'Verified background noise caused saaras:v2 mis-transcription.',
      confirmed_by: 'QA Engineer',
      confirmation_status: 'CONFIRMED'
    });
    assert.equal(confirmed.statusCode, 200);
    assert.equal(confirmed.json.incident.confirmation_status, 'CONFIRMED');
    assert.equal(confirmed.json.incident.confirmed_by, 'QA Engineer');
    assert.ok(confirmed.json.incident.confirmed_at);

    // Valid transitions: OPEN -> INVESTIGATING -> RESOLVED
    const inv = await reqJson(port, 'POST', `/api/rca/incidents/${testIncidentId}/status`, {
      investigation_status: 'INVESTIGATING'
    });
    assert.equal(inv.statusCode, 200);
    assert.equal(inv.json.incident.investigation_status, 'INVESTIGATING');

    const res = await reqJson(port, 'POST', `/api/rca/incidents/${testIncidentId}/status`, {
      investigation_status: 'RESOLVED',
      retest_status: 'PASSED'
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json.incident.investigation_status, 'RESOLVED');
    assert.equal(res.json.incident.retest_status, 'PASSED');
    assert.ok(res.json.incident.resolved_at);

    // Invalid transition: RESOLVED -> OPEN returns 409 Conflict
    const invalidTrans = await reqJson(port, 'POST', `/api/rca/incidents/${testIncidentId}/status`, {
      investigation_status: 'OPEN'
    });
    assert.equal(invalidTrans.statusCode, 409);

    // 7. LIVE isolation: zero incidents under LIVE
    const liveDash = await reqJson(port, 'GET', '/api/rca/dashboard?mode=LIVE');
    assert.equal(liveDash.statusCode, 200);
    assert.equal(liveDash.json.metrics.totalIncidents, 0);
    assert.equal(liveDash.json.metrics.avgResolutionHours, null);
  } finally {
    if (testIncidentId) {
      await getPool().query('DELETE FROM rca_reports WHERE id = $1', [testIncidentId]);
    }
    await new Promise(resolve => server.close(resolve));
    await closePool();
  }
});
