// Vayu Infra — AI Voice Agent Deployment & Performance Intelligence Server
// Legacy SmartHeart CRM removed. Primary UI: Performance Intelligence Dashboard (/)
// Backed by PostgreSQL (Phase 2 events & leads, Phase 3 SQL analytics) + n8n workflow bridge.
const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const crypto = require('crypto');

const { getConfig, normalizeExecutionMode, validateSecurityConfig, resolveCorsOrigin } = require('../lib/config');
const { getPool, checkDbHealth } = require('../lib/db');
const { logger } = require('../lib/logger');
const {
  verifyAdminAccess,
  verifyAdminKeyValue,
  createSession,
  getSessionFromRequest,
  destroySessionFromRequest,
  buildSessionCookie,
  buildClearSessionCookie
} = require('../lib/auth');
const { recordEvent, listEvents, isUuid } = require('../services/events');
const {
  parseAnalyticsFilters,
  getOverviewMetrics,
  getCallAnalytics,
  getConversionFunnel,
  getCampaignAnalytics,
  getDashboardSummary
} = require('../services/analytics');
const {
  evaluateCallById,
  listEvaluations,
  getEvaluationDetail,
  evaluateAllPending
} = require('../services/evaluator');
const {
  createIncident,
  detectAndDraftIncidents,
  confirmIncidentRootCause,
  updateIncidentStatus,
  listIncidents,
  getRcaDashboard
} = require('../services/rca');
const {
  SIMULATION_SCENARIOS,
  listAgents,
  listPromptVersions,
  createPromptVersion,
  activatePromptVersion,
  rollbackPromptVersion,
  rejectPromptContentEdit,
  deletePromptVersion,
  comparePromptVersions,
  runPromptSimulationTest,
  getPromptAuditLog
} = require('../services/prompts');
const {
  listSuites,
  createSuite,
  updateSuite,
  deleteSuite,
  listTestCases,
  createTestCase,
  runTestCase,
  runTestSuite,
  runSelectedTestCases,
  compareRegression,
  getTestingDashboard
} = require('../services/testing');
const { getBusinessFunnelAnalytics } = require('../services/funnel_analytics');
const {
  generateReport,
  listReportHistory,
  getReportById,
  reproduceReportById
} = require('../services/reports');
const browserVoice = require('../services/browser_voice');

const CONFIG = getConfig();
const PORT = CONFIG.port;
const N8N_HOST = CONFIG.n8nHost;
const PUBLIC_DIR = path.join(__dirname, 'public');

// Authoritative modular n8n workflow metadata (mirrors 08_N8N_WORKFLOWS/)
const WORKFLOW_CATALOG = [
  { code: 'WF-00', id: 'NhuuQOq8IbTMBH3r', name: 'Global Error, Send-Fail & Escalation Handler', webhook: '/vayu-infra-mock/error-check' },
  { code: 'WF-01', id: 'bQo55uWNlxM0N19j', name: 'Lead Intake, Normalization & Phone Dedup', webhook: '/vayu-infra-mock/lead-intake' },
  { code: 'WF-02', id: '1R17IHue9eDWsP3U', name: 'Qualification Orchestrator (WhatsApp + Multilingual Voice)', webhook: '/vayu-infra-mock/qualification-reply' },
  { code: 'WF-03', id: '1UUbMdyAQfpIpJ9A', name: 'Project Matching, 2-Axis Scoring & Routing', webhook: '/vayu-infra-mock/match-and-route' },
  { code: 'WF-04', id: '1rIcDz65n7u6an1I', name: 'Standard+Cold Nurture & Revisit Scheduler', webhook: '/vayu-infra-mock/nurture-step' },
  { code: 'WF-05', id: 'w2eMWTd3rEASLCee', name: 'Site Visit Booking, Confirmations & No-Show Loop', webhook: '/vayu-infra-mock/site-visit-event' },
  { code: 'WF-06', id: 'gybFJKTPrbAyTAgA', name: 'Post-Visit Outcome Watcher & Closing Handoff', webhook: '/vayu-infra-mock/post-visit-outcome' }
];

let dbAvailable = false;
const executionLogs = [];
const fallbackLeads = new Map();

async function refreshDbAvailability() {
  const health = await checkDbHealth();
  dbAvailable = health.connected;
  return health;
}

function normalizePhone(raw) {
  return String(raw || '').replace(/[\s\-()]/g, '').trim();
}

function logExecution(workflowCode, triggerType, inputPayload, outputData, status = 'SUCCESS', durationMs = 0) {
  const entry = {
    id: `exec-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`,
    workflowCode,
    triggerType,
    timestamp: new Date().toISOString(),
    executionMode: CONFIG.executionMode,
    status,
    durationMs: Math.max(0, Math.round(durationMs)),
    input: inputPayload,
    output: outputData
  };
  executionLogs.unshift(entry);
  if (executionLogs.length > 50) executionLogs.pop();
  logger.info('workflow_execution', { workflowCode, triggerType, status, durationMs: entry.durationMs, mode: CONFIG.executionMode });
  return entry;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function buildCorsHeaders(req) {
  const cfg = getConfig();
  const check = resolveCorsOrigin(req.headers.origin, cfg);
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-admin-api-key, x-csrf-token, Authorization',
    'Vary': 'Origin'
  };
  if (check.allowOrigin) {
    headers['Access-Control-Allow-Origin'] = check.allowOrigin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return { allowed: check.allowed, headers };
}

function sendJSON(res, statusCode, data, extraHeaders = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    ...extraHeaders
  });
  res.end(JSON.stringify(data));
}

function parseBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk.toString();
      if (body.length > maxBytes) {
        const err = new Error(`Payload too large (max ${Math.round(maxBytes / 1024)}KB)`);
        err.statusCode = 413;
        reject(err);
      }
    });
    req.on('end', () => {
      if (!body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        const err = new Error('Invalid JSON request body');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', () => {
      const err = new Error('Request stream error');
      err.statusCode = 400;
      reject(err);
    });
  });
}

function requireAdmin(req, res) {
  const check = verifyAdminAccess(req);
  if (!check.allowed) {
    sendJSON(res, check.statusCode || 401, { success: false, error: check.reason || 'Unauthorized' });
    return false;
  }
  return true;
}

async function emitSafeEvent(eventInput) {
  try {
    return await recordEvent({
      execution_mode: CONFIG.executionMode,
      ...eventInput
    }, { dbAvailable });
  } catch (err) {
    logger.warn('emit_event_failed', { error: err.message });
    return null;
  }
}

async function findLeadById(leadId) {
  if (dbAvailable && isUuid(leadId)) {
    const { rows } = await getPool().query('SELECT * FROM leads WHERE id = $1', [leadId]);
    if (rows.length) return { source: 'POSTGRES', lead: rows[0] };
  }
  if (dbAvailable && !isUuid(leadId)) {
    const { rows } = await getPool().query('SELECT * FROM leads WHERE external_lead_ref = $1', [leadId]);
    if (rows.length) return { source: 'POSTGRES', lead: rows[0] };
  }
  if (fallbackLeads.has(leadId)) {
    return { source: 'MEMORY_FALLBACK', lead: fallbackLeads.get(leadId) };
  }
  return null;
}

function forwardToN8n(webhookPath, payload) {
  return new Promise((resolve) => {
    try {
      const target = new URL(`/webhook${webhookPath}`, N8N_HOST);
      const postData = JSON.stringify(payload);
      const req = http.request(target, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        },
        timeout: 1200
      }, (res) => {
        let raw = '';
        res.on('data', c => raw += c);
        res.on('end', () => {
          try { resolve({ liveN8n: res.statusCode < 400, statusCode: res.statusCode, data: JSON.parse(raw) }); }
          catch { resolve({ liveN8n: res.statusCode < 400, statusCode: res.statusCode, raw }); }
        });
      });
      req.on('error', (err) => resolve({ liveN8n: false, mode: 'LOCAL_SIMULATION', note: err.code || err.message }));
      req.on('timeout', () => { req.destroy(); resolve({ liveN8n: false, mode: 'LOCAL_SIMULATION', note: 'timeout' }); });
      req.write(postData);
      req.end();
    } catch (e) {
      resolve({ liveN8n: false, mode: 'LOCAL_SIMULATION', note: e.message });
    }
  });
}

