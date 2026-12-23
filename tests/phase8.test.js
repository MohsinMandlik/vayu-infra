const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { deltaPct } = require('../services/funnel_analytics');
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

test('deltaPct handles zero and null previous periods without misleading percentages', () => {
  assert.equal(deltaPct(10, 0), null);
  assert.equal(deltaPct(10, null), null);
  assert.equal(deltaPct(null, 5), null);
  assert.equal(deltaPct(15, 10), 50);
  assert.equal(deltaPct(5, 10), -50);
});

test('Phase 8 Business Funnel Analytics: 8 stages, drop-offs, sources, correlation, period comp & LIVE isolation', async (t) => {
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const res = await getJson(port, '/api/funnel/analytics?mode=SIMULATION&preset=30d');
    assert.equal(res.statusCode, 200);
    assert.equal(res.json.source, 'POSTGRES');

    const { funnel, dropOffs, sources, campaigns, correlations, insights, periodComparison } = res.json;

    // 1. Complete 8-stage strictly monotonic sequential funnel (no duplicates, no >100%)
    assert.equal(funnel.stages.length, 8);
    assert.equal(funnel.stages[0].label, 'Lead Uploaded');
    assert.equal(funnel.stages[7].label, 'Site Visit Completed (Voice)');
    for (let i = 1; i < funnel.stages.length; i++) {
      assert.ok(funnel.stages[i].count <= funnel.stages[i - 1].count);
      if (funnel.stages[i].stepConversionRate !== null) {
        assert.ok(funnel.stages[i].stepConversionRate <= 100);
      }
    }

    // 2. Cross-channel reconciliation matches totals
    const oc = funnel.otherChannels;
    assert.equal(funnel.stages[5].count + oc.qualifiedWithoutCompletedCall, oc.totalQualifiedAllChannels);
    assert.equal(funnel.stages[6].count + oc.siteVisitsScheduledWithoutCompletedCall, oc.totalSiteVisitsScheduledAllChannels);
    assert.equal(funnel.stages[7].count + oc.siteVisitsCompletedWithoutCompletedCall, oc.totalSiteVisitsCompletedAllChannels);

    // 3. Drop-offs sorted descending by affectedLeads
    assert.ok(Array.isArray(dropOffs) && dropOffs.length >= 1);
    for (let i = 1; i < dropOffs.length; i++) {
      assert.ok(dropOffs[i - 1].affectedLeads >= dropOffs[i].affectedLeads);
    }

    // 4. Sources, campaigns, correlation disclaimer & insights
    assert.ok(sources.length >= 1);
    assert.ok(campaigns.length >= 3);
    assert.ok(correlations.causationDisclaimer.toLowerCase().includes('correlation only'));
    assert.ok(correlations.signals.length === 5);
    assert.ok(Array.isArray(insights) && insights.length >= 1);

    // 5. Missing previous period -> cohortDeltaPct is NULL (never Infinity)
    assert.equal(periodComparison.cohortDeltaPct, null);

    // 6. Empty custom date range
    const empty = await getJson(port, '/api/funnel/analytics?mode=SIMULATION&preset=custom&from=2020-01-01&to=2020-01-02');
    assert.equal(empty.statusCode, 200);
    assert.equal(empty.json.funnel.cohortSize, 0);
    assert.equal(empty.json.funnel.stages[1].stepConversionRate, null);

    // 7. LIVE isolation
    const live = await getJson(port, '/api/funnel/analytics?mode=LIVE&preset=all');
    assert.equal(live.statusCode, 200);
    assert.equal(live.json.funnel.cohortSize, 0);
    assert.equal(live.json.sources.length, 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await closePool();
  }
});
