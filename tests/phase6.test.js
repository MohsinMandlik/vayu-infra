const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { computeLineDiff } = require('../services/prompts');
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

test('computeLineDiff generates readable added/removed/unchanged lines', () => {
  const diff = computeLineDiff('Line 1\nLine 2\nLine 3', 'Line 1\nLine 2 modified\nLine 3\nLine 4');
  assert.equal(diff.removedCount, 1);
  assert.equal(diff.addedCount, 2);
  assert.ok(diff.removed.includes('Line 2'));
  assert.ok(diff.added.includes('Line 2 modified'));
  assert.ok(diff.added.includes('Line 4'));
});

test('Phase 6 Prompt Version Management: immutability, compare, activation, rollback, concurrent safety & simulation', async (t) => {
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const createdIds = [];
  let originalActiveId = null;
  let agentId = null;

  try {
    // 1. Agent listing
    const agentsRes = await reqJson(port, 'GET', '/api/agents');
    assert.equal(agentsRes.statusCode, 200);
    assert.ok(agentsRes.json.agents.length >= 1);
    agentId = agentsRes.json.agents[0].id;
    originalActiveId = agentsRes.json.agents[0].active_prompt_version_id;

    // 2. Create two new prompt versions associated with agent
    const vNew1 = await reqJson(port, 'POST', '/api/prompts', {
      agent_id: agentId,
      label: 'TEST-V-A',
      system_prompt: 'Greet politely.\nAsk budget.\nConfirm Sunday visit.',
      change_summary: 'Phase 6 automated test A',
      created_by: 'test_runner',
      activate: false
    });
    assert.equal(vNew1.statusCode, 201);
    const idA = vNew1.json.prompt.id;
    createdIds.push(idA);

    const vNew2 = await reqJson(port, 'POST', '/api/prompts', {
      agent_id: agentId,
      label: 'TEST-V-B',
      system_prompt: 'Greet politely.\nAsk budget and timeline.\nNever repeat asked questions.\nConfirm Sunday visit.',
      change_summary: 'Phase 6 automated test B',
      created_by: 'test_runner',
      activate: false
    });
    assert.equal(vNew2.statusCode, 201);
    const idB = vNew2.json.prompt.id;
    createdIds.push(idB);
    assert.ok(vNew2.json.prompt.version_number > vNew1.json.prompt.version_number);

    // 3. Immutability enforced at BOTH API level (409) and PostgreSQL trigger level
    const putAttempt = await reqJson(port, 'PUT', `/api/prompts/${idA}`, { system_prompt: 'hacked' });
    assert.equal(putAttempt.statusCode, 409);

    await assert.rejects(
      getPool().query('UPDATE prompt_versions SET system_prompt = $2 WHERE id = $1', [idA, 'direct sql tamper']),
      /immutable/i
    );

    // 4. Version comparison returns diff & comparability warning (no fabricated improvement)
    const cmp = await reqJson(port, 'GET', `/api/prompts/compare?version_a=${idA}&version_b=${idB}&mode=SIMULATION`);
    assert.equal(cmp.statusCode, 200);
    assert.ok(cmp.json.diff.addedCount >= 1);
    assert.equal(cmp.json.comparability.comparable, false);

    // 5. Concurrent activation safety: fire both simultaneously -> exactly ONE active!
    const [actA, actB] = await Promise.all([
      reqJson(port, 'POST', `/api/prompts/${idA}/activate`, { actor: 'test_runner' }),
      reqJson(port, 'POST', `/api/prompts/${idB}/activate`, { actor: 'test_runner' })
    ]);
    assert.equal(actA.statusCode, 200);
    assert.equal(actB.statusCode, 200);

    const activeRows = await getPool().query(
      `SELECT id FROM prompt_versions WHERE agent_id = $1 AND status = 'active'`,
      [agentId]
    );
    assert.equal(activeRows.rows.length, 1, 'Exactly one active prompt version per agent must exist');
    const currentlyActiveId = activeRows.rows[0].id;

    // 6. Prevent deleting the active prompt version (409)
    const delActive = await reqJson(port, 'DELETE', `/api/prompts/${currentlyActiveId}`);
    assert.equal(delActive.statusCode, 409);

    // 7. Rollback requires explicit confirm: true
    const rbNoConfirm = await reqJson(port, 'POST', `/api/prompts/${originalActiveId}/rollback`, { actor: 'test_runner', confirm: false });
    assert.equal(rbNoConfirm.statusCode, 400);

    const rbOk = await reqJson(port, 'POST', `/api/prompts/${originalActiveId}/rollback`, { actor: 'test_runner', confirm: true });
    assert.equal(rbOk.statusCode, 200);
    assert.equal(rbOk.json.prompt.status, 'active');

    // 8. Audit trail recorded CREATED, ACTIVATED, ROLLED_BACK
    const audit = await reqJson(port, 'GET', `/api/prompts/audit?agent_id=${agentId}`);
    assert.equal(audit.statusCode, 200);
    assert.ok(audit.json.audit.some(a => a.action === 'ROLLED_BACK'));

    // 9. Simulation test runner runs locally ($0) with explicit SIMULATION label
    const sim = await reqJson(port, 'POST', '/api/prompts/test', { prompt_version_id: originalActiveId });
    assert.equal(sim.statusCode, 200);
    assert.equal(sim.json.execution_mode, 'SIMULATION');
    assert.equal(sim.json.results.length, 3);
    assert.ok(sim.json.results.every(r => r.execution_mode === 'SIMULATION' && typeof r.overall_score === 'number'));

    // 10. SIMULATION vs LIVE evaluation linkage isolation
    const livePrompts = await reqJson(port, 'GET', `/api/prompts?agent_id=${agentId}&mode=LIVE`);
    assert.equal(livePrompts.statusCode, 200);
    const liveOrig = livePrompts.json.prompts.find(p => p.id === originalActiveId);
    assert.equal(liveOrig.evaluation_metrics.evalCount, 0);
    assert.equal(liveOrig.evaluation_metrics.avgOverall, null);
  } finally {
    // Restore original active & clean up test versions
    if (originalActiveId && agentId) {
      await getPool().query(`UPDATE prompt_versions SET status = 'archived' WHERE agent_id = $1 AND id <> $2 AND status = 'active'`, [agentId, originalActiveId]);
      await getPool().query(`UPDATE prompt_versions SET status = 'active' WHERE id = $1`, [originalActiveId]);
      await getPool().query(`UPDATE agent_configurations SET active_prompt_version_id = $2 WHERE id = $1`, [agentId, originalActiveId]);
    }
    for (const id of createdIds) {
      await getPool().query(`DELETE FROM prompt_version_audit WHERE prompt_version_id = $1 OR previous_version_id = $1`, [id]);
      await getPool().query(`DELETE FROM prompt_versions WHERE id = $1 AND status <> 'active'`, [id]);
    }
    await getPool().query(`DELETE FROM prompt_version_audit WHERE actor = 'test_runner'`);
    await new Promise(resolve => server.close(resolve));
    await closePool();
  }
});