const server = http.createServer(async (req, res) => {
  const reqStart = Date.now();
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  const cors = buildCorsHeaders(req);
  if (!cors.allowed) {
    return sendJSON(res, 403, { success: false, error: 'Cross-origin request denied by ALLOWED_ORIGINS policy.' }, cors.headers);
  }
  for (const [hk, hv] of Object.entries(cors.headers)) {
    res.setHeader(hk, hv);
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors.headers);
    return res.end();
  }

  try {
    // 1. Health & runtime telemetry (no secrets exposed)
    if (pathname === '/api/health' && req.method === 'GET') {
      const dbHealth = await refreshDbAvailability();
      const mem = process.memoryUsage();
      return sendJSON(res, 200, {
        success: true,
        status: 'ok',
        executionMode: CONFIG.executionMode,
        authEnabled: Boolean(getConfig().adminApiKey),
        db: dbHealth,
        storageMode: dbHealth.connected ? 'POSTGRES' : 'MEMORY_FALLBACK',
        uptimeSec: Math.round(process.uptime()),
        memoryMB: {
          rss: Math.round((mem.rss / 1024 / 1024) * 100) / 100,
          heapUsed: Math.round((mem.heapUsed / 1024 / 1024) * 100) / 100
        }
      });
    }

    // 1b. Session-based authentication endpoints (HttpOnly; SameSite=Strict cookie + CSRF token)
    if (pathname === '/api/auth/session' && req.method === 'GET') {
      const authEnabled = Boolean(getConfig().adminApiKey);
      if (!authEnabled) {
        return sendJSON(res, 200, { success: true, authEnabled: false, authenticated: true, csrfToken: null });
      }
      const sess = getSessionFromRequest(req);
      if (sess) {
        return sendJSON(res, 200, { success: true, authEnabled: true, authenticated: true, csrfToken: sess.csrfToken });
      }
      return sendJSON(res, 200, { success: true, authEnabled: true, authenticated: false, csrfToken: null });
    }

    if (pathname === '/api/auth/login' && req.method === 'POST') {
      const body = await parseBody(req);
      const check = verifyAdminKeyValue(body.apiKey);
      if (!check.authEnabled) {
        return sendJSON(res, 200, { success: true, authEnabled: false, authenticated: true, csrfToken: null });
      }
      if (!check.valid) {
        return sendJSON(res, 401, { success: false, error: 'Invalid admin credentials' });
      }
      const sess = createSession();
      return sendJSON(
        res,
        200,
        { success: true, authEnabled: true, authenticated: true, csrfToken: sess.csrfToken },
        { 'Set-Cookie': buildSessionCookie(sess.sessionId, req) }
      );
    }

    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      destroySessionFromRequest(req);
      return sendJSON(
        res,
        200,
        { success: true, authenticated: false },
        { 'Set-Cookie': buildClearSessionCookie(req) }
      );
    }

    // Enforce authentication (+ CSRF on mutating cookie-authenticated requests) for all other /api/* routes
    if (pathname.startsWith('/api/')) {
      if (!requireAdmin(req, res)) return;
    }

    // 2. Phase 3 Performance Intelligence SQL Analytics
    if (pathname.startsWith('/api/analytics/') && req.method === 'GET') {
      const filters = parseAnalyticsFilters(parsedUrl.query);
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) {
        return sendJSON(res, 503, {
          success: false,
          error: 'PostgreSQL is offline. Analytics require live database records (never hardcoded).',
          storageMode: 'OFFLINE'
        });
      }
      if (pathname === '/api/analytics/dashboard') {
        const data = await getDashboardSummary(filters);
        return sendJSON(res, 200, { success: true, source: 'POSTGRES', ...data });
      }
      if (pathname === '/api/analytics/overview') {
        const overview = await getOverviewMetrics(filters);
        return sendJSON(res, 200, { success: true, source: 'POSTGRES', filters, overview });
      }
      if (pathname === '/api/analytics/calls') {
        const callAnalytics = await getCallAnalytics(filters);
        return sendJSON(res, 200, { success: true, source: 'POSTGRES', filters, callAnalytics });
      }
      if (pathname === '/api/analytics/funnel') {
        const funnel = await getConversionFunnel(filters);
        return sendJSON(res, 200, { success: true, source: 'POSTGRES', filters, funnel });
      }
      if (pathname === '/api/analytics/campaigns') {
        const campaigns = await getCampaignAnalytics(filters);
        return sendJSON(res, 200, { success: true, source: 'POSTGRES', filters, campaigns });
      }
    }

    // 2b. Phase 4 Conversation Evaluation Engine endpoints
    if (pathname === '/api/evaluations' && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const evaluations = await listEvaluations({
        mode: parsedUrl.query.mode || 'SIMULATION',
        campaignId: parsedUrl.query.campaign_id || null,
        limit: parsedUrl.query.limit || 50
      });
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', evaluations });
    }

    if (pathname.startsWith('/api/evaluations/') && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const evalId = pathname.split('/')[3];
      const detail = await getEvaluationDetail(evalId);
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', ...detail });
    }

    if (pathname === '/api/evaluations/run-pending' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const body = await parseBody(req);
      const evaluated = await evaluateAllPending({
        mode: body.mode || CONFIG.executionMode,
        campaignId: body.campaign_id || null
      });
      return sendJSON(res, 201, { success: true, count: evaluated.length, evaluations: evaluated });
    }

    if (pathname.startsWith('/api/evaluations/run/') && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const callId = pathname.split('/')[4];
      const body = await parseBody(req);
      const result = await evaluateCallById(callId, {
        executionMode: body.execution_mode || undefined,
        useLlm: Boolean(body.use_llm)
      });
      return sendJSON(res, 201, { success: true, ...result });
    }

    // 2c. Phase 5 Root Cause Analysis (RCA) endpoints
    if (pathname === '/api/rca/dashboard' && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const data = await getRcaDashboard({
        mode: parsedUrl.query.mode || 'SIMULATION',
        campaignId: parsedUrl.query.campaign_id || null
      });
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', ...data });
    }

    if (pathname === '/api/rca/incidents' && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const incidents = await listIncidents({
        mode: parsedUrl.query.mode || 'SIMULATION',
        campaignId: parsedUrl.query.campaign_id || null,
        category: parsedUrl.query.category || null,
        status: parsedUrl.query.status || null,
        limit: parsedUrl.query.limit || 100
      });
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', incidents });
    }

    if (pathname === '/api/rca/detect' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const body = await parseBody(req);
      const result = await detectAndDraftIncidents({
        mode: body.mode || CONFIG.executionMode,
        campaignId: body.campaign_id || null
      });
      return sendJSON(res, 201, { success: true, ...result });
    }

    if (pathname === '/api/rca/incidents' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const body = await parseBody(req);
      const resInc = await createIncident({ ...body, execution_mode: body.execution_mode || CONFIG.executionMode });
      return sendJSON(res, resInc.created ? 201 : 200, { success: true, ...resInc });
    }

    if (pathname.startsWith('/api/rca/incidents/') && pathname.endsWith('/confirm') && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const incidentId = pathname.split('/')[4];
      const body = await parseBody(req);
      const incident = await confirmIncidentRootCause(incidentId, body);
      return sendJSON(res, 200, { success: true, incident });
    }

    if (pathname.startsWith('/api/rca/incidents/') && pathname.endsWith('/status') && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const incidentId = pathname.split('/')[4];
      const body = await parseBody(req);
      const incident = await updateIncidentStatus(incidentId, body);
      return sendJSON(res, 200, { success: true, incident });
    }

    // 2d. Phase 6 Prompt Version Management endpoints
    if (pathname === '/api/agents' && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const agents = await listAgents();
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', agents });
    }

    if (pathname === '/api/prompts/compare' && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const comparison = await comparePromptVersions(parsedUrl.query.version_a, parsedUrl.query.version_b, {
        mode: parsedUrl.query.mode || 'SIMULATION'
      });
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', ...comparison });
    }

    if (pathname === '/api/prompts/audit' && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const audit = await getPromptAuditLog({
        agentId: parsedUrl.query.agent_id || null,
        limit: parsedUrl.query.limit || 50
      });
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', audit });
    }

    if (pathname === '/api/prompts/scenarios' && req.method === 'GET') {
      return sendJSON(res, 200, { success: true, scenarios: SIMULATION_SCENARIOS });
    }

    if (pathname === '/api/prompts/test' && req.method === 'POST') {
      const body = await parseBody(req);
      let promptVersion = null;
      if (body.prompt_version_id && dbAvailable) {
        const { rows } = await getPool().query('SELECT id, version_number, label FROM prompt_versions WHERE id = $1', [body.prompt_version_id]);
        if (rows.length) promptVersion = rows[0];
      }
      const result = runPromptSimulationTest({ promptVersion, scenarioIds: body.scenario_ids || null });
      return sendJSON(res, 200, { success: true, ...result });
    }

    if (pathname === '/api/prompts' && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const prompts = await listPromptVersions({
        agentId: parsedUrl.query.agent_id || null,
        mode: parsedUrl.query.mode || 'SIMULATION'
      });
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', prompts });
    }

    if (pathname === '/api/prompts' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const body = await parseBody(req);
      const prompt = await createPromptVersion(body);
      return sendJSON(res, 201, { success: true, prompt });
    }

    if (pathname.startsWith('/api/prompts/') && req.method === 'PUT') {
      await rejectPromptContentEdit();
    }

    if (pathname.startsWith('/api/prompts/') && pathname.endsWith('/activate') && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const versionId = pathname.split('/')[3];
      const body = await parseBody(req);
      const prompt = await activatePromptVersion(versionId, body);
      return sendJSON(res, 200, { success: true, prompt });
    }

    if (pathname.startsWith('/api/prompts/') && pathname.endsWith('/rollback') && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const versionId = pathname.split('/')[3];
      const body = await parseBody(req);
      const prompt = await rollbackPromptVersion(versionId, body);
      return sendJSON(res, 200, { success: true, prompt });
    }

    if (pathname.startsWith('/api/prompts/') && req.method === 'DELETE') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const versionId = pathname.split('/')[3];
      const resDel = await deletePromptVersion(versionId, { actor: parsedUrl.query.actor || 'operator' });
      return sendJSON(res, 200, { success: true, ...resDel });
    }

    // 2e. Phase 7 AI Agent Testing Framework endpoints
    if (pathname === '/api/testing/dashboard' && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const data = await getTestingDashboard({
        mode: parsedUrl.query.mode || 'SIMULATION',
        agentId: parsedUrl.query.agent_id || null,
        promptVersionId: parsedUrl.query.prompt_version_id || null,
        campaignId: parsedUrl.query.campaign_id || null,
        category: parsedUrl.query.category || null,
        from: parsedUrl.query.from || null,
        to: parsedUrl.query.to || null
      });
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', ...data });
    }

    if (pathname === '/api/testing/regression' && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const reg = await compareRegression({
        suiteId: parsedUrl.query.suite_id || null,
        versionA: parsedUrl.query.version_a,
        versionB: parsedUrl.query.version_b,
        mode: parsedUrl.query.mode || 'SIMULATION'
      });
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', ...reg });
    }

    if (pathname === '/api/testing/suites' && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      return sendJSON(res, 200, { success: true, suites: await listSuites() });
    }

    if (pathname === '/api/testing/suites' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const body = await parseBody(req);
      return sendJSON(res, 201, { success: true, suite: await createSuite(body) });
    }

    if (pathname.startsWith('/api/testing/suites/') && pathname.endsWith('/run') && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const suiteId = pathname.split('/')[4];
      const body = await parseBody(req);
      const resRun = await runTestSuite(suiteId, {
        agentId: body.agent_id || null,
        promptVersionId: body.prompt_version_id || null,
        campaignId: body.campaign_id || null,
        executionMode: body.execution_mode || CONFIG.executionMode,
        useLive: Boolean(body.use_live)
      });
      return sendJSON(res, 201, { success: true, ...resRun });
    }

    if (pathname.startsWith('/api/testing/suites/') && req.method === 'PUT') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const suiteId = pathname.split('/')[4];
      const body = await parseBody(req);
      return sendJSON(res, 200, { success: true, suite: await updateSuite(suiteId, body) });
    }

    if (pathname.startsWith('/api/testing/suites/') && req.method === 'DELETE') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const suiteId = pathname.split('/')[4];
      return sendJSON(res, 200, { success: true, ...(await deleteSuite(suiteId)) });
    }

    if (pathname === '/api/testing/cases' && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const cases = await listTestCases({
        suiteId: parsedUrl.query.suite_id || null,
        category: parsedUrl.query.category || null,
        agentId: parsedUrl.query.agent_id || null
      });
      return sendJSON(res, 200, { success: true, cases });
    }

    if (pathname === '/api/testing/cases' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const body = await parseBody(req);
      return sendJSON(res, 201, { success: true, testCase: await createTestCase(body) });
    }

    if (pathname === '/api/testing/run-selected' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const body = await parseBody(req);
      const executions = await runSelectedTestCases(body.test_case_ids, {
        agentId: body.agent_id || null,
        promptVersionId: body.prompt_version_id || null,
        campaignId: body.campaign_id || null,
        executionMode: body.execution_mode || CONFIG.executionMode,
        useLive: Boolean(body.use_live)
      });
      return sendJSON(res, 201, { success: true, count: executions.length, executions });
    }

    if (pathname.startsWith('/api/testing/cases/') && pathname.endsWith('/run') && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const caseId = pathname.split('/')[4];
      const body = await parseBody(req);
      const execution = await runTestCase(caseId, {
        agentId: body.agent_id || null,
        promptVersionId: body.prompt_version_id || null,
        campaignId: body.campaign_id || null,
        executionMode: body.execution_mode || CONFIG.executionMode,
        useLive: Boolean(body.use_live)
      });
      return sendJSON(res, 201, { success: true, execution });
    }

    // 2f. Phase 8 Business Funnel Analytics & Drop-off Diagnostics
    if (pathname === '/api/funnel/analytics' && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const data = await getBusinessFunnelAnalytics(parsedUrl.query);
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', ...data });
    }

    // 2g. Phase 9 Professional Report Generation endpoints
    if (pathname === '/api/reports/generate' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const body = await parseBody(req);
      const out = await generateReport(body);
      return sendJSON(res, 201, { success: true, source: 'POSTGRES', ...out });
    }

    if (pathname === '/api/reports' && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const history = await listReportHistory({
        mode: parsedUrl.query.mode || 'ALL',
        reportType: parsedUrl.query.report_type || null,
        limit: parsedUrl.query.limit || 50
      });
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', reports: history });
    }

    if (pathname.startsWith('/api/reports/') && pathname.endsWith('/reproduce') && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const reportId = pathname.split('/')[3];
      const body = await parseBody(req);
      const out = await reproduceReportById(reportId, body);
      return sendJSON(res, 201, { success: true, source: 'POSTGRES', ...out });
    }

    if (pathname.startsWith('/api/reports/') && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const reportId = pathname.split('/')[3];
      const fmtQuery = parsedUrl.query.format ? String(parsedUrl.query.format).toUpperCase() : null;
      const out = await getReportById(reportId, fmtQuery);
      if (fmtQuery === 'HTML') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(out.rendered);
      }
      if (fmtQuery === 'MARKDOWN') {
        res.writeHead(200, {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Disposition': `attachment; filename="${out.record.report_code}.md"`
        });
        return res.end(out.rendered);
      }
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', ...out });
    }

    // 2h. Option A: Backend-Proxied Live Browser Voice Testing endpoints
    if (pathname === '/api/browser-voice/status' && req.method === 'GET') {
      return sendJSON(res, 200, { success: true, ...browserVoice.getBrowserVoiceStatus() });
    }

    if (pathname === '/api/browser-voice/sessions' && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const sessions = await browserVoice.listSessions({
        mode: parsedUrl.query.mode || 'ALL',
        limit: parsedUrl.query.limit || 30
      });
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', sessions });
    }

    if (pathname.startsWith('/api/browser-voice/sessions/') && pathname.split('/').length === 5 && req.method === 'GET') {
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const sessionId = pathname.split('/')[4];
      const details = await browserVoice.getSessionDetails(sessionId);
      return sendJSON(res, 200, { success: true, source: 'POSTGRES', ...details });
    }

    if (pathname === '/api/browser-voice/sessions' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const body = await parseBody(req);
      const session = await browserVoice.startSession({
        agentId: body.agent_id || null,
        languageCode: body.language_code || 'en-IN',
        sessionMode: body.session_mode || 'SIMULATION',
        allowLiveCost: Boolean(body.allow_live_cost),
        maxDurationSec: body.max_duration_sec || 120,
        maxTurns: body.max_turns || undefined,
        autoDetectLanguage: body.auto_detect_language !== false
      });
      return sendJSON(res, 201, { success: true, session });
    }

    if (pathname.startsWith('/api/browser-voice/sessions/') && pathname.endsWith('/turn') && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const sessionId = pathname.split('/')[4];
      const body = await parseBody(req, 5 * 1024 * 1024);
      const out = await browserVoice.processTurn(sessionId, {
        audioBase64: body.audio_base64 || null,
        textInput: body.text_input || null,
        mimeType: body.mime_type || 'audio/wav',
        languageCode: body.language_code || null
      });
      return sendJSON(res, 200, { success: true, ...out });
    }

    if (pathname.startsWith('/api/browser-voice/sessions/') && pathname.endsWith('/end') && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      if (!dbAvailable) await refreshDbAvailability();
      if (!dbAvailable) return sendJSON(res, 503, { success: false, error: 'PostgreSQL is offline.' });
      const sessionId = pathname.split('/')[4];
      const body = await parseBody(req);
      const ended = await browserVoice.endSession(sessionId, { reason: body.reason || 'USER_ENDED' });
      return sendJSON(res, 200, { success: true, ...ended });
    }

    // 3. Phase 2 Lifecycle Event Tracking
    if (pathname === '/api/events' && req.method === 'GET') {
      const result = await listEvents({
        executionMode: parsedUrl.query.mode || 'ALL',
        eventType: parsedUrl.query.event_type || '',
        leadId: parsedUrl.query.lead_id || '',
        limit: parsedUrl.query.limit || 50
      }, { dbAvailable });
      return sendJSON(res, 200, { success: true, ...result });
    }

    if (pathname === '/api/events' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const body = await parseBody(req);
      const saved = await recordEvent(body, { dbAvailable });
      return sendJSON(res, 201, { success: true, ...saved });
    }

    // 4. Campaigns
    if (pathname === '/api/campaigns' && req.method === 'GET') {
      const modeFilter = parsedUrl.query.mode || 'ALL';
      if (dbAvailable) {
        try {
          const params = [];
          let where = '';
          if (modeFilter !== 'ALL') {
            params.push(normalizeExecutionMode(modeFilter));
            where = 'WHERE execution_mode = $1';
          }
          const { rows } = await getPool().query(
            `SELECT id, campaign_code, name, source_channel, target_project, default_language, execution_mode, status, created_at
             FROM campaigns ${where} ORDER BY created_at DESC`,
            params
          );
          return sendJSON(res, 200, { success: true, source: 'POSTGRES', campaigns: rows });
        } catch (err) {
          logger.warn('campaigns_db_read_failed', { error: err.code || err.message });
        }
      }
      return sendJSON(res, 200, { success: true, source: 'MEMORY_FALLBACK', campaigns: [] });
    }

    // 5. Leads List (PostgreSQL primary)
    if (pathname === '/api/leads' && req.method === 'GET') {
      const modeFilter = parsedUrl.query.mode || 'ALL';
      if (dbAvailable) {
        try {
          const params = [];
          let where = '';
          if (modeFilter !== 'ALL') {
            params.push(normalizeExecutionMode(modeFilter));
            where = 'WHERE execution_mode = $1';
          }
          const { rows } = await getPool().query(
            `SELECT id, campaign_id, external_lead_ref, name, phone, source, property_interest, property_type, location,
                    budget_lakhs, budget_label, purpose, timeline, intent_tier, visit_readiness, score_quadrant,
                    stage, assigned_rm, preferred_language, opted_out, execution_mode, created_at, updated_at
             FROM leads ${where} ORDER BY created_at DESC LIMIT 200`,
            params
          );
          return sendJSON(res, 200, { success: true, source: 'POSTGRES', leads: rows });
        } catch (err) {
          logger.warn('leads_db_read_failed', { error: err.code || err.message });
        }
      }
      return sendJSON(res, 200, { success: true, source: 'MEMORY_FALLBACK', leads: Array.from(fallbackLeads.values()) });
    }

    // 6. POST /api/leads — WF-01 Intake & Phone Dedup (PostgreSQL persisted)
    if (pathname === '/api/leads' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const body = await parseBody(req);
      const rawPhone = String(body.phone || '').trim();
      if (!rawPhone) {
        return sendJSON(res, 400, { success: false, error: 'phone is required' });
      }
      const phoneNormalized = normalizePhone(rawPhone);
      const mode = body.execution_mode ? normalizeExecutionMode(body.execution_mode) : CONFIG.executionMode;
      const campaignId = body.campaign_id && isUuid(body.campaign_id) ? body.campaign_id : null;

      if (dbAvailable) {
        const pool = getPool();
        const existingRes = await pool.query(
          'SELECT * FROM leads WHERE phone_normalized = $1 AND execution_mode = $2 LIMIT 1',
          [phoneNormalized, mode]
        );
        if (existingRes.rows.length) {
          const existing = existingRes.rows[0];
          const updated = await pool.query(
            'UPDATE leads SET source = COALESCE($2, source), updated_at = NOW() WHERE id = $1 RETURNING *',
            [existing.id, body.source || null]
          );
          const lead = updated.rows[0];
          const n8nResp = await forwardToN8n('/vayu-infra-mock/lead-intake', { ...body, phone: phoneNormalized, duplicate: true });
          await emitSafeEvent({
            lead_id: lead.id, campaign_id: lead.campaign_id, execution_mode: mode,
            event_type: 'lead_uploaded', event_source: 'wf01_api',
            payload: { source: lead.source, duplicate: true }
          });
          const log = logExecution('WF-01', 'Duplicate Phone Merged (BR-003)', { phone: phoneNormalized }, {
            dedupStatus: 'EXISTING_MERGED', leadId: lead.id, n8nBridge: n8nResp
          }, 'SUCCESS', Date.now() - reqStart);
          return sendJSON(res, 200, { success: true, duplicate: true, source: 'POSTGRES', lead, execution: log });
        }

        const inserted = await pool.query(
          `INSERT INTO leads (
             campaign_id, external_lead_ref, name, phone, phone_normalized, source,
             property_interest, property_type, location, budget_lakhs, budget_label,
             purpose, timeline, assigned_rm, preferred_language, execution_mode
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
           RETURNING *`,
          [
            campaignId,
            body.external_lead_ref || null,
            body.name || 'New Prospect',
            rawPhone,
            phoneNormalized,
            body.source || 'Website',
            body.property || body.property_interest || null,
            body.propertyType || body.property_type || null,
            body.location || null,
            body.budgetLakhs !== undefined ? Number(body.budgetLakhs) : null,
            body.budget || body.budget_label || null,
            body.purpose || null,
            body.timeline || null,
            body.assignedRm || body.assigned_rm || null,
            body.preferredLanguage || body.preferred_language || 'English',
            mode
          ]
        );
        const lead = inserted.rows[0];
        const n8nResp = await forwardToN8n('/vayu-infra-mock/lead-intake', lead);
        await emitSafeEvent({
          lead_id: lead.id, campaign_id: lead.campaign_id, execution_mode: mode,
          event_type: 'lead_uploaded', event_source: 'wf01_api',
          payload: { source: lead.source, language: lead.preferred_language, duplicate: false }
        });
        await emitSafeEvent({
          lead_id: lead.id, campaign_id: lead.campaign_id, execution_mode: mode,
          event_type: 'lead_validated', event_source: 'wf01_api',
          payload: { dedup: 'NEW' }
        });
        const log = logExecution('WF-01', 'New Lead Intake Webhook', {
          name: lead.name, source: lead.source, language: lead.preferred_language
        }, {
          dedupStatus: 'NEW_LEAD_CREATED', leadId: lead.id, handoff: 'WF-02 Qualification Orchestrator', n8nBridge: n8nResp
        }, 'SUCCESS', Date.now() - reqStart);
        return sendJSON(res, 201, { success: true, source: 'POSTGRES', lead, execution: log });
      }

      // Minimal offline fallback
      const id = crypto.randomUUID();
      const lead = {
        id, name: body.name || 'New Prospect', phone: rawPhone, phone_normalized: phoneNormalized,
        source: body.source || 'Website', stage: 'New Lead', opted_out: false, execution_mode: mode,
        preferred_language: body.preferredLanguage || 'English', created_at: new Date().toISOString()
      };
      fallbackLeads.set(id, lead);
      await emitSafeEvent({ event_type: 'lead_uploaded', event_source: 'wf01_api', execution_mode: mode, payload: { lead_ref: id } });
      return sendJSON(res, 201, { success: true, source: 'MEMORY_FALLBACK', lead });
    }

    // 7. Preserved Lead Lifecycle Actions (WF-02 to WF-06)
    if (pathname.startsWith('/api/leads/') && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const parts = pathname.split('/');
      const leadId = parts[3];
      const action = parts[4];
      const body = await parseBody(req);
      const found = await findLeadById(leadId);
      if (!found) return sendJSON(res, 404, { success: false, error: 'Lead not found' });
      const { lead } = found;

      if (action === 'qualify') {
        if (lead.opted_out) {
          return sendJSON(res, 200, { success: true, blocked: true, reason: 'BR-028: Lead opted out via STOP', lead });
        }
        const supportedLanguages = ['English', 'Kannada', 'Hindi', 'Telugu', 'Tamil'];
        const lang = supportedLanguages.includes(body.language) ? body.language : (lead.preferred_language || 'English');
        const channel = body.channel || 'voice';
        let updated = lead;
        if (found.source === 'POSTGRES') {
          const r = await getPool().query(
            `UPDATE leads SET
               stage = 'Qualified',
               preferred_language = $2,
               property_type = COALESCE($3, property_type),
               location = COALESCE($4, location),
               budget_lakhs = COALESCE($5, budget_lakhs),
               purpose = COALESCE($6, purpose),
               timeline = COALESCE($7, timeline),
               visit_readiness = COALESCE($8, visit_readiness),
               updated_at = NOW()
             WHERE id = $1 RETURNING *`,
            [lead.id, lang, body.propertyType || null, body.location || null,
             body.budgetLakhs !== undefined ? Number(body.budgetLakhs) : null,
             body.purpose || null, body.timeline || null, body.visitReadiness || null]
          );
          updated = r.rows[0];
        } else {
          updated.stage = 'Qualified';
          updated.preferred_language = lang;
        }
        const n8nResp = await forwardToN8n('/vayu-infra-mock/qualification-reply', { lead_id: updated.id, channel, preferred_language: lang });
        const dbLeadId = found.source === 'POSTGRES' ? updated.id : null;
        await emitSafeEvent({ lead_id: dbLeadId, campaign_id: updated.campaign_id, event_type: 'call_initiated', event_source: 'wf02_api', payload: { channel, language: lang } });
        await emitSafeEvent({ lead_id: dbLeadId, campaign_id: updated.campaign_id, event_type: 'call_completed', event_source: 'wf02_api', payload: { channel, language: lang } });
        await emitSafeEvent({ lead_id: dbLeadId, campaign_id: updated.campaign_id, event_type: 'lead_qualified', event_source: 'wf02_api', payload: { channel, language: lang } });
        const log = logExecution('WF-02', 'Qualification Completed', { leadId: updated.id, channel, language: lang }, { n8nBridge: n8nResp }, 'SUCCESS', Date.now() - reqStart);
        return sendJSON(res, 200, { success: true, lead: updated, execution: log });
      }

      if (action === 'match') {
        const budget = Number(lead.budget_lakhs || 50);
        const intent = budget >= 50 ? 'Hot' : 'Standard';
        const readiness = lead.visit_readiness || 'Warm';
        const score = `${intent}+${readiness}`;
        let updated = lead;
        if (found.source === 'POSTGRES') {
          const r = await getPool().query(
            `UPDATE leads SET intent_tier = $2, visit_readiness = $3, score_quadrant = $4, updated_at = NOW()
             WHERE id = $1 RETURNING *`,
            [lead.id, intent, readiness, score]
          );
          updated = r.rows[0];
        }
        const n8nResp = await forwardToN8n('/vayu-infra-mock/match-and-route', { lead_id: updated.id, score });
        const log = logExecution('WF-03', '2-Axis Scoring & Match', { leadId: updated.id }, { twoAxisScore: score, n8nBridge: n8nResp }, 'SUCCESS', Date.now() - reqStart);
        return sendJSON(res, 200, { success: true, lead: updated, execution: log });
      }

      if (action === 'nurture') {
        if (lead.opted_out) {
          return sendJSON(res, 200, { success: true, blocked: true, reason: 'BR-028: Lead opted out via STOP', lead });
        }
        const today = new Date().toISOString().slice(0, 10);
        const lastDate = lead.last_outbound_date ? String(lead.last_outbound_date).slice(0, 10) : null;
        const capped = lastDate === today;
        let updated = lead;
        if (!capped && found.source === 'POSTGRES') {
          const r = await getPool().query(
            `UPDATE leads SET last_outbound_date = $2::date, nurture_step = nurture_step + 1, stage = 'Follow-up', updated_at = NOW()
             WHERE id = $1 RETURNING *`,
            [lead.id, today]
          );
          updated = r.rows[0];
        }
        const n8nResp = await forwardToN8n('/vayu-infra-mock/nurture-step', { lead_id: updated.id, capped });
        await emitSafeEvent({
          lead_id: found.source === 'POSTGRES' ? updated.id : null,
          campaign_id: updated.campaign_id,
          event_type: capped ? 'message_deferred_daily_cap' : 'follow_up_initiated',
          event_source: 'wf04_api',
          payload: { daily_cap_enforced: capped }
        });
        const log = logExecution('WF-04', capped ? '1 Msg/Day Cap Enforced (BR-029)' : 'Nurture Step Dispatched', { leadId: updated.id }, { capped, n8nBridge: n8nResp }, capped ? 'RATE_LIMITED' : 'SUCCESS', Date.now() - reqStart);
        return sendJSON(res, 200, { success: true, lead: updated, capped, execution: log });
      }

      if (action === 'book-visit') {
        const slot = body.slot || 'Tomorrow, 11:00 AM IST';
        const chauffeur = Boolean(body.chauffeur);
        let updated = lead;
        if (found.source === 'POSTGRES') {
          const r = await getPool().query(
            `UPDATE leads SET stage = 'Site Visit', visit_slot = $2, chauffeur_requested = $3, updated_at = NOW()
             WHERE id = $1 RETURNING *`,
            [lead.id, slot, chauffeur]
          );
          updated = r.rows[0];
        }
        const n8nResp = await forwardToN8n('/vayu-infra-mock/site-visit-event', { lead_id: updated.id, slot, chauffeur });
        await emitSafeEvent({
          lead_id: found.source === 'POSTGRES' ? updated.id : null,
          campaign_id: updated.campaign_id,
          event_type: 'site_visit_scheduled',
          event_source: 'wf05_api',
          payload: { slot, chauffeur }
        });
        const log = logExecution('WF-05', 'Site Visit Scheduled', { leadId: updated.id, slot }, { n8nBridge: n8nResp }, 'SUCCESS', Date.now() - reqStart);
        return sendJSON(res, 200, { success: true, lead: updated, execution: log });
      }

      if (action === 'visit-outcome') {
        const outcome = body.outcome || 'Yes';
        const newStage = outcome === 'Yes' ? 'Negotiation' : 'Follow-up';
        let updated = lead;
        if (found.source === 'POSTGRES') {
          const r = await getPool().query(
            `UPDATE leads SET outcome_status = $2, stage = $3,
               no_show_count = CASE WHEN $2 = 'No-Show' THEN no_show_count + 1 ELSE no_show_count END,
               updated_at = NOW()
             WHERE id = $1 RETURNING *`,
            [lead.id, outcome, newStage]
          );
          updated = r.rows[0];
        }
        const n8nResp = await forwardToN8n('/vayu-infra-mock/post-visit-outcome', { lead_id: updated.id, outcome_status: outcome });
        const log = logExecution('WF-06', `Post-Visit Outcome: ${outcome}`, { leadId: updated.id, outcome }, { n8nBridge: n8nResp }, 'SUCCESS', Date.now() - reqStart);
        return sendJSON(res, 200, { success: true, lead: updated, execution: log });
      }

      if (action === 'stop') {
        let updated = lead;
        if (found.source === 'POSTGRES') {
          const r = await getPool().query(
            `UPDATE leads SET opted_out = TRUE, stage = 'Opted Out', updated_at = NOW() WHERE id = $1 RETURNING *`,
            [lead.id]
          );
          updated = r.rows[0];
        } else {
          updated.opted_out = true;
          updated.stage = 'Opted Out';
        }
        const n8nResp = await forwardToN8n('/vayu-infra-mock/qualification-reply', { lead_id: updated.id, text: 'STOP' });
        await emitSafeEvent({
          lead_id: found.source === 'POSTGRES' ? updated.id : null,
          campaign_id: updated.campaign_id,
          event_type: 'opt_out_stop',
          event_source: 'wf02_api',
          payload: { opted_out: true }
        });
        const log = logExecution('WF-02', 'Global STOP Opt-Out (BR-028)', { leadId: updated.id }, { n8nBridge: n8nResp }, 'SUCCESS', Date.now() - reqStart);
        return sendJSON(res, 200, { success: true, lead: updated, execution: log });
      }
    }

    // 8. Preserved n8n Workflow Runner Endpoints
    if (pathname.startsWith('/api/workflows/trigger/') && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const code = pathname.split('/')[4];
      const body = await parseBody(req);
      const wf = WORKFLOW_CATALOG.find(w => w.code === code);
      if (!wf) return sendJSON(res, 404, { success: false, error: 'Workflow not found' });
      const n8nResp = await forwardToN8n(wf.webhook, body);
      const log = logExecution(code, `Workflow Runner (${code})`, body, {
        workflowId: wf.id, workflowName: wf.name, n8nBridge: n8nResp
      }, 'SUCCESS', Date.now() - reqStart);
      return sendJSON(res, 200, { success: true, workflow: wf, execution: log });
    }

    if (pathname === '/api/workflows/executions' && req.method === 'GET') {
      return sendJSON(res, 200, { success: true, executions: executionLogs });
    }

    if (pathname === '/api/workflows' && req.method === 'GET') {
      return sendJSON(res, 200, { success: true, workflows: WORKFLOW_CATALOG });
    }

    // Unknown /api/* routes return clean JSON 404 (never HTML fallback)
    if (pathname.startsWith('/api/')) {
      return sendJSON(res, 404, { success: false, error: `API route not found: ${req.method} ${pathname}` });
    }

    // 9. Static file server — Intelligence Dashboard is the primary landing page (/)
    const safePath = (pathname === '/' || pathname === '/index.html')
      ? '/intelligence.html'
      : pathname.replace(/\.\./g, '');
    let filePath = path.join(PUBLIC_DIR, safePath);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(PUBLIC_DIR, 'intelligence.html');
    }
    fs.readFile(filePath, (err, content) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        return res.end('500 Internal Server Error');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(content);
    });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    logger.error('http_request_error', { method: req.method, pathname, statusCode, error: err.message });
    return sendJSON(res, statusCode, { success: false, error: err.message });
  }
});

if (require.main === module) {
  const sec = validateSecurityConfig(CONFIG);
  if (!sec.valid) {
    logger.error('security_config_invalid', { errors: sec.errors, nodeEnv: CONFIG.nodeEnv, executionMode: CONFIG.executionMode });
    process.exit(1);
  }
  refreshDbAvailability().then((dbHealth) => {
    server.listen(PORT, () => {
      logger.info('platform_server_started', {
        url: `http://localhost:${PORT}`,
        primaryUI: 'Performance Intelligence Dashboard (/)',
        executionMode: CONFIG.executionMode,
        storageMode: dbHealth.connected ? 'POSTGRES' : 'MEMORY_FALLBACK',
        dbError: dbHealth.connected ? undefined : dbHealth.error,
        authEnabled: Boolean(CONFIG.adminApiKey)
      });
    });
  });

  const { destroySharedAgents } = require('../lib/http_retry');
  const shutdown = (signal) => {
    logger.info('platform_server_shutdown', { signal });
    destroySharedAgents();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

module.exports = { server, parseBody, WORKFLOW_CATALOG };
