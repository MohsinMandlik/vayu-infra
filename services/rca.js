// Phase 5: Root Cause Analysis (RCA) Engine
// - 9 exact failure categories
// - Auto-detection from actual calls, call_events, transcripts & evaluation_results
// - Strict human confirmation gate (system NEVER auto-marks confirmation_status = 'CONFIRMED')
// - Duplicate prevention via source_fingerprint
// - Investigation status workflow & resolution time metrics
const crypto = require('crypto');
const { getPool } = require('../lib/db');
const { normalizeExecutionMode } = require('../lib/config');
const { isUuid } = require('./events');

const FAILURE_CATEGORIES = [
  'STT_FAILURE',
  'TTS_FAILURE',
  'LLM_RESPONSE_FAILURE',
  'PROMPT_FAILURE',
  'WORKFLOW_FAILURE',
  'API_FAILURE',
  'CRM_SYNC_FAILURE',
  'TELEPHONY_FAILURE',
  'DATABASE_FAILURE'
];

const SEVERITIES = new Set(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
const RETEST_STATUSES = new Set(['PENDING', 'PASSED', 'FAILED', 'NOT_REQUIRED']);
const INVESTIGATION_STATUSES = new Set(['OPEN', 'INVESTIGATING', 'RESOLVED', 'CLOSED']);

const ALLOWED_TRANSITIONS = {
  OPEN: new Set(['INVESTIGATING', 'RESOLVED', 'CLOSED']),
  INVESTIGATING: new Set(['OPEN', 'RESOLVED', 'CLOSED']),
  RESOLVED: new Set(['INVESTIGATING', 'CLOSED']),
  CLOSED: new Set(['INVESTIGATING'])
};

// Maps short Phase 2/3 error categories to canonical Phase 5 categories
function normalizeFailureCategory(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (FAILURE_CATEGORIES.includes(s)) return s;
  const map = {
    STT: 'STT_FAILURE',
    TTS: 'TTS_FAILURE',
    LLM: 'LLM_RESPONSE_FAILURE',
    PROMPT: 'PROMPT_FAILURE',
    WORKFLOW: 'WORKFLOW_FAILURE',
    API: 'API_FAILURE',
    CRM_SYNC: 'CRM_SYNC_FAILURE',
    TELEPHONY: 'TELEPHONY_FAILURE',
    DATABASE: 'DATABASE_FAILURE'
  };
  return map[s] || null;
}

function makeIncidentCode() {
  const ts = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rnd = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `RCA-${ts}-${rnd}`;
}

function mapEvaluatorCriterionToCategory(criterion) {
  if (criterion === 'incorrect_responses') return 'LLM_RESPONSE_FAILURE';
  if (criterion === 'language_detection_accuracy') return 'PROMPT_FAILURE';
  if (criterion === 'repeated_questions') return 'PROMPT_FAILURE';
  if (criterion === 'lead_qualification_accuracy') return 'PROMPT_FAILURE';
  if (criterion === 'customer_intent_recognition') return 'PROMPT_FAILURE';
  if (criterion === 'interruption_handling') return 'STT_FAILURE';
  if (criterion === 'conversation_flow') return 'PROMPT_FAILURE';
  if (criterion === 'conversation_completion') return 'TELEPHONY_FAILURE';
  return 'PROMPT_FAILURE';
}

function businessImpactFor(category, severity) {
  if (category === 'TELEPHONY_FAILURE') return 'Dropped/failed call prevents lead qualification and lowers site-visit conversion.';
  if (category === 'STT_FAILURE' || category === 'TTS_FAILURE') return 'Degraded audio experience risks caller hang-up and missed booking intent.';
  if (category === 'LLM_RESPONSE_FAILURE') return 'Policy/response defect creates compliance risk and loss of buyer trust.';
  if (category === 'CRM_SYNC_FAILURE') return 'Missed lead updates delay salesperson follow-up and distort pipeline reporting.';
  if (category === 'DATABASE_FAILURE') return 'Telemetry or lead persistence failure impacts SLA auditing and analytics.';
  if (category === 'WORKFLOW_FAILURE' || category === 'API_FAILURE') return 'Automation gap increases manual handling overhead and speed-to-lead latency.';
  return severity === 'HIGH' || severity === 'CRITICAL'
    ? 'Qualification gap directly reduces site-visit booking conversion.'
    : 'Minor conversation quality friction; monitor for recurring pattern.';
}

async function createIncident(input = {}) {
  const category = normalizeFailureCategory(input.failure_category);
  if (!category) {
    const err = new Error(`Invalid failure_category "${input.failure_category}". Allowed: ${FAILURE_CATEGORIES.join(', ')}`);
    err.statusCode = 400;
    throw err;
  }

  // Strict guard: never allow auto-creation with CONFIRMED status
  if (String(input.confirmation_status || 'UNCONFIRMED').toUpperCase() === 'CONFIRMED') {
    const err = new Error('Incidents cannot be created directly as CONFIRMED. Use the human confirmation endpoint.');
    err.statusCode = 400;
    throw err;
  }

  const severity = SEVERITIES.has(String(input.severity || 'MEDIUM').toUpperCase())
    ? String(input.severity || 'MEDIUM').toUpperCase()
    : 'MEDIUM';
  const mode = input.execution_mode ? normalizeExecutionMode(input.execution_mode) : 'SIMULATION';
  const callId = input.call_id && isUuid(input.call_id) ? input.call_id : null;
  const campaignId = input.campaign_id && isUuid(input.campaign_id) ? input.campaign_id : null;
  const eventId = input.event_id && isUuid(input.event_id) ? input.event_id : null;
  const suspected = String(input.suspected_root_cause || '').trim();
  const description = String(input.issue_description || '').trim();

  if (!description || !suspected) {
    const err = new Error('issue_description and suspected_root_cause are required');
    err.statusCode = 400;
    throw err;
  }

  const evidence = Array.isArray(input.supporting_evidence) ? input.supporting_evidence : [];
  const fingerprint = input.source_fingerprint ? String(input.source_fingerprint).slice(0, 192) : null;

  const pool = getPool();
  if (fingerprint) {
    const existing = await pool.query('SELECT * FROM rca_reports WHERE source_fingerprint = $1', [fingerprint]);
    if (existing.rows.length) {
      return { created: false, duplicate: true, incident: existing.rows[0] };
    }
  }

  const { rows } = await pool.query(
    `INSERT INTO rca_reports (
       incident_code, call_id, campaign_id, event_id, execution_mode,
       failure_category, issue_description, expected_behavior, actual_behavior,
       supporting_evidence, suspected_root_cause, confirmation_status,
       severity, business_impact, recommended_action, retest_status,
       investigation_status, source_fingerprint
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,'UNCONFIRMED',$12,$13,$14,'PENDING','OPEN',$15)
     RETURNING *`,
    [
      makeIncidentCode(),
      callId,
      campaignId,
      eventId,
      mode,
      category,
      description,
      input.expected_behavior || 'Normal call execution and qualification completion.',
      input.actual_behavior || description,
      JSON.stringify(evidence),
      suspected,
      severity,
      input.business_impact || businessImpactFor(category, severity),
      input.recommended_action || 'Inspect call logs, transcript, and active prompt version; verify fix via retest.',
      fingerprint
    ]
  );

  return { created: true, duplicate: false, incident: rows[0] };
}

async function detectAndDraftIncidents({ mode = 'SIMULATION', campaignId = null } = {}) {
  const pool = getPool();
  const safeMode = normalizeExecutionMode(mode);
  const created = [];
  let duplicatesSkipped = 0;

  // 1. Failed calls from `calls` table
  const callParams = [safeMode];
  let callCond = 'c.execution_mode = $1 AND c.status = \'failed\'';
  if (campaignId && isUuid(campaignId)) {
    callParams.push(campaignId);
    callCond += ` AND c.campaign_id = $${callParams.length}`;
  }
  const { rows: failedCalls } = await pool.query(
    `SELECT c.*, l.name AS lead_name FROM calls c LEFT JOIN leads l ON l.id = c.lead_id WHERE ${callCond}`,
    callParams
  );

  for (const c of failedCalls) {
    const category = normalizeFailureCategory(c.failure_category) || 'TELEPHONY_FAILURE';
    const isPostConn = c.connected_at !== null;
    const evidence = [
      { source: 'calls', call_id: c.id, call_ref: c.call_ref, status: c.status, error_code: c.error_code, error_message: c.error_message, duration_seconds: Number(c.duration_seconds) },
      { source: 'connection_state', connected: isPostConn, failure_phase: isPostConn ? 'POST_CONNECTION' : 'PRE_CONNECTION' }
    ];
    const res = await createIncident({
      call_id: c.id,
      campaign_id: c.campaign_id,
      execution_mode: c.execution_mode,
      failure_category: category,
      severity: 'HIGH',
      issue_description: `Call ${c.call_ref || c.id} failed (${isPostConn ? 'dropped after connect' : 'failed to connect'}): ${c.error_code || 'UNKNOWN'}.`,
      expected_behavior: 'Call connects and completes qualification or gracefully falls back to WhatsApp.',
      actual_behavior: `Call status=failed, duration=${c.duration_seconds}s, error=${c.error_message || c.error_code || 'unknown'}.`,
      supporting_evidence: evidence,
      suspected_root_cause: `Suspected ${category}: ${c.error_message || c.error_code || 'unclassified call drop'} (requires human log verification).`,
      recommended_action: 'Review telephony/provider trace logs, verify retry queue (WF-02 2x retry), and retest.',
      source_fingerprint: `call_failed:${c.id}`
    });
    if (res.created) created.push(res.incident);
    else duplicatesSkipped++;
  }

  // 2. Technical error events (`workflow_error` or `error_category IS NOT NULL`)
  const evParams = [safeMode];
  let evCond = `e.execution_mode = $1 AND (e.event_type = 'workflow_error' OR e.error_category IS NOT NULL)`;
  if (campaignId && isUuid(campaignId)) {
    evParams.push(campaignId);
    evCond += ` AND e.campaign_id = $${evParams.length}`;
  }
  const { rows: errEvents } = await pool.query(
    `SELECT e.* FROM call_events e WHERE ${evCond} ORDER BY e.occurred_at DESC LIMIT 100`,
    evParams
  );

  for (const e of errEvents) {
    // Avoid duplicating a call_failed event already drafted from `calls` table
    if (e.event_type === 'call_failed' && e.call_id) {
      const existsCall = await pool.query('SELECT id FROM rca_reports WHERE source_fingerprint = $1', [`call_failed:${e.call_id}`]);
      if (existsCall.rows.length) {
        duplicatesSkipped++;
        continue;
      }
    }
    const category = normalizeFailureCategory(e.error_category) || 'WORKFLOW_FAILURE';
    const res = await createIncident({
      call_id: e.call_id,
      campaign_id: e.campaign_id,
      event_id: e.id,
      execution_mode: e.execution_mode,
      failure_category: category,
      severity: e.event_type === 'workflow_error' ? 'HIGH' : 'MEDIUM',
      issue_description: `Detected ${e.event_type} event from ${e.event_source} (${category}).`,
      expected_behavior: 'Event completes without error category.',
      actual_behavior: JSON.stringify(e.payload || {}),
      supporting_evidence: [{ source: 'call_events', event_id: e.id, event_type: e.event_type, occurred_at: e.occurred_at, payload: e.payload }],
      suspected_root_cause: `Suspected ${category} emitted by ${e.event_source} (awaiting human investigation).`,
      source_fingerprint: `event:${e.id}`
    });
    if (res.created) created.push(res.incident);
    else duplicatesSkipped++;
  }

  // 3. Evaluator-detected issues (HIGH or MEDIUM only, mapped as UNCONFIRMED suspected incidents)
  const evalParams = [safeMode];
  let evalCond = 'er.execution_mode = $1';
  if (campaignId && isUuid(campaignId)) {
    evalParams.push(campaignId);
    evalCond += ` AND c.campaign_id = $${evalParams.length}`;
  }
  const { rows: evalRows } = await pool.query(
    `SELECT er.*, c.call_ref, c.campaign_id
     FROM evaluation_results er
     JOIN calls c ON c.id = er.call_id
     WHERE ${evalCond}`,
    evalParams
  );

  for (const er of evalRows) {
    const issues = Array.isArray(er.identified_issues) ? er.identified_issues : [];
    for (const iss of issues) {
      if (iss.severity !== 'HIGH' && iss.severity !== 'MEDIUM') continue;
      // Avoid creating duplicate TELEPHONY_FAILURE for same failed call already drafted above
      const category = mapEvaluatorCriterionToCategory(iss.criterion);
      if (category === 'TELEPHONY_FAILURE') {
        const existsCall = await pool.query('SELECT id FROM rca_reports WHERE source_fingerprint = $1', [`call_failed:${er.call_id}`]);
        if (existsCall.rows.length) {
          duplicatesSkipped++;
          continue;
        }
      }
      const fp = `eval:${er.call_id}:${iss.criterion}`;
      const res = await createIncident({
        call_id: er.call_id,
        campaign_id: er.campaign_id,
        execution_mode: er.execution_mode,
        failure_category: category,
        severity: iss.severity === 'HIGH' ? 'HIGH' : 'MEDIUM',
        issue_description: `[Evaluator Signal] ${iss.criterion}: ${iss.description}`,
        expected_behavior: iss.expectedBehavior || 'Meet conversation quality standard.',
        actual_behavior: iss.actualBehavior || iss.description,
        supporting_evidence: [
          { source: 'evaluation_results', evaluation_id: er.id, evaluator_status: iss.status, criterion: iss.criterion },
          ...(Array.isArray(iss.evidence) ? iss.evidence.map(q => ({ source: 'transcript', ...q })) : [])
        ],
        suspected_root_cause: `Suspected ${category} surfaced by deterministic evaluator (NOT yet confirmed by human investigator).`,
        recommended_action: iss.recommendedImprovement || 'Review transcript evidence and prompt version; retest after fix.',
        source_fingerprint: fp
      });
      if (res.created) created.push(res.incident);
      else duplicatesSkipped++;
    }
  }

  return {
    mode: safeMode,
    createdCount: created.length,
    duplicatesSkipped,
    incidents: created
  };
}

async function confirmIncidentRootCause(incidentId, { confirmed_root_cause, confirmed_by, confirmation_status = 'CONFIRMED', investigation_notes = null } = {}) {
  if (!isUuid(incidentId)) {
    const err = new Error('incident_id must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }
  const status = String(confirmation_status || 'CONFIRMED').toUpperCase();
  if (status !== 'CONFIRMED' && status !== 'REJECTED') {
    const err = new Error('confirmation_status must be CONFIRMED or REJECTED');
    err.statusCode = 400;
    throw err;
  }
  const reviewer = String(confirmed_by || '').trim();
  const rootCause = String(confirmed_root_cause || '').trim();

  if (!reviewer) {
    const err = new Error('confirmed_by (human investigator name/ID) is required');
    err.statusCode = 400;
    throw err;
  }
  if (status === 'CONFIRMED' && !rootCause) {
    const err = new Error('confirmed_root_cause is required when marking an incident CONFIRMED');
    err.statusCode = 400;
    throw err;
  }

  const pool = getPool();
  const { rows } = await pool.query(
    `UPDATE rca_reports
     SET confirmation_status = $2::varchar,
         confirmed_root_cause = CASE WHEN $2::text = 'CONFIRMED' THEN $3 ELSE confirmed_root_cause END,
         confirmed_by = $4,
         confirmed_at = NOW(),
         investigation_notes = COALESCE($5, investigation_notes),
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [incidentId, status, rootCause || null, reviewer, investigation_notes]
  );
  if (!rows.length) {
    const err = new Error('RCA incident not found');
    err.statusCode = 404;
    throw err;
  }
  return rows[0];
}

async function updateIncidentStatus(incidentId, { investigation_status, retest_status, investigation_notes } = {}) {
  if (!isUuid(incidentId)) {
    const err = new Error('incident_id must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }
  const pool = getPool();
  const curRes = await pool.query('SELECT * FROM rca_reports WHERE id = $1', [incidentId]);
  if (!curRes.rows.length) {
    const err = new Error('RCA incident not found');
    err.statusCode = 404;
    throw err;
  }
  const current = curRes.rows[0];
  let nextStatus = current.investigation_status;

  if (investigation_status !== undefined) {
    const candidate = String(investigation_status).trim().toUpperCase();
    if (!INVESTIGATION_STATUSES.has(candidate)) {
      const err = new Error(`Invalid investigation_status "${candidate}"`);
      err.statusCode = 400;
      throw err;
    }
    if (candidate !== current.investigation_status) {
      if (!ALLOWED_TRANSITIONS[current.investigation_status].has(candidate)) {
        const err = new Error(`Invalid status transition: ${current.investigation_status} -> ${candidate}`);
        err.statusCode = 409;
        throw err;
      }
      nextStatus = candidate;
    }
  }

  let nextRetest = current.retest_status;
  if (retest_status !== undefined) {
    const rc = String(retest_status).trim().toUpperCase();
    if (!RETEST_STATUSES.has(rc)) {
      const err = new Error(`Invalid retest_status "${rc}"`);
      err.statusCode = 400;
      throw err;
    }
    nextRetest = rc;
  }

  const { rows } = await pool.query(
    `UPDATE rca_reports
     SET investigation_status = $2::varchar,
         retest_status = $3,
         investigation_notes = COALESCE($4, investigation_notes),
         resolved_at = CASE
           WHEN $2::text IN ('RESOLVED', 'CLOSED') AND resolved_at IS NULL THEN NOW()
           WHEN $2::text IN ('OPEN', 'INVESTIGATING') THEN NULL
           ELSE resolved_at
         END,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [incidentId, nextStatus, nextRetest, investigation_notes !== undefined ? String(investigation_notes) : null]
  );
  return rows[0];
}

async function listIncidents({ mode = 'SIMULATION', campaignId = null, category = null, status = null, limit = 100 } = {}) {
  const pool = getPool();
  const params = [];
  const conds = [];
  const safeMode = String(mode || 'SIMULATION').toUpperCase();
  if (safeMode !== 'ALL') {
    params.push(normalizeExecutionMode(safeMode));
    conds.push(`r.execution_mode = $${params.length}`);
  }
  if (campaignId && isUuid(campaignId)) {
    params.push(campaignId);
    conds.push(`r.campaign_id = $${params.length}`);
  }
  if (category) {
    const norm = normalizeFailureCategory(category);
    if (!norm) {
      const err = new Error(`Invalid failure_category "${category}"`);
      err.statusCode = 400;
      throw err;
    }
    params.push(norm);
    conds.push(`r.failure_category = $${params.length}`);
  }
  if (status) {
    const st = String(status).toUpperCase();
    if (!INVESTIGATION_STATUSES.has(st)) {
      const err = new Error(`Invalid investigation_status "${status}"`);
      err.statusCode = 400;
      throw err;
    }
    params.push(st);
    conds.push(`r.investigation_status = $${params.length}`);
  }
  params.push(Math.min(Math.max(Number(limit) || 100, 1), 200));

  const { rows } = await pool.query(
    `SELECT r.*, c.call_ref, cam.name AS campaign_name
     FROM rca_reports r
     LEFT JOIN calls c ON c.id = r.call_id
     LEFT JOIN campaigns cam ON cam.id = r.campaign_id
     ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
     ORDER BY r.created_at DESC
     LIMIT $${params.length}`,
    params
  );
  return rows;
}

async function getRcaDashboard({ mode = 'SIMULATION', campaignId = null } = {}) {
  const pool = getPool();
  const params = [];
  const conds = [];
  const safeMode = String(mode || 'SIMULATION').toUpperCase();
  if (safeMode !== 'ALL') {
    params.push(normalizeExecutionMode(safeMode));
    conds.push(`r.execution_mode = $${params.length}`);
  }
  if (campaignId && isUuid(campaignId)) {
    params.push(campaignId);
    conds.push(`r.campaign_id = $${params.length}`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

  const [summaryRes, catRes, trendRes, repeatedRes, incidents] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(*)::int AS total_incidents,
        COUNT(*) FILTER (WHERE r.investigation_status IN ('OPEN', 'INVESTIGATING'))::int AS open_incidents,
        COUNT(*) FILTER (WHERE r.severity IN ('HIGH', 'CRITICAL'))::int AS high_severity_incidents,
        COUNT(*) FILTER (WHERE r.confirmation_status = 'CONFIRMED')::int AS human_confirmed_incidents,
        COUNT(*) FILTER (WHERE r.confirmation_status = 'UNCONFIRMED')::int AS unconfirmed_incidents,
        ROUND(AVG(EXTRACT(EPOCH FROM (r.resolved_at - r.created_at)) / 3600.0)
          FILTER (WHERE r.resolved_at IS NOT NULL)::numeric, 2) AS avg_resolution_hours
      FROM rca_reports r ${where}
    `, params),
    pool.query(`
      SELECT r.failure_category AS category, COUNT(*)::int AS count
      FROM rca_reports r ${where}
      GROUP BY r.failure_category
      ORDER BY count DESC, r.failure_category ASC
    `, params),
    pool.query(`
      SELECT TO_CHAR(DATE_TRUNC('day', r.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS date,
             COUNT(*)::int AS count
      FROM rca_reports r ${where}
      GROUP BY 1 ORDER BY 1 ASC
    `, params),
    pool.query(`
      SELECT r.failure_category AS category, r.campaign_id, cam.name AS campaign_name, COUNT(*)::int AS occurrences
      FROM rca_reports r
      LEFT JOIN campaigns cam ON cam.id = r.campaign_id
      ${where}
      GROUP BY r.failure_category, r.campaign_id, cam.name
      HAVING COUNT(*) > 1
      ORDER BY occurrences DESC
    `, params),
    listIncidents({ mode: safeMode, campaignId, limit: 100 })
  ]);

  const s = summaryRes.rows[0];
  return {
    metrics: {
      totalIncidents: s.total_incidents,
      openIncidents: s.open_incidents,
      highSeverityIncidents: s.high_severity_incidents,
      humanConfirmedIncidents: s.human_confirmed_incidents,
      unconfirmedIncidents: s.unconfirmed_incidents,
      avgResolutionHours: s.avg_resolution_hours !== null ? Number(s.avg_resolution_hours) : null,
      repeatedGroups: repeatedRes.rows.length
    },
    categoryDistribution: catRes.rows,
    incidentTrends: trendRes.rows,
    repeatedIncidents: repeatedRes.rows,
    incidents
  };
}

module.exports = {
  FAILURE_CATEGORIES,
  ALLOWED_TRANSITIONS,
  normalizeFailureCategory,
  createIncident,
  detectAndDraftIncidents,
  confirmIncidentRootCause,
  updateIncidentStatus,
  listIncidents,
  getRcaDashboard
};
