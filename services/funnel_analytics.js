// Phase 8: Business Funnel Analytics & Drop-off Diagnostics Service
// - 8-stage strictly monotonic sequential voice funnel (distinct leads, no double counting)
// - Separate cross-channel outcomes (never mixed into sequential voice conversion %)
// - Drop-off diagnostics linking affected campaigns, call outcomes & RCA status
// - Lead source analysis, technical failure correlation (explicit non-causation note)
// - Deterministic SQL-based business insights & period-over-period comparison
const { getPool } = require('../lib/db');
const { parseAnalyticsFilters } = require('./analytics');

function toInt(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function toNumOrNull(v) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function pct(num, den) {
  if (!den || den <= 0) return null;
  return Math.round((num / den) * 1000) / 10;
}

function deltaPct(curr, prev) {
  if (curr === null || curr === undefined || prev === null || prev === undefined || prev === 0) return null;
  return Math.round(((curr - prev) / prev) * 1000) / 10;
}

function buildPreviousPeriodFilters(filters) {
  if (!filters.from || !filters.to) return null;
  const fromMs = new Date(filters.from).getTime();
  const toMs = new Date(filters.to).getTime();
  const span = toMs - fromMs;
  if (span <= 0) return null;
  return {
    ...filters,
    from: new Date(fromMs - span - 1).toISOString(),
    to: new Date(fromMs - 1).toISOString(),
    preset: 'previous_period'
  };
}

function leadWhereClause(filters) {
  const params = [filters.mode];
  const conds = [];
  if (filters.mode !== 'ALL') conds.push(`l.execution_mode = $1`);
  if (filters.campaignId) {
    params.push(filters.campaignId);
    conds.push(`l.campaign_id = $${params.length}`);
  }
  if (filters.from) {
    params.push(filters.from);
    conds.push(`l.created_at >= $${params.length}::timestamptz`);
  }
  if (filters.to) {
    params.push(filters.to);
    conds.push(`l.created_at <= $${params.length}::timestamptz`);
  }
  return { sql: conds.length ? `WHERE ${conds.join(' AND ')}` : '', params };
}

async function computeCohortFunnel(filters) {
  const pool = getPool();
  const w = leadWhereClause(filters);

  const sql = `
    WITH cohort AS (
      SELECT DISTINCT l.id, l.campaign_id, l.source, l.stage, l.phone_normalized, l.outcome_status
      FROM leads l
      ${w.sql}
    ),
    call_flags AS (
      SELECT
        c.lead_id,
        TRUE AS initiated,
        BOOL_OR(c.connected_at IS NOT NULL OR c.status IN ('connected', 'completed')) AS connected,
        BOOL_OR(c.status = 'completed') AS completed,
        BOOL_OR(c.status = 'failed') AS had_failure
      FROM calls c
      JOIN cohort co ON co.id = c.lead_id
      WHERE ($1 = 'ALL' OR c.execution_mode = $1)
      GROUP BY c.lead_id
    ),
    event_flags AS (
      SELECT
        e.lead_id,
        BOOL_OR(e.event_type = 'lead_validated') AS ev_validated,
        BOOL_OR(e.event_type = 'call_initiated') AS ev_initiated,
        BOOL_OR(e.event_type = 'call_connected') AS ev_connected,
        BOOL_OR(e.event_type = 'call_completed') AS ev_completed,
        BOOL_OR(e.event_type = 'lead_qualified') AS ev_qualified,
        BOOL_OR(e.event_type = 'site_visit_scheduled') AS ev_visit
      FROM call_events e
      JOIN cohort co ON co.id = e.lead_id
      WHERE ($1 = 'ALL' OR e.execution_mode = $1)
      GROUP BY e.lead_id
    ),
    staged AS (
      SELECT
        co.id,
        co.campaign_id,
        co.source,
        TRUE AS s1_uploaded,
        (COALESCE(ef.ev_validated, FALSE) OR LENGTH(COALESCE(co.phone_normalized, '')) >= 7) AS s2_validated,
        (COALESCE(cf.initiated, FALSE) OR COALESCE(ef.ev_initiated, FALSE)) AS s3_initiated,
        (COALESCE(cf.connected, FALSE) OR COALESCE(ef.ev_connected, FALSE)) AS s4_connected,
        (COALESCE(cf.completed, FALSE) OR COALESCE(ef.ev_completed, FALSE)) AS s5_completed,
        (co.stage IN ('Qualified', 'Follow-up', 'Site Visit', 'Negotiation') OR COALESCE(ef.ev_qualified, FALSE)) AS s6_qual_any,
        (co.stage IN ('Site Visit', 'Negotiation') OR COALESCE(ef.ev_visit, FALSE)) AS s7_visit_any,
        (co.outcome_status IN ('Yes', 'Maybe', 'No') OR co.stage = 'Negotiation') AS s8_visit_done_any,
        COALESCE(cf.had_failure, FALSE) AS had_failure
      FROM cohort co
      LEFT JOIN call_flags cf ON cf.lead_id = co.id
      LEFT JOIN event_flags ef ON ef.lead_id = co.id
    )
    SELECT
      COUNT(*)::int AS lead_uploaded,
      COUNT(*) FILTER (WHERE s1_uploaded AND s2_validated)::int AS lead_validated,
      COUNT(*) FILTER (WHERE s1_uploaded AND s2_validated AND s3_initiated)::int AS call_initiated,
      COUNT(*) FILTER (WHERE s1_uploaded AND s2_validated AND s3_initiated AND s4_connected)::int AS call_connected,
      COUNT(*) FILTER (WHERE s1_uploaded AND s2_validated AND s3_initiated AND s4_connected AND s5_completed)::int AS conversation_completed,
      COUNT(*) FILTER (WHERE s1_uploaded AND s2_validated AND s3_initiated AND s4_connected AND s5_completed AND s6_qual_any)::int AS lead_qualified_voice,
      COUNT(*) FILTER (WHERE s1_uploaded AND s2_validated AND s3_initiated AND s4_connected AND s5_completed AND s6_qual_any AND s7_visit_any)::int AS visit_scheduled_voice,
      COUNT(*) FILTER (WHERE s1_uploaded AND s2_validated AND s3_initiated AND s4_connected AND s5_completed AND s6_qual_any AND s7_visit_any AND s8_visit_done_any)::int AS visit_completed_voice,
      -- Cross-channel outcomes tracked separately
      COUNT(*) FILTER (WHERE NOT s5_completed AND s6_qual_any)::int AS qualified_other_channels,
      COUNT(*) FILTER (WHERE NOT s5_completed AND s7_visit_any)::int AS visit_scheduled_other_channels,
      COUNT(*) FILTER (WHERE NOT s5_completed AND s8_visit_done_any)::int AS visit_completed_other_channels,
      COUNT(*) FILTER (WHERE s6_qual_any)::int AS total_qualified_all,
      COUNT(*) FILTER (WHERE s7_visit_any)::int AS total_visits_scheduled_all,
      COUNT(*) FILTER (WHERE s8_visit_done_any)::int AS total_visits_completed_all
    FROM staged
  `;

  const { rows } = await pool.query(sql, w.params);
  const r = rows[0];
  const raw = [
    { key: 'lead_uploaded', label: 'Lead Uploaded', count: toInt(r.lead_uploaded), definition: 'Distinct leads in filtered cohort.' },
    { key: 'lead_validated', label: 'Lead Validated', count: toInt(r.lead_validated), definition: 'lead_validated event or valid normalized phone (>=7 chars).' },
    { key: 'call_initiated', label: 'Call Initiated', count: toInt(r.call_initiated), definition: 'Validated lead with at least one voice call or call_initiated event.' },
    { key: 'call_connected', label: 'Call Connected', count: toInt(r.call_connected), definition: 'Initiated lead with connected_at or connected/completed status.' },
    { key: 'conversation_completed', label: 'Conversation Completed', count: toInt(r.conversation_completed), definition: 'Connected lead with completed call status or call_completed event.' },
    { key: 'lead_qualified', label: 'Lead Qualified (Voice)', count: toInt(r.lead_qualified_voice), definition: 'Completed-call lead reaching Qualified+ stage or lead_qualified event.' },
    { key: 'site_visit_scheduled', label: 'Site Visit Scheduled (Voice)', count: toInt(r.visit_scheduled_voice), definition: 'Voice-qualified lead reaching Site Visit/Negotiation or site_visit_scheduled event.' },
    { key: 'site_visit_completed', label: 'Site Visit Completed (Voice)', count: toInt(r.visit_completed_voice), definition: 'Scheduled voice lead with recorded outcome (Yes/Maybe/No) or Negotiation stage.' }
  ];

  const base = raw[0].count;
  const stages = raw.map((s, idx) => {
    const prev = idx === 0 ? s.count : raw[idx - 1].count;
    const dropOffCount = idx === 0 ? 0 : Math.max(0, prev - s.count);
    return {
      ...s,
      stepConversionRate: idx === 0 ? (s.count > 0 ? 100 : null) : pct(s.count, prev),
      overallConversionRate: pct(s.count, base),
      dropOffCount,
      dropOffRate: idx === 0 ? 0 : pct(dropOffCount, prev)
    };
  });

  return {
    cohortSize: base,
    stages,
    otherChannels: {
      qualifiedWithoutCompletedCall: toInt(r.qualified_other_channels),
      siteVisitsScheduledWithoutCompletedCall: toInt(r.visit_scheduled_other_channels),
      siteVisitsCompletedWithoutCompletedCall: toInt(r.visit_completed_other_channels),
      totalQualifiedAllChannels: toInt(r.total_qualified_all),
      totalSiteVisitsScheduledAllChannels: toInt(r.total_visits_scheduled_all),
      totalSiteVisitsCompletedAllChannels: toInt(r.total_visits_completed_all)
    }
  };
}

async function getSourceBreakdown(filters) {
  const w = leadWhereClause(filters);
  const { rows } = await getPool().query(`
    SELECT
      l.source,
      COUNT(DISTINCT l.id)::int AS total_leads,
      COUNT(DISTINCT c.lead_id)::int AS leads_with_calls,
      COUNT(DISTINCT c.lead_id) FILTER (WHERE c.status = 'completed')::int AS leads_completed_call,
      COUNT(DISTINCT l.id) FILTER (WHERE l.stage IN ('Qualified', 'Follow-up', 'Site Visit', 'Negotiation'))::int AS qualified_leads,
      COUNT(DISTINCT l.id) FILTER (WHERE l.stage IN ('Site Visit', 'Negotiation'))::int AS site_visits_scheduled,
      COUNT(DISTINCT l.id) FILTER (WHERE l.outcome_status IN ('Yes', 'Maybe', 'No') OR l.stage = 'Negotiation')::int AS site_visits_completed
    FROM leads l
    LEFT JOIN calls c ON c.lead_id = l.id AND ($1 = 'ALL' OR c.execution_mode = $1)
    ${w.sql}
    GROUP BY l.source
    ORDER BY total_leads DESC, l.source ASC
  `, w.params);

  return rows.map(r => ({
    source: r.source,
    totalLeads: r.total_leads,
    leadsWithCalls: r.leads_with_calls,
    leadsCompletedCall: r.leads_completed_call,
    qualifiedLeads: r.qualified_leads,
    siteVisitsScheduled: r.site_visits_scheduled,
    siteVisitsCompleted: r.site_visits_completed,
    qualificationRate: pct(r.qualified_leads, r.total_leads),
    siteVisitRate: pct(r.site_visits_scheduled, r.total_leads),
    siteVisitCompletionRate: pct(r.site_visits_completed, r.site_visits_scheduled)
  }));
}

async function getCampaignFunnelComparison(filters) {
  const params = [filters.mode];
  const campConds = [];
  if (filters.mode !== 'ALL') campConds.push(`cam.execution_mode = $1`);
  if (filters.campaignId) {
    params.push(filters.campaignId);
    campConds.push(`cam.id = $${params.length}`);
  }
  let leadDate = '';
  let callDate = '';
  if (filters.from) {
    params.push(filters.from);
    leadDate += ` AND l.created_at >= $${params.length}::timestamptz`;
    callDate += ` AND c.started_at >= $${params.length}::timestamptz`;
  }
  if (filters.to) {
    params.push(filters.to);
    leadDate += ` AND l.created_at <= $${params.length}::timestamptz`;
    callDate += ` AND c.started_at <= $${params.length}::timestamptz`;
  }

  const { rows } = await getPool().query(`
    WITH ls AS (
      SELECT
        l.campaign_id,
        COUNT(DISTINCT l.id)::int AS total_leads,
        COUNT(DISTINCT l.id) FILTER (WHERE l.stage IN ('Qualified','Follow-up','Site Visit','Negotiation'))::int AS qualified_leads,
        COUNT(DISTINCT l.id) FILTER (WHERE l.stage IN ('Site Visit','Negotiation'))::int AS visits_scheduled,
        COUNT(DISTINCT l.id) FILTER (WHERE l.outcome_status IN ('Yes','Maybe','No') OR l.stage = 'Negotiation')::int AS visits_completed
      FROM leads l
      WHERE ($1 = 'ALL' OR l.execution_mode = $1) ${leadDate}
      GROUP BY l.campaign_id
    ),
    cs AS (
      SELECT
        c.campaign_id,
        COUNT(*)::int AS total_calls,
        COUNT(*) FILTER (WHERE c.connected_at IS NOT NULL OR c.status IN ('connected','completed'))::int AS connected_calls,
        COUNT(*) FILTER (WHERE c.status = 'completed')::int AS completed_calls,
        COUNT(*) FILTER (WHERE c.status = 'failed')::int AS failed_calls,
        ROUND(AVG(c.duration_seconds)::numeric, 2) AS avg_duration_sec,
        ROUND(AVG(c.avg_response_latency_ms)::numeric, 2) AS avg_latency_ms
      FROM calls c
      WHERE ($1 = 'ALL' OR c.execution_mode = $1) ${callDate}
      GROUP BY c.campaign_id
    )
    SELECT
      cam.id, cam.name, cam.campaign_code, cam.execution_mode,
      COALESCE(ls.total_leads, 0)::int AS total_leads,
      COALESCE(ls.qualified_leads, 0)::int AS qualified_leads,
      COALESCE(ls.visits_scheduled, 0)::int AS visits_scheduled,
      COALESCE(ls.visits_completed, 0)::int AS visits_completed,
      COALESCE(cs.total_calls, 0)::int AS total_calls,
      COALESCE(cs.connected_calls, 0)::int AS connected_calls,
      COALESCE(cs.completed_calls, 0)::int AS completed_calls,
      COALESCE(cs.failed_calls, 0)::int AS failed_calls,
      cs.avg_duration_sec, cs.avg_latency_ms
    FROM campaigns cam
    LEFT JOIN ls ON ls.campaign_id = cam.id
    LEFT JOIN cs ON cs.campaign_id = cam.id
    ${campConds.length ? `WHERE ${campConds.join(' AND ')}` : ''}
    ORDER BY total_leads DESC, cam.name ASC
  `, params);

  return rows.map(r => ({
    id: r.id,
    name: r.name,
    campaignCode: r.campaign_code,
    executionMode: r.execution_mode,
    totalLeads: r.total_leads,
    connectionRate: pct(r.connected_calls, r.total_calls),
    completionRate: pct(r.completed_calls, r.total_calls),
    qualificationRate: pct(r.qualified_leads, r.total_leads),
    siteVisitBookingRate: pct(r.visits_scheduled, r.total_leads),
    siteVisitCompletionRate: pct(r.visits_completed, r.visits_scheduled),
    failureRate: pct(r.failed_calls, r.total_calls),
    avgDurationSec: toNumOrNull(r.avg_duration_sec),
    avgLatencyMs: toNumOrNull(r.avg_latency_ms)
  }));
}

async function getTechnicalFailureCorrelation(filters) {
  const params = [filters.mode];
  const conds = [];
  if (filters.mode !== 'ALL') conds.push(`c.execution_mode = $1`);
  if (filters.campaignId) {
    params.push(filters.campaignId);
    conds.push(`c.campaign_id = $${params.length}`);
  }
  if (filters.from) {
    params.push(filters.from);
    conds.push(`c.started_at >= $${params.length}::timestamptz`);
  }
  if (filters.to) {
    params.push(filters.to);
    conds.push(`c.started_at <= $${params.length}::timestamptz`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

  const { rows } = await getPool().query(`
    WITH call_signals AS (
      SELECT
        c.id,
        c.lead_id,
        (c.status = 'failed') AS is_failed,
        (c.status <> 'completed') AS is_incomplete,
        (c.avg_response_latency_ms IS NOT NULL AND c.avg_response_latency_ms >= 750) AS is_high_latency,
        EXISTS (
          SELECT 1 FROM evaluation_results er
          WHERE er.call_id = c.id AND (er.criteria_scores->>'language_detection_accuracy')::numeric < 100
        ) AS has_lang_mismatch,
        EXISTS (
          SELECT 1 FROM evaluation_results er
          WHERE er.call_id = c.id AND (er.criteria_scores->>'repeated_questions')::numeric < 100
        ) AS has_repeated_q,
        (l.stage IN ('Site Visit', 'Negotiation')) AS reached_visit,
        (l.stage IN ('Qualified', 'Follow-up', 'Site Visit', 'Negotiation')) AS reached_qualified
      FROM calls c
      JOIN leads l ON l.id = c.lead_id
      ${where}
    )
    SELECT
      'call_failed' AS signal,
      COUNT(*) FILTER (WHERE is_failed)::int AS calls_with_signal,
      COUNT(*) FILTER (WHERE is_failed AND reached_visit)::int AS visits_with_signal,
      COUNT(*) FILTER (WHERE NOT is_failed)::int AS calls_without_signal,
      COUNT(*) FILTER (WHERE NOT is_failed AND reached_visit)::int AS visits_without_signal
    FROM call_signals
    UNION ALL
    SELECT
      'language_mismatch',
      COUNT(*) FILTER (WHERE has_lang_mismatch)::int,
      COUNT(*) FILTER (WHERE has_lang_mismatch AND reached_visit)::int,
      COUNT(*) FILTER (WHERE NOT has_lang_mismatch)::int,
      COUNT(*) FILTER (WHERE NOT has_lang_mismatch AND reached_visit)::int
    FROM call_signals
    UNION ALL
    SELECT
      'repeated_questions',
      COUNT(*) FILTER (WHERE has_repeated_q)::int,
      COUNT(*) FILTER (WHERE has_repeated_q AND reached_visit)::int,
      COUNT(*) FILTER (WHERE NOT has_repeated_q)::int,
      COUNT(*) FILTER (WHERE NOT has_repeated_q AND reached_visit)::int
    FROM call_signals
    UNION ALL
    SELECT
      'high_latency_750ms_plus',
      COUNT(*) FILTER (WHERE is_high_latency)::int,
      COUNT(*) FILTER (WHERE is_high_latency AND reached_visit)::int,
      COUNT(*) FILTER (WHERE NOT is_high_latency)::int,
      COUNT(*) FILTER (WHERE NOT is_high_latency AND reached_visit)::int
    FROM call_signals
    UNION ALL
    SELECT
      'incomplete_conversation',
      COUNT(*) FILTER (WHERE is_incomplete)::int,
      COUNT(*) FILTER (WHERE is_incomplete AND reached_visit)::int,
      COUNT(*) FILTER (WHERE NOT is_incomplete)::int,
      COUNT(*) FILTER (WHERE NOT is_incomplete AND reached_visit)::int
    FROM call_signals
  `, params);

  return {
    causationDisclaimer: 'Correlation only — sample sizes in SIMULATION are small and do not prove causation without controlled experiments.',
    signals: rows.map(r => ({
      signal: r.signal,
      callsWithSignal: r.calls_with_signal,
      visitRateWithSignal: pct(r.visits_with_signal, r.calls_with_signal),
      callsWithoutSignal: r.calls_without_signal,
      visitRateWithoutSignal: pct(r.visits_without_signal, r.calls_without_signal)
    }))
  };
}

function buildDropOffDiagnostics(funnel, campaigns, rcaCountByCategory) {
  const dropOffs = [];
  for (let i = 1; i < funnel.stages.length; i++) {
    const prev = funnel.stages[i - 1];
    const curr = funnel.stages[i];
    if (curr.dropOffCount > 0) {
      dropOffs.push({
        fromStage: prev.label,
        toStage: curr.label,
        affectedLeads: curr.dropOffCount,
        dropOffRate: curr.dropOffRate,
        affectedCampaigns: campaigns.filter(c => c.totalLeads > 0).map(c => c.name),
        relatedTechnicalFailures: rcaCountByCategory,
        evidenceClassification: 'POSSIBLE_EXPLANATION',
        note: curr.key === 'call_initiated'
          ? 'Leads uploaded/validated without an initiated voice call (may be WhatsApp/walk-in/queued).'
          : curr.key === 'conversation_completed'
          ? 'Calls that connected but did not complete (check TELEPHONY_FAILURE RCA incidents).'
          : `Observed drop between ${prev.label} (${prev.count}) and ${curr.label} (${curr.count}).`
      });
    }
  }
  dropOffs.sort((a, b) => b.affectedLeads - a.affectedLeads);
  return dropOffs;
}

function generateBusinessInsights(funnel, dropOffs, campaigns, correlations) {
  const insights = [];
  if (dropOffs.length > 0) {
    const top = dropOffs[0];
    insights.push({
      observation: `Largest sequential voice drop-off is ${top.fromStage} → ${top.toStage} (${top.affectedLeads} leads, ${top.dropOffRate}%).`,
      supportingMetrics: { affectedLeads: top.affectedLeads, dropOffRate: top.dropOffRate },
      affectedCampaign: top.affectedCampaigns.slice(0, 2).join(', ') || 'All',
      potentialBusinessImpact: 'Reduces downstream qualified lead volume and scheduled site visits.',
      possibleExplanation: top.note,
      recommendedAction: 'Audit outreach timing, fallback triggers (WF-02 WhatsApp fallback), and campaign lead intent.',
      confidence: funnel.cohortSize >= 20 ? 'HIGH' : 'LOW (small cohort)'
    });
  }

  const failingCamp = campaigns.find(c => c.failureRate !== null && c.failureRate >= 25);
  if (failingCamp) {
    insights.push({
      observation: `Campaign "${failingCamp.name}" shows a ${failingCamp.failureRate}% call failure rate.`,
      supportingMetrics: { failureRate: failingCamp.failureRate, totalLeads: failingCamp.totalLeads },
      affectedCampaign: failingCamp.name,
      potentialBusinessImpact: 'Post-connection drops or failed attempts waste telephony spend and delay qualification.',
      possibleExplanation: 'Investigate linked TELEPHONY_FAILURE / API_FAILURE RCA records (not confirmed cause until human review).',
      recommendedAction: 'Review WF-02 retry spacing and run regression suite against latest prompt version.',
      confidence: 'MEDIUM'
    });
  }

  const langSignal = correlations.signals.find(s => s.signal === 'language_mismatch' && s.callsWithSignal > 0);
  if (langSignal) {
    insights.push({
      observation: `${langSignal.callsWithSignal} call(s) exhibited language mismatch signals.`,
      supportingMetrics: { callsWithSignal: langSignal.callsWithSignal, visitRateWithSignal: langSignal.visitRateWithSignal },
      affectedCampaign: 'Multilingual campaigns',
      potentialBusinessImpact: 'Language friction may correlate with lower engagement or drop-off.',
      possibleExplanation: 'Correlation observed; verify caller language preference and prompt language-lock rules.',
      recommendedAction: 'Test Hindi/Kannada scenarios in Phase 7 Agent Testing before deploying prompt changes.',
      confidence: 'LOW (correlation only)'
    });
  }

  return insights;
}

async function getBusinessFunnelAnalytics(query = {}) {
  const filters = parseAnalyticsFilters(query);
  const prevFilters = buildPreviousPeriodFilters(filters);

  const [funnel, sources, campaigns, correlations, rcaCatsRes, prevFunnel] = await Promise.all([
    computeCohortFunnel(filters),
    getSourceBreakdown(filters),
    getCampaignFunnelComparison(filters),
    getTechnicalFailureCorrelation(filters),
    getPool().query(
      `SELECT failure_category, confirmation_status, COUNT(*)::int AS count
       FROM rca_reports
       WHERE ($1 = 'ALL' OR execution_mode = $1)
       GROUP BY failure_category, confirmation_status`,
      [filters.mode]
    ),
    prevFilters ? computeCohortFunnel(prevFilters) : Promise.resolve(null)
  ]);

  const rcaSummary = rcaCatsRes.rows.map(r => ({
    category: r.failure_category,
    confirmationStatus: r.confirmation_status,
    count: r.count
  }));

  const dropOffs = buildDropOffDiagnostics(funnel, campaigns, rcaSummary);
  const insights = generateBusinessInsights(funnel, dropOffs, campaigns, correlations);

  const periodComparison = prevFunnel ? {
    currentCohortSize: funnel.cohortSize,
    previousCohortSize: prevFunnel.cohortSize,
    cohortDeltaPct: deltaPct(funnel.cohortSize, prevFunnel.cohortSize),
    currentQualifiedAll: funnel.otherChannels.totalQualifiedAllChannels,
    previousQualifiedAll: prevFunnel.otherChannels.totalQualifiedAllChannels,
    qualifiedDeltaPct: deltaPct(
      funnel.otherChannels.totalQualifiedAllChannels,
      prevFunnel.otherChannels.totalQualifiedAllChannels
    ),
    note: prevFunnel.cohortSize === 0
      ? 'No records in previous equal-length period — percentage change suppressed (NULL).'
      : 'Equal-length previous UTC period comparison.'
  } : {
    currentCohortSize: funnel.cohortSize,
    previousCohortSize: null,
    cohortDeltaPct: null,
    note: 'Previous period comparison unavailable for All Time preset.'
  };

  return {
    filters,
    generatedAt: new Date().toISOString(),
    funnel,
    dropOffs,
    sources,
    campaigns,
    correlations,
    insights,
    periodComparison
  };
}

module.exports = {
  getBusinessFunnelAnalytics,
  computeCohortFunnel,
  deltaPct
};
