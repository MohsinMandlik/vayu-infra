const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { parseAnalyticsFilters } = require('../services/analytics');
const { checkDbHealth, closePool } = require('../lib/db');
const { server } = require('../frontend/server');

function getJson(port, reqPath) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: reqPath }, (res) => {
      let raw = '';
      res.on('data', c => { raw += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(raw); } catch { /* null */ }
        resolve({ statusCode: res.statusCode, json, raw });
      });
    }).on('error', reject);
  });
}

test('parseAnalyticsFilters defaults to SIMULATION and validates bad inputs', () => {
  const def = parseAnalyticsFilters({});
  assert.equal(def.mode, 'SIMULATION');
  assert.equal(def.preset, '30d');
  assert.equal(def.timezone, 'UTC');

  assert.throws(() => parseAnalyticsFilters({ mode: 'BOGUS' }), { statusCode: 400 });
  assert.throws(() => parseAnalyticsFilters({ campaign_id: 'not-uuid' }), { statusCode: 400 });
  assert.throws(() => parseAnalyticsFilters({ preset: 'yearly' }), { statusCode: 400 });
  assert.throws(() => parseAnalyticsFilters({
    preset: 'custom',
    from: '2026-12-10',
    to: '2026-12-01'
  }), { statusCode: 400 });
});

test('Phase 3 analytics endpoints verify SQL math, NULL vs 0, mode isolation & campaign filter', async (t) => {
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    // 1. Invalid mode returns 400
    const badMode = await getJson(port, '/api/analytics/overview?mode=INVALID');
    assert.equal(badMode.statusCode, 400);

    // 2. SIMULATION dashboard matches seeded PostgreSQL records
    const dash = await getJson(port, '/api/analytics/dashboard?mode=SIMULATION&preset=30d');
    assert.equal(dash.statusCode, 200);
    assert.equal(dash.json.source, 'POSTGRES');

    const o = dash.json.overview;
    assert.equal(o.totalCampaigns, 3);
    assert.equal(o.totalLeads, 5);
    assert.equal(o.totalCalls, 3);
    assert.equal(o.connectedCalls, 3); // SIM-CALL-003 connected then dropped (connected_at IS NOT NULL)
    assert.equal(o.completedCalls, 2);
    assert.equal(o.failedCalls, 1);
    assert.equal(o.connectionRate, 100);
    assert.equal(o.completionRate, 66.7);
    assert.equal(o.failureRate, 33.3);
    assert.equal(o.qualificationRate, 80);
    assert.equal(o.siteVisitConversionRate, 40);
    assert.ok(o.avgCallDurationSec > 0);
    assert.ok(o.avgResponseLatencyMs > 0);

    // Failure distribution captures seeded TELEPHONY failure
    assert.ok(dash.json.callAnalytics.failureDistribution.some(f => f.category === 'TELEPHONY' && f.count >= 1));

    // Funnel has all 6 stages, is strictly monotonic (never >100%), and separates cross-channel outcomes
    assert.equal(dash.json.funnel.cohortSize, 5);
    assert.equal(dash.json.funnel.stages.length, 6);
    assert.equal(dash.json.funnel.stages[0].label, 'Lead Uploaded');
    assert.equal(dash.json.funnel.stages[5].label, 'Site Visit Scheduled (Post-Voice)');
    for (let i = 1; i < dash.json.funnel.stages.length; i++) {
      const prev = dash.json.funnel.stages[i - 1];
      const curr = dash.json.funnel.stages[i];
      assert.ok(curr.count <= prev.count, `Funnel stage ${curr.label} (${curr.count}) must not exceed ${prev.label} (${prev.count})`);
      if (curr.stepConversionRate !== null) {
        assert.ok(curr.stepConversionRate <= 100, `Step conversion must be <= 100%, got ${curr.stepConversionRate}%`);
      }
    }

    // 3. LIVE mode is strictly isolated (zero counts, NULL rates — NOT 0%)
    const live = await getJson(port, '/api/analytics/overview?mode=LIVE&preset=all');
    assert.equal(live.statusCode, 200);
    assert.equal(live.json.overview.totalCampaigns, 0);
    assert.equal(live.json.overview.totalLeads, 0);
    assert.equal(live.json.overview.totalCalls, 0);
    assert.equal(live.json.overview.connectionRate, null);
    assert.equal(live.json.overview.completionRate, null);
    assert.equal(live.json.overview.qualificationRate, null);
    assert.equal(live.json.overview.siteVisitConversionRate, null);
    assert.equal(live.json.overview.failureRate, null);
    assert.equal(live.json.overview.avgCallDurationSec, null);
    assert.equal(live.json.overview.avgResponseLatencyMs, null);

    // 4. Empty custom date range returns 0 counts & NULL rates
    const emptyRange = await getJson(port, '/api/analytics/overview?mode=SIMULATION&preset=custom&from=2020-01-01&to=2020-01-02');
    assert.equal(emptyRange.statusCode, 200);
    assert.equal(emptyRange.json.overview.totalLeads, 0);
    assert.equal(emptyRange.json.overview.totalCalls, 0);
    assert.equal(emptyRange.json.overview.connectionRate, null);
    assert.equal(emptyRange.json.overview.avgCallDurationSec, null);

    // 5. Campaign filter isolates to a single campaign
    const firstCampaign = dash.json.campaigns[0];
    assert.ok(firstCampaign && firstCampaign.id);
    const scoped = await getJson(port, `/api/analytics/dashboard?mode=SIMULATION&preset=30d&campaign_id=${firstCampaign.id}`);
    assert.equal(scoped.statusCode, 200);
    assert.equal(scoped.json.overview.totalCampaigns, 1);
    assert.equal(scoped.json.campaigns.length, 1);
    assert.equal(scoped.json.overview.totalLeads, firstCampaign.totalLeads);

    // 6. Individual endpoints respond 200
    for (const ep of ['/api/analytics/calls', '/api/analytics/funnel', '/api/analytics/campaigns']) {
      const r = await getJson(port, `${ep}?mode=SIMULATION&preset=30d`);
      assert.equal(r.statusCode, 200);
      assert.equal(r.json.source, 'POSTGRES');
    }

    // 7. Primary landing page (/) and /intelligence.html serve Performance Intelligence Dashboard
    for (const uiPath of ['/', '/intelligence.html']) {
      const page = await getJson(port, uiPath);
      assert.equal(page.statusCode, 200);
      assert.ok(page.raw.includes('AI Voice Agent Performance Intelligence'));
      assert.ok(!page.raw.includes('SmartHeart'));
    }

    // 8. Legacy SmartHeart CRM endpoints return JSON 404
    for (const removed of ['/api/data', '/api/actions/auto-distribute', '/api/dispatcher/toggle']) {
      const r = await getJson(port, removed);
      assert.equal(r.statusCode, 404);
      assert.equal(r.json.success, false);
    }

    // 9. Preserved workflow catalog & leads endpoints respond 200 from PostgreSQL / catalog
    const leadsRes = await getJson(port, '/api/leads?mode=SIMULATION');
    assert.equal(leadsRes.statusCode, 200);
    assert.equal(leadsRes.json.source, 'POSTGRES');
    assert.ok(leadsRes.json.leads.length >= 5);

    const wfRes = await getJson(port, '/api/workflows');
    assert.equal(wfRes.statusCode, 200);
    assert.equal(wfRes.json.workflows.length, 7);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await closePool();
  }
});
