const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { TEST_CATEGORIES } = require('../services/testing');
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

test('Phase 7 defines all 15 required test categories', () => {
  assert.equal(TEST_CATEGORIES.length, 15);
  for (const cat of [
    'language_detection', 'customer_intent_recognition', 'question_relevance',
    'repeated_questions', 'interruption_handling', 'background_noise_handling',
    'lead_qualification', 'objection_handling', 'customer_opt_out',
    'human_escalation', 'conversation_completion', 'api_failure_handling',
    'telephony_failure_handling', 'workflow_execution', 'response_latency'
  ]) {
    assert.ok(TEST_CATEGORIES.includes(cat), `Missing category ${cat}`);
  }
});

test('Phase 7 Agent Testing: suites, 15-case execution, latency NULL, regression, concurrency & LIVE guard', async (t) => {
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  let tempSuiteId = null;
  const createdExecIds = [];

  try {
    // 1. Reject invalid test category (400)
    const badCase = await reqJson(port, 'POST', '/api/testing/cases', {
      test_code: 'BAD-CAT-1',
      scenario_name: 'Bad',
      category: 'not_a_real_category'
    });
    assert.equal(badCase.statusCode, 400);

    // 2. Suite create -> update -> safe delete (unused suite)
    const createdSuite = await reqJson(port, 'POST', '/api/testing/suites', {
      suite_code: 'TEST-TEMP-SUITE',
      name: 'Temp Suite'
    });
    assert.equal(createdSuite.statusCode, 201);
    tempSuiteId = createdSuite.json.suite.id;

    const updatedSuite = await reqJson(port, 'PUT', `/api/testing/suites/${tempSuiteId}`, { name: 'Temp Suite Updated' });
    assert.equal(updatedSuite.statusCode, 200);
    assert.equal(updatedSuite.json.suite.name, 'Temp Suite Updated');

    const deletedUnused = await reqJson(port, 'DELETE', `/api/testing/suites/${tempSuiteId}`);
    assert.equal(deletedUnused.statusCode, 200);
    tempSuiteId = null;

    // 3. Load seeded 15-category core suite
    const suitesRes = await reqJson(port, 'GET', '/api/testing/suites');
    assert.equal(suitesRes.statusCode, 200);
    const core = suitesRes.json.suites.find(s => s.suite_code === 'VAYU-CORE-REG-V1');
    assert.ok(core, 'Seeded core suite VAYU-CORE-REG-V1 must exist');
    assert.equal(core.case_count, 15);

    // 4. Execute entire 15-category suite in SIMULATION mode ($0) pinned to explicit prompt version
    const ag = await getPool().query(`SELECT active_prompt_version_id FROM agent_configurations WHERE agent_code = 'vayu-qual-v1'`);
    const pvId = ag.rows[0].active_prompt_version_id;
    const runRes = await reqJson(port, 'POST', `/api/testing/suites/${core.id}/run`, {
      execution_mode: 'SIMULATION',
      prompt_version_id: pvId
    });
    assert.equal(runRes.statusCode, 201);
    assert.equal(runRes.json.total, 15);
    createdExecIds.push(...runRes.json.executions.map(e => e.id));
    assert.ok(runRes.json.executions.every(e => e.testing_method === 'TEXT_SIMULATION'));
    assert.ok(runRes.json.executions.every(e => e.execution_mode === 'SIMULATION'));
    // External LLM/TTS latency timestamps must be strictly NULL (never fabricated 0)
    assert.ok(runRes.json.executions.every(e => e.total_latency_ms === null && e.llm_started_at === null && e.tts_started_at === null));

    // 5. Deleting a suite WITH execution history must fail (409)
    const blockDel = await reqJson(port, 'DELETE', `/api/testing/suites/${core.id}`);
    assert.equal(blockDel.statusCode, 409);

    // 6. Concurrent single-case executions persist cleanly
    const casesRes = await reqJson(port, 'GET', `/api/testing/cases?suite_id=${core.id}`);
    const firstCase = casesRes.json.cases[0];
    const [c1, c2] = await Promise.all([
      reqJson(port, 'POST', `/api/testing/cases/${firstCase.id}/run`, { execution_mode: 'SIMULATION' }),
      reqJson(port, 'POST', `/api/testing/cases/${firstCase.id}/run`, { execution_mode: 'SIMULATION' })
    ]);
    assert.equal(c1.statusCode, 201);
    assert.equal(c2.statusCode, 201);
    createdExecIds.push(c1.json.execution.id, c2.json.execution.id);

    // 7. Regression comparison endpoint returns structured summary
    const reg = await reqJson(port, 'GET', `/api/testing/regression?suite_id=${core.id}&version_a=${pvId}&version_b=${pvId}&mode=SIMULATION`);
    assert.equal(reg.statusCode, 200);
    assert.equal(reg.json.versionA.count, 15);
    assert.equal(reg.json.newlyIntroducedFailures.length, 0);

    // 8. LIVE mode guard blocks use_live: true in SIMULATION mode (403)
    const liveBlock = await reqJson(port, 'POST', `/api/testing/cases/${firstCase.id}/run`, { use_live: true });
    assert.equal(liveBlock.statusCode, 403);

    // 9. LIVE dashboard isolation: zero executions under LIVE
    const liveDash = await reqJson(port, 'GET', '/api/testing/dashboard?mode=LIVE');
    assert.equal(liveDash.statusCode, 200);
    assert.equal(liveDash.json.metrics.totalExecutions, 0);
    assert.equal(liveDash.json.metrics.passRate, null);
    assert.equal(liveDash.json.metrics.avgLatencyMs, null);
  } finally {
    if (createdExecIds.length) {
      await getPool().query('DELETE FROM test_executions WHERE id = ANY($1::uuid[])', [createdExecIds]);
    }
    if (tempSuiteId) {
      await getPool().query('DELETE FROM test_suites WHERE id = $1', [tempSuiteId]);
    }
    await new Promise(resolve => server.close(resolve));
    await closePool();
  }
});
