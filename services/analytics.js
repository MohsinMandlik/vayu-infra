// PostgreSQL Performance Intelligence Analytics Service
// Pure SQL aggregations, NULL-safe division, consistent cohort populations, UTC timestamps.
const { getPool } = require('../lib/db');
const { isUuid } = require('./events');

const VALID_MODES = new Set(['SIMULATION', 'LIVE', 'ALL']);
const VALID_PRESETS = new Set(['today', '7d', '30d', 'all', 'custom']);

function parseAnalyticsFilters(query = {}) {
  const errors = [];

  const rawMode = query.mode !== undefined && query.mode !== ''
    ? String(query.mode).trim().toUpperCase()
    : 'SIMULATION';
  if (!VALID_MODES.has(rawMode)) {
    errors.push(`Invalid mode "${rawMode}". Allowed: SIMULATION, LIVE, ALL`);
  }

  const campaignId = query.campaign_id ? String(query.campaign_id).trim() : null;
  if (campaignId && !isUuid(campaignId)) {
    errors.push('campaign_id must be a valid UUID');
  }

  const rawPreset = query.preset !== undefined && query.preset !== ''
    ? String(query.preset).trim().toLowerCase()
    : '30d';
  if (!VALID_PRESETS.has(rawPreset)) {
    errors.push(`Invalid preset "${rawPreset}". Allowed: today, 7d, 30d, all, custom`);
  }

  const now = new Date();
  let fromIso = null;
  let toIso = null;

  if (rawPreset === 'today') {
    const startUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
    fromIso = startUtc.toISOString();
    toIso = now.toISOString();
  } else if (rawPreset === '7d') {
    fromIso = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    toIso = now.toISOString();
  } else if (rawPreset === '30d') {
    fromIso = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    toIso = now.toISOString();
  } else if (rawPreset === 'custom') {
    if (query.from) {
      const f = new Date(query.from);
      if (Number.isNaN(f.getTime())) errors.push('Invalid "from" date');
      else fromIso = f.toISOString();
    }
    if (query.to) {
      const t = new Date(query.to);
      if (Number.isNaN(t.getTime())) errors.push('Invalid "to" date');
      else {
        // If YYYY-MM-DD date only, extend to end of UTC day
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(query.to).trim())) {
          t.setUTCHours(23, 59, 59, 999);
        }
        toIso = t.toISOString();
      }
    }
    if (fromIso && toIso && new Date(fromIso) > new Date(toIso)) {
      errors.push('"from" timestamp must be earlier than or equal to "to" timestamp');
    }
  }

  if (errors.length) {
    const err = new Error(errors.join('; '));
    err.statusCode = 400;
    throw err;
  }

  return {
    mode: rawMode,
    campaignId,
    preset: rawPreset,
    from: fromIso,
    to: toIso,
    timezone: 'UTC'
  };
}

function buildWhere(filters, { alias = '', timeCol = 'created_at', includeCampaign = true, includeTime = true } = {}) {
  const pfx = alias ? `${alias}.` : '';
  const clauses = [];
  const params = [];

  if (filters.mode !== 'ALL') {
    params.push(filters.mode);
    clauses.push(`${pfx}execution_mode = $${params.length}`);
  }
  if (includeCampaign && filters.campaignId) {
    params.push(filters.campaignId);
    clauses.push(`${pfx}campaign_id = $${params.length}`);
  }
  if (includeTime && filters.from) {
    params.push(filters.from);
    clauses.push(`${pfx}${timeCol} >= $${params.length}::timestamptz`);
  }
  if (includeTime && filters.to) {
    params.push(filters.to);
    clauses.push(`${pfx}${timeCol} <= $${params.length}::timestamptz`);
  }

  return {
    sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params
  };
}

