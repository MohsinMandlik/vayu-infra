const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { checkDbHealth, closePool, getPool } = require('../lib/db');
const { server } = require('../frontend/server');

function reqRaw(port, method, reqPath, body = undefined) {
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
        try { json = JSON.parse(raw); } catch { /* text/html or text/markdown */ }
        resolve({ statusCode: res.statusCode, headers: res.headers, json, raw });
      });
    });
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

test('Phase 9 Reports: technical & business reports, JSON/MD/HTML, history, reproducibility & LIVE isolation', async (t) => {
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const createdIds = [];

  try {
    // 1. Validation: reject invalid report_type and format
    const badType = await reqRaw(port, 'POST', '/api/reports/generate', { report_type: 'MAGIC' });
    assert.equal(badType.statusCode, 400);
    const badFmt = await reqRaw(port, 'POST', '/api/reports/generate', { format: 'DOCX' });
    assert.equal(badFmt.statusCode, 400);

    // 2. Technical Operations Report (JSON)
    const techRes = await reqRaw(port, 'POST', '/api/reports/generate', {
      report_type: 'TECHNICAL_OPERATIONS',
      format: 'JSON',
      mode: 'SIMULATION',
      preset: '30d',
      generated_by: 'qa_tester'
    });
    assert.equal(techRes.statusCode, 201);
    const techId = techRes.json.record.id;
    createdIds.push(techId);
    assert.equal(techRes.json.report.metadata.timezone, 'UTC');
    assert.equal(techRes.json.report.metadata.executionMode, 'SIMULATION');
    assert.ok(techRes.json.report.metadata.dataCoverage.calls >= 3);
    assert.ok(Array.isArray(techRes.json.report.recommendations));

    // 3. Export same snapshot as Markdown & printable HTML
    const mdRes = await reqRaw(port, 'GET', `/api/reports/${techId}?format=MARKDOWN`);
    assert.equal(mdRes.statusCode, 200);
    assert.ok(mdRes.headers['content-type'].includes('text/markdown'));
    assert.ok(mdRes.raw.includes('# Technical Operations Report'));
    assert.ok(mdRes.raw.includes('## RCA Summary'));

    const htmlRes = await reqRaw(port, 'GET', `/api/reports/${techId}?format=HTML`);
    assert.equal(htmlRes.statusCode, 200);
    assert.ok(htmlRes.headers['content-type'].includes('text/html'));
    assert.ok(htmlRes.raw.includes('Print / Save as PDF'));
    assert.ok(htmlRes.raw.includes('SIMULATION'));

    // 4. Business Performance Report (MARKDOWN)
    const bizRes = await reqRaw(port, 'POST', '/api/reports/generate', {
      report_type: 'BUSINESS_PERFORMANCE',
      format: 'MARKDOWN',
      mode: 'SIMULATION',
      preset: '30d',
      generated_by: 'biz_manager'
    });
    assert.equal(bizRes.statusCode, 201);
    createdIds.push(bizRes.json.record.id);
    assert.ok(bizRes.json.rendered.includes('8-Stage Sequential Voice Funnel'));
    assert.ok(bizRes.json.rendered.includes('Cross-channel note'));

    // 5. LIVE isolation & NULL handling (missing metrics reported as null / Unavailable, NOT 0%)
    const liveRes = await reqRaw(port, 'POST', '/api/reports/generate', {
      report_type: 'TECHNICAL_OPERATIONS',
      format: 'MARKDOWN',
      mode: 'LIVE',
      preset: 'all'
    });
    assert.equal(liveRes.statusCode, 201);
    createdIds.push(liveRes.json.record.id);
    assert.equal(liveRes.json.report.executiveSummary.totalCalls, 0);
    assert.equal(liveRes.json.report.executiveSummary.connectionRate, null);
    assert.ok(liveRes.json.rendered.includes('Unavailable'));

    // 6. Report History & Reproducibility
    const histRes = await reqRaw(port, 'GET', '/api/reports?mode=SIMULATION');
    assert.equal(histRes.statusCode, 200);
    assert.ok(histRes.json.reports.some(r => r.id === techId));

    const reproRes = await reqRaw(port, 'POST', `/api/reports/${techId}/reproduce`, { generated_by: 'repro_check' });
    assert.equal(reproRes.statusCode, 201);
    assert.equal(reproRes.json.isReproduced, true);
    assert.equal(reproRes.json.reproducedFromReportId, techId);
    createdIds.push(reproRes.json.record.id);
  } finally {
    for (const id of createdIds) {
      await getPool().query('DELETE FROM generated_reports WHERE id = $1', [id]);
    }
    await new Promise(resolve => server.close(resolve));
    await closePool();
  }
});
