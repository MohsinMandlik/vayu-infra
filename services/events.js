// Structured lifecycle event validation & persistence service
const crypto = require('crypto');
const { getPool } = require('../lib/db');
const { getConfig, normalizeExecutionMode } = require('../lib/config');
const { logger } = require('../lib/logger');

const VALID_EVENT_TYPES = new Set([
  'lead_uploaded',
  'lead_validated',
  'call_initiated',
  'call_connected',
  'call_failed',
  'call_completed',
  'conversation_evaluated',
  'lead_qualified',
  'site_visit_scheduled',
  'follow_up_initiated',
  'opt_out_stop',
  'escalation_triggered',
  'nurture_step_sent',
  'message_deferred_daily_cap',
  'workflow_error'
]);

const VALID_ERROR_CATEGORIES = new Set([
  'STT', 'TTS', 'LLM', 'PROMPT', 'WORKFLOW', 'API', 'CRM_SYNC', 'TELEPHONY', 'DATABASE'
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(val) {
  return typeof val === 'string' && UUID_RE.test(val);
}

function validateEventInput(input = {}) {
  const errors = [];
  const eventType = String(input.event_type || input.eventType || '').trim();
  if (!VALID_EVENT_TYPES.has(eventType)) {
    errors.push(`Invalid event_type "${eventType}". Allowed: ${Array.from(VALID_EVENT_TYPES).join(', ')}`);
  }

  const errorCategoryRaw = input.error_category || input.errorCategory || null;
  const errorCategory = errorCategoryRaw ? String(errorCategoryRaw).trim().toUpperCase() : null;
  if (errorCategory && !VALID_ERROR_CATEGORIES.has(errorCategory)) {
    errors.push(`Invalid error_category "${errorCategory}". Allowed: ${Array.from(VALID_ERROR_CATEGORIES).join(', ')}`);
  }

  const leadId = input.lead_id || input.leadId || null;
  const callId = input.call_id || input.callId || null;
  const campaignId = input.campaign_id || input.campaignId || null;
  if (leadId && !isUuid(leadId)) errors.push('lead_id must be a valid UUID');
  if (callId && !isUuid(callId)) errors.push('call_id must be a valid UUID');
  if (campaignId && !isUuid(campaignId)) errors.push('campaign_id must be a valid UUID');

  let occurredAt = new Date().toISOString();
  if (input.occurred_at || input.occurredAt) {
    const parsed = new Date(input.occurred_at || input.occurredAt);
    if (Number.isNaN(parsed.getTime())) {
      errors.push('occurred_at must be a valid ISO-8601 timestamp');
    } else {
      occurredAt = parsed.toISOString();
    }
  }

  const executionMode = input.execution_mode || input.executionMode
    ? normalizeExecutionMode(input.execution_mode || input.executionMode)
    : getConfig().executionMode;

  const payload = input.payload && typeof input.payload === 'object' && !Array.isArray(input.payload)
    ? input.payload
    : {};

  return {
    valid: errors.length === 0,
    errors,
    record: {
      correlation_id: input.correlation_id || input.correlationId || crypto.randomUUID(),
      lead_id: leadId,
      call_id: callId,
      campaign_id: campaignId,
      event_type: eventType,
      event_source: String(input.event_source || input.eventSource || 'platform_api').slice(0, 64),
      execution_mode: executionMode,
      error_category: errorCategory,
      payload,
      occurred_at: occurredAt
    }
  };
}

// In-memory fallback ring buffer used only when PostgreSQL is unreachable
const fallbackEvents = [];

async function recordEvent(input, { dbAvailable = true } = {}) {
  const validation = validateEventInput(input);
  if (!validation.valid) {
    const err = new Error(validation.errors.join('; '));
    err.statusCode = 400;
    throw err;
  }

  const r = validation.record;
  if (dbAvailable) {
    try {
      const pool = getPool();
      const result = await pool.query(
        `INSERT INTO call_events
          (correlation_id, lead_id, call_id, campaign_id, event_type, event_source, execution_mode, error_category, payload, occurred_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
         RETURNING id, correlation_id, lead_id, call_id, campaign_id, event_type, event_source, execution_mode, error_category, payload, occurred_at, created_at`,
        [
          r.correlation_id, r.lead_id, r.call_id, r.campaign_id,
          r.event_type, r.event_source, r.execution_mode, r.error_category,
          JSON.stringify(r.payload), r.occurred_at
        ]
      );
      return { stored: 'POSTGRES', event: result.rows[0] };
    } catch (err) {
      logger.warn('event_db_write_failed_fallback', { event_type: r.event_type, error: err.code || err.message });
    }
  }

  const memEvent = { id: crypto.randomUUID(), ...r, created_at: new Date().toISOString() };
  fallbackEvents.unshift(memEvent);
  if (fallbackEvents.length > 500) fallbackEvents.pop();
  return { stored: 'MEMORY_FALLBACK', event: memEvent };
}

async function listEvents({ executionMode, eventType, leadId, limit = 50 } = {}, { dbAvailable = true } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);

  if (dbAvailable) {
    try {
      const conditions = [];
      const params = [];
      if (executionMode && executionMode !== 'ALL') {
        params.push(normalizeExecutionMode(executionMode));
        conditions.push(`execution_mode = $${params.length}`);
      }
      if (eventType) {
        params.push(String(eventType));
        conditions.push(`event_type = $${params.length}`);
      }
      if (leadId && isUuid(leadId)) {
        params.push(leadId);
        conditions.push(`lead_id = $${params.length}`);
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      params.push(safeLimit);
      const { rows } = await getPool().query(
        `SELECT id, correlation_id, lead_id, call_id, campaign_id, event_type, event_source, execution_mode, error_category, payload, occurred_at, created_at
         FROM call_events ${where}
         ORDER BY occurred_at DESC
         LIMIT $${params.length}`,
        params
      );
      return { source: 'POSTGRES', events: rows };
    } catch (err) {
      logger.warn('event_db_read_failed_fallback', { error: err.code || err.message });
    }
  }

  let items = fallbackEvents;
  if (executionMode && executionMode !== 'ALL') {
    const mode = normalizeExecutionMode(executionMode);
    items = items.filter(e => e.execution_mode === mode);
  }
  if (eventType) items = items.filter(e => e.event_type === eventType);
  if (leadId) items = items.filter(e => e.lead_id === leadId);
  return { source: 'MEMORY_FALLBACK', events: items.slice(0, safeLimit) };
}

module.exports = {
  VALID_EVENT_TYPES,
  VALID_ERROR_CATEGORIES,
  validateEventInput,
  recordEvent,
  listEvents,
  isUuid
};