function toNumberOrNull(val) {
  if (val === null || val === undefined) return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function toInt(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function roundPct(num, den) {
  if (!den || den <= 0) return null;
  return Math.round((num / den) * 1000) / 10;
}

async function getOverviewMetrics(filters) {
  const pool = getPool();

  // Campaigns count (if specific campaign selected, scope to it; not date-filtered so active campaign still shows)
  const campWhere = buildWhere(filters, { alias: 'cam', includeCampaign: false, includeTime: false });
  const campParams = [...campWhere.params];
  let campSql = `SELECT COUNT(*)::int AS total_campaigns FROM campaigns cam ${campWhere.sql}`;
  if (filters.campaignId) {
    campParams.push(filters.campaignId);
    campSql += campWhere.sql ? ` AND cam.id = $${campParams.length}` : ` WHERE cam.id = $${campParams.length}`;
  }

  // Leads cohort metrics (qualification & site visit strictly within same leads population)
  const leadModeParam = filters.mode;
  const leadConds = [];
  const leadParams = [leadModeParam];
  if (filters.mode !== 'ALL') {
    leadConds.push(`l.execution_mode = $1`);
  }
  if (filters.campaignId) {
    leadParams.push(filters.campaignId);
    leadConds.push(`l.campaign_id = $${leadParams.length}`);
  }
  if (filters.from) {
    leadParams.push(filters.from);
    leadConds.push(`l.created_at >= $${leadParams.length}::timestamptz`);
  }
  if (filters.to) {
    leadParams.push(filters.to);
    leadConds.push(`l.created_at <= $${leadParams.length}::timestamptz`);
  }
  const leadsQueryFinal = `
    SELECT
      COUNT(*)::int AS total_leads,
      COUNT(*) FILTER (
        WHERE l.stage IN ('Qualified', 'Follow-up', 'Site Visit', 'Negotiation')
           OR EXISTS (
             SELECT 1 FROM call_events e
             WHERE e.lead_id = l.id AND e.event_type = 'lead_qualified'
               AND ($1 = 'ALL' OR e.execution_mode = $1)
           )
      )::int AS qualified_leads,
      COUNT(*) FILTER (
        WHERE l.stage IN ('Site Visit', 'Negotiation')
           OR EXISTS (
             SELECT 1 FROM call_events e
             WHERE e.lead_id = l.id AND e.event_type = 'site_visit_scheduled'
               AND ($1 = 'ALL' OR e.execution_mode = $1)
           )
      )::int AS site_visit_leads
    FROM leads l
    ${leadConds.length ? `WHERE ${leadConds.join(' AND ')}` : ''}
  `;

  // Calls metrics (explicitly distinguishing connection failures vs. post-connection failures)
  const callWhere = buildWhere(filters, { alias: 'c', timeCol: 'started_at' });
  const callsSql = `
    SELECT
      COUNT(*)::int AS total_calls,
      COUNT(*) FILTER (WHERE c.connected_at IS NOT NULL OR c.status IN ('connected', 'completed'))::int AS connected_calls,
      COUNT(*) FILTER (WHERE c.status = 'completed')::int AS completed_calls,
      COUNT(*) FILTER (WHERE c.status = 'failed')::int AS failed_calls,
      COUNT(*) FILTER (WHERE c.status = 'failed' AND c.connected_at IS NULL)::int AS connection_failures,
      COUNT(*) FILTER (WHERE c.status = 'failed' AND c.connected_at IS NOT NULL)::int AS post_connection_failures,
      ROUND(AVG(c.duration_seconds)::numeric, 2) AS avg_call_duration_sec,
      ROUND(AVG(c.avg_response_latency_ms)::numeric, 2) AS avg_response_latency_ms,
      ROUND(
        (COUNT(*) FILTER (WHERE c.connected_at IS NOT NULL OR c.status IN ('connected', 'completed'))::numeric * 100.0)
        / NULLIF(COUNT(*), 0),
        1
      ) AS connection_rate,
      ROUND(
        (COUNT(*) FILTER (WHERE c.status = 'completed')::numeric * 100.0)
        / NULLIF(COUNT(*), 0),
        1
      ) AS completion_rate,
      ROUND(
        (COUNT(*) FILTER (WHERE c.status = 'failed')::numeric * 100.0)
        / NULLIF(COUNT(*), 0),
        1
      ) AS failure_rate,
      ROUND(
        (COUNT(*) FILTER (WHERE c.status = 'failed' AND c.connected_at IS NULL)::numeric * 100.0)
        / NULLIF(COUNT(*), 0),
        1
      ) AS connection_failure_rate,
      ROUND(
        (COUNT(*) FILTER (WHERE c.status = 'failed' AND c.connected_at IS NOT NULL)::numeric * 100.0)
        / NULLIF(COUNT(*), 0),
        1
      ) AS post_connection_failure_rate
    FROM calls c
    ${callWhere.sql}
  `;

  const [campRes, leadRes, callRes] = await Promise.all([
    pool.query(campSql, campParams),
    pool.query(leadsQueryFinal, leadParams),
    pool.query(callsSql, callWhere.params)
  ]);

  const totalCampaigns = toInt(campRes.rows[0].total_campaigns);
  const totalLeads = toInt(leadRes.rows[0].total_leads);
  const qualifiedLeads = toInt(leadRes.rows[0].qualified_leads);
  const siteVisitLeads = toInt(leadRes.rows[0].site_visit_leads);
  const cRow = callRes.rows[0];
  const totalCalls = toInt(cRow.total_calls);

  return {
    totalCampaigns,
    totalLeads,
    totalCalls,
    connectedCalls: toInt(cRow.connected_calls),
    completedCalls: toInt(cRow.completed_calls),
    failedCalls: toInt(cRow.failed_calls),
    connectionFailures: toInt(cRow.connection_failures),
    postConnectionFailures: toInt(cRow.post_connection_failures),
    qualifiedLeads,
    siteVisitLeads,
    connectionRate: toNumberOrNull(cRow.connection_rate),
    completionRate: toNumberOrNull(cRow.completion_rate),
    qualificationRate: roundPct(qualifiedLeads, totalLeads),
    siteVisitConversionRate: roundPct(siteVisitLeads, totalLeads),
    failureRate: toNumberOrNull(cRow.failure_rate),
    connectionFailureRate: toNumberOrNull(cRow.connection_failure_rate),
    postConnectionFailureRate: toNumberOrNull(cRow.post_connection_failure_rate),
    avgCallDurationSec: toNumberOrNull(cRow.avg_call_duration_sec),
    avgResponseLatencyMs: toNumberOrNull(cRow.avg_response_latency_ms)
  };
}

async function getCallAnalytics(filters) {
  const pool = getPool();
  const callWhere = buildWhere(filters, { alias: 'c', timeCol: 'started_at' });

  const dailySql = `
    SELECT
      TO_CHAR(DATE_TRUNC('day', c.started_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS date,
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE c.connected_at IS NOT NULL OR c.status IN ('connected', 'completed'))::int AS connected,
      COUNT(*) FILTER (WHERE c.status = 'completed')::int AS completed,
      COUNT(*) FILTER (WHERE c.status = 'failed')::int AS failed,
      ROUND(AVG(c.duration_seconds)::numeric, 2) AS avg_duration_sec,
      ROUND(AVG(c.avg_response_latency_ms)::numeric, 2) AS avg_latency_ms
    FROM calls c
    ${callWhere.sql}
    GROUP BY 1
    ORDER BY 1 ASC
  `;

  const statusSql = `
    SELECT c.status, COUNT(*)::int AS count
    FROM calls c
    ${callWhere.sql}
    GROUP BY c.status
    ORDER BY count DESC, c.status ASC
  `;

  const failureConds = callWhere.sql
    ? `${callWhere.sql} AND c.failure_category IS NOT NULL`
    : `WHERE c.failure_category IS NOT NULL`;
  const failureSql = `
    SELECT c.failure_category, COUNT(*)::int AS count
    FROM calls c
    ${failureConds}
    GROUP BY c.failure_category
    ORDER BY count DESC, c.failure_category ASC
  `;

  const [dailyRes, statusRes, failureRes] = await Promise.all([
    pool.query(dailySql, callWhere.params),
    pool.query(statusSql, callWhere.params),
    pool.query(failureSql, callWhere.params)
  ]);

  return {
    dailyVolume: dailyRes.rows.map(r => ({
      date: r.date,
      total: toInt(r.total),
      connected: toInt(r.connected),
      completed: toInt(r.completed),
      failed: toInt(r.failed),
      avgDurationSec: toNumberOrNull(r.avg_duration_sec),
      avgLatencyMs: toNumberOrNull(r.avg_latency_ms)
    })),
    statusDistribution: statusRes.rows.map(r => ({
      status: r.status,
      count: toInt(r.count)
    })),
    failureDistribution: failureRes.rows.map(r => ({
      category: r.failure_category,
      count: toInt(r.count)
    }))
  };
}

async function getConversionFunnel(filters) {
  const pool = getPool();
  const leadConds = [];
  const params = [filters.mode];
  if (filters.mode !== 'ALL') {
    leadConds.push(`l.execution_mode = $1`);
  }
  if (filters.campaignId) {
    params.push(filters.campaignId);
    leadConds.push(`l.campaign_id = $${params.length}`);
  }
  if (filters.from) {
    params.push(filters.from);
    leadConds.push(`l.created_at >= $${params.length}::timestamptz`);
  }
  if (filters.to) {
    params.push(filters.to);
    leadConds.push(`l.created_at <= $${params.length}::timestamptz`);
  }

  const sql = `
    WITH cohort AS (
      SELECT l.id, l.stage
      FROM leads l
      ${leadConds.length ? `WHERE ${leadConds.join(' AND ')}` : ''}
    ),
    call_flags AS (
      SELECT
        c.lead_id,
        TRUE AS initiated,
        BOOL_OR(c.connected_at IS NOT NULL OR c.status IN ('connected', 'completed')) AS connected,
        BOOL_OR(c.status = 'completed') AS completed
      FROM calls c
      JOIN cohort co ON co.id = c.lead_id
      WHERE ($1 = 'ALL' OR c.execution_mode = $1)
      GROUP BY c.lead_id
    ),
    event_flags AS (
      SELECT
        e.lead_id,
        BOOL_OR(e.event_type = 'call_initiated') AS ev_initiated,
        BOOL_OR(e.event_type = 'call_connected') AS ev_connected,
        BOOL_OR(e.event_type = 'call_completed') AS ev_completed,
        BOOL_OR(e.event_type = 'lead_qualified') AS ev_qualified,
        BOOL_OR(e.event_type = 'site_visit_scheduled') AS ev_visit
      FROM call_events e
      JOIN cohort co ON co.id = e.lead_id
      WHERE ($1 = 'ALL' OR e.execution_mode = $1)
      GROUP BY e.lead_id
    )
    SELECT
      COUNT(*)::int AS lead_uploaded,
      COUNT(*) FILTER (WHERE COALESCE(cf.initiated, FALSE) OR COALESCE(ef.ev_initiated, FALSE))::int AS call_initiated,
      COUNT(*) FILTER (
        WHERE (COALESCE(cf.initiated, FALSE) OR COALESCE(ef.ev_initiated, FALSE))
          AND (COALESCE(cf.connected, FALSE) OR COALESCE(ef.ev_connected, FALSE))
      )::int AS call_connected,
      COUNT(*) FILTER (
        WHERE (COALESCE(cf.connected, FALSE) OR COALESCE(ef.ev_connected, FALSE))
          AND (COALESCE(cf.completed, FALSE) OR COALESCE(ef.ev_completed, FALSE))
      )::int AS conversation_completed,
      -- Strictly sequential voice-path qualification (must have completed a conversation)
      COUNT(*) FILTER (
        WHERE (COALESCE(cf.completed, FALSE) OR COALESCE(ef.ev_completed, FALSE))
          AND (co.stage IN ('Qualified', 'Follow-up', 'Site Visit', 'Negotiation') OR COALESCE(ef.ev_qualified, FALSE))
      )::int AS qualified_via_voice,
      -- Strictly sequential voice-path site visit (must have completed conversation & qualified)
      COUNT(*) FILTER (
        WHERE (COALESCE(cf.completed, FALSE) OR COALESCE(ef.ev_completed, FALSE))
          AND (co.stage IN ('Site Visit', 'Negotiation') OR COALESCE(ef.ev_visit, FALSE))
      )::int AS site_visit_via_voice,
      -- Non-voice / cross-channel outcomes tracked SEPARATELY (never mixed into sequential funnel)
      COUNT(*) FILTER (
        WHERE NOT (COALESCE(cf.completed, FALSE) OR COALESCE(ef.ev_completed, FALSE))
          AND (co.stage IN ('Qualified', 'Follow-up', 'Site Visit', 'Negotiation') OR COALESCE(ef.ev_qualified, FALSE))
      )::int AS qualified_other_channels,
      COUNT(*) FILTER (
        WHERE NOT (COALESCE(cf.completed, FALSE) OR COALESCE(ef.ev_completed, FALSE))
          AND (co.stage IN ('Site Visit', 'Negotiation') OR COALESCE(ef.ev_visit, FALSE))
      )::int AS site_visit_other_channels,
      COUNT(*) FILTER (WHERE co.stage IN ('Qualified', 'Follow-up', 'Site Visit', 'Negotiation') OR COALESCE(ef.ev_qualified, FALSE))::int AS total_qualified_all_channels,
      COUNT(*) FILTER (WHERE co.stage IN ('Site Visit', 'Negotiation') OR COALESCE(ef.ev_visit, FALSE))::int AS total_site_visits_all_channels
    FROM cohort co
    LEFT JOIN call_flags cf ON cf.lead_id = co.id
    LEFT JOIN event_flags ef ON ef.lead_id = co.id
  `;

  const { rows } = await pool.query(sql, params);
  const r = rows[0];
  const rawStages = [
    { key: 'lead_uploaded', label: 'Lead Uploaded', count: toInt(r.lead_uploaded) },
    { key: 'call_initiated', label: 'Call Initiated', count: toInt(r.call_initiated) },
    { key: 'call_connected', label: 'Call Connected', count: toInt(r.call_connected) },
    { key: 'conversation_completed', label: 'Conversation Completed', count: toInt(r.conversation_completed) },
    { key: 'qualified', label: 'Qualified (Post-Voice)', count: toInt(r.qualified_via_voice) },
    { key: 'site_visit_scheduled', label: 'Site Visit Scheduled (Post-Voice)', count: toInt(r.site_visit_via_voice) }
  ];

  const baseCount = rawStages[0].count;
  const stages = rawStages.map((s, idx) => {
    const prevCount = idx === 0 ? s.count : rawStages[idx - 1].count;
    return {
      ...s,
      stepConversionRate: idx === 0 ? (s.count > 0 ? 100 : null) : roundPct(s.count, prevCount),
      overallConversionRate: roundPct(s.count, baseCount),
      dropOffCount: idx === 0 ? 0 : Math.max(0, prevCount - s.count)
    };
  });

  return {
    cohortSize: baseCount,
    sequentialChannel: 'VOICE_CALL',
    stages,
    otherChannels: {
      qualifiedWithoutCompletedCall: toInt(r.qualified_other_channels),
      siteVisitsWithoutCompletedCall: toInt(r.site_visit_other_channels),
      totalQualifiedAllChannels: toInt(r.total_qualified_all_channels),
      totalSiteVisitsAllChannels: toInt(r.total_site_visits_all_channels)
    }
  };
}

async function getCampaignAnalytics(filters) {
  const pool = getPool();
  const params = [filters.mode];
  const campConds = [];
  if (filters.mode !== 'ALL') campConds.push(`cam.execution_mode = $1`);
  if (filters.campaignId) {
    params.push(filters.campaignId);
    campConds.push(`cam.id = $${params.length}`);
  }

  let leadDateFilter = '';
  let callDateFilter = '';
  if (filters.from) {
    params.push(filters.from);
    leadDateFilter += ` AND l.created_at >= $${params.length}::timestamptz`;
    callDateFilter += ` AND c.started_at >= $${params.length}::timestamptz`;
  }
  if (filters.to) {
    params.push(filters.to);
    leadDateFilter += ` AND l.created_at <= $${params.length}::timestamptz`;
    callDateFilter += ` AND c.started_at <= $${params.length}::timestamptz`;
  }

  const sql = `
    WITH lead_stats AS (
      SELECT
        l.campaign_id,
        COUNT(*)::int AS total_leads,
        COUNT(*) FILTER (WHERE l.stage IN ('Qualified', 'Follow-up', 'Site Visit', 'Negotiation'))::int AS qualified_leads,
        COUNT(*) FILTER (WHERE l.stage IN ('Site Visit', 'Negotiation'))::int AS site_visit_leads
      FROM leads l
      WHERE ($1 = 'ALL' OR l.execution_mode = $1) ${leadDateFilter}
      GROUP BY l.campaign_id
    ),
    call_stats AS (
      SELECT
        c.campaign_id,
        COUNT(*)::int AS total_calls,
        COUNT(*) FILTER (WHERE c.connected_at IS NOT NULL OR c.status IN ('connected', 'completed'))::int AS connected_calls,
        COUNT(*) FILTER (WHERE c.status = 'completed')::int AS completed_calls,
        COUNT(*) FILTER (WHERE c.status = 'failed')::int AS failed_calls,
        ROUND(AVG(c.duration_seconds)::numeric, 2) AS avg_duration_sec,
        ROUND(AVG(c.avg_response_latency_ms)::numeric, 2) AS avg_latency_ms
      FROM calls c
      WHERE ($1 = 'ALL' OR c.execution_mode = $1) ${callDateFilter}
      GROUP BY c.campaign_id
    ),
    failure_stats AS (
      SELECT
        c.campaign_id,
        jsonb_object_agg(c.failure_category, c.cnt) AS failures_by_category
      FROM (
        SELECT campaign_id, failure_category, COUNT(*)::int AS cnt
        FROM calls c
        WHERE c.failure_category IS NOT NULL
          AND ($1 = 'ALL' OR c.execution_mode = $1) ${callDateFilter}
        GROUP BY campaign_id, failure_category
      ) c
      GROUP BY c.campaign_id
    )
    SELECT
      cam.id,
      cam.campaign_code,
      cam.name,
      cam.source_channel,
      cam.target_project,
      cam.default_language,
      cam.execution_mode,
      cam.status,
      COALESCE(ls.total_leads, 0)::int AS total_leads,
      COALESCE(ls.qualified_leads, 0)::int AS qualified_leads,
      COALESCE(ls.site_visit_leads, 0)::int AS site_visit_leads,
      COALESCE(cs.total_calls, 0)::int AS total_calls,
      COALESCE(cs.connected_calls, 0)::int AS connected_calls,
      COALESCE(cs.completed_calls, 0)::int AS completed_calls,
      COALESCE(cs.failed_calls, 0)::int AS failed_calls,
      cs.avg_duration_sec,
      cs.avg_latency_ms,
      COALESCE(fs.failures_by_category, '{}'::jsonb) AS failures_by_category
    FROM campaigns cam
    LEFT JOIN lead_stats ls ON ls.campaign_id = cam.id
    LEFT JOIN call_stats cs ON cs.campaign_id = cam.id
    LEFT JOIN failure_stats fs ON fs.campaign_id = cam.id
    ${campConds.length ? `WHERE ${campConds.join(' AND ')}` : ''}
    ORDER BY total_leads DESC, cam.created_at DESC
  `;

  const { rows } = await pool.query(sql, params);
  return rows.map(r => {
    const totalLeads = toInt(r.total_leads);
    const totalCalls = toInt(r.total_calls);
    const connectedCalls = toInt(r.connected_calls);
    const completedCalls = toInt(r.completed_calls);
    const failedCalls = toInt(r.failed_calls);
    const qualifiedLeads = toInt(r.qualified_leads);
    const siteVisitLeads = toInt(r.site_visit_leads);
    return {
      id: r.id,
      campaignCode: r.campaign_code,
      name: r.name,
      sourceChannel: r.source_channel,
      targetProject: r.target_project,
      defaultLanguage: r.default_language,
      executionMode: r.execution_mode,
      status: r.status,
      totalLeads,
      totalCalls,
      connectedCalls,
      completedCalls,
      failedCalls,
      qualifiedLeads,
      siteVisitLeads,
      connectionRate: roundPct(connectedCalls, totalCalls),
      completionRate: roundPct(completedCalls, totalCalls),
      failureRate: roundPct(failedCalls, totalCalls),
      qualificationRate: roundPct(qualifiedLeads, totalLeads),
      siteVisitConversionRate: roundPct(siteVisitLeads, totalLeads),
      avgDurationSec: toNumberOrNull(r.avg_duration_sec),
      avgLatencyMs: toNumberOrNull(r.avg_latency_ms),
      failuresByCategory: r.failures_by_category || {}
    };
  });
}

async function getDashboardSummary(filters) {
  const [overview, callAnalytics, funnel, campaigns] = await Promise.all([
    getOverviewMetrics(filters),
    getCallAnalytics(filters),
    getConversionFunnel(filters),
    getCampaignAnalytics(filters)
  ]);

  return {
    filters,
    generatedAt: new Date().toISOString(),
    overview,
    callAnalytics,
    funnel,
    campaigns
  };
}

module.exports = {
  parseAnalyticsFilters,
  getOverviewMetrics,
  getCallAnalytics,
  getConversionFunnel,
  getCampaignAnalytics,
  getDashboardSummary
};
