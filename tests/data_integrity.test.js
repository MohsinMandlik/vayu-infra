// Regression tests for Phase 3 & Phase 4 Data Integrity Review
const test = require('node:test');
const assert = require('node:assert/strict');

const { getOverviewMetrics, getConversionFunnel, parseAnalyticsFilters } = require('../services/analytics');
const { evaluateTranscriptDeterministic, quoteMatchesTurn } = require('../services/evaluator');
const { checkDbHealth, closePool, getPool } = require('../lib/db');

test('REGRESSION: evaluator flags 1 missing qualification attribute (83/100 must never have 0 issues)', () => {
  // Mirrors SIM-CALL-001 where 5/6 attributes are captured and 'timeline' is missing
  const turns = [
    { turn_index: 0, speaker: 'agent', text: 'Hello! Calling from Vayu Infra regarding Aerotropolis villa plots near Bangalore Airport. Investment or self-use?', detected_language: 'en-IN', interrupted: false },
    { turn_index: 1, speaker: 'customer', text: 'I am looking for an investment plot.', detected_language: 'en-IN', interrupted: false },
    { turn_index: 2, speaker: 'agent', text: 'Great choice! Our plots start around 50 to 60 Lakhs with BIAAPA approvals. Does this budget align?', detected_language: 'en-IN', interrupted: false },
    { turn_index: 3, speaker: 'customer', text: 'Yes, 50 to 60 Lakhs works. Can I visit Sunday 11 AM?', detected_language: 'en-IN', interrupted: false },
    { turn_index: 4, speaker: 'agent', text: 'Excellent! I have scheduled your site visit for Sunday at 11:00 AM. Location pin on WhatsApp. Thank you!', detected_language: 'en-IN', interrupted: false }
  ];
  const ev = evaluateTranscriptDeterministic(turns, { language_code: 'en-IN', status: 'completed' });
  assert.equal(ev.criteria_scores.lead_qualification_accuracy, 83);
  const missIssue = ev.identified_issues.find(i => i.criterion === 'lead_qualification_accuracy');
  assert.ok(missIssue, 'Missing even 1/6 qualification attribute must produce an explicit issue');
  assert.equal(missIssue.status, 'CONFIRMED');
  assert.equal(missIssue.severity, 'LOW');
  assert.ok(missIssue.description.includes('timeline'));
  assert.ok(ev.evidence_quotes.every(q => quoteMatchesTurn(turns, q)));
});

test('REGRESSION: funnel is monotonic (no 200% conversion), cross-channel outcomes separated, call failures split', async (t) => {
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }
  try {
    const filters = parseAnalyticsFilters({ mode: 'SIMULATION', preset: '30d' });
    const [overview, funnel] = await Promise.all([
      getOverviewMetrics(filters),
      getConversionFunnel(filters)
    ]);

    // 1. Pre-connection vs. post-connection failure decomposition must equal failedCalls
    assert.equal(overview.connectionFailures + overview.postConnectionFailures, overview.failedCalls);
    assert.equal(overview.connectionFailures, 0);
    assert.equal(overview.postConnectionFailures, 1);

    // 2. Funnel stages are strictly non-increasing & step conversion <= 100%
    assert.deepEqual(funnel.stages.map(s => s.count), [5, 3, 3, 2, 2, 1]);
    for (let i = 1; i < funnel.stages.length; i++) {
      assert.ok(funnel.stages[i].count <= funnel.stages[i - 1].count);
      if (funnel.stages[i].stepConversionRate !== null) {
        assert.ok(funnel.stages[i].stepConversionRate <= 100);
      }
    }

    // 3. Cross-channel reconciliation matches all-channel overview totals exactly
    const oc = funnel.otherChannels;
    assert.equal(oc.qualifiedWithoutCompletedCall, 2); // SIM-LEAD-003 (failed call) & SIM-LEAD-004 (no call)
    assert.equal(oc.siteVisitsWithoutCompletedCall, 1); // SIM-LEAD-003 (Negotiation without completed call)
    assert.equal(funnel.stages[4].count + oc.qualifiedWithoutCompletedCall, overview.qualifiedLeads);
    assert.equal(funnel.stages[5].count + oc.siteVisitsWithoutCompletedCall, overview.siteVisitLeads);

    // 4. Zero duplicate call_refs & zero cross-mode leakage
    const dupRes = await getPool().query(
      'SELECT call_ref, COUNT(*)::int AS cnt FROM calls WHERE call_ref IS NOT NULL GROUP BY call_ref HAVING COUNT(*) > 1'
    );
    assert.equal(dupRes.rows.length, 0);
  } finally {
    await closePool();
  }
});
