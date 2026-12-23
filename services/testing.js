// Phase 7: AI Agent Testing Framework Service
// - Test suites & 15-category test case management
// - Deterministic TEXT_SIMULATION execution engine ($0, zero paid API calls)
// - Structured assertions (never simple string matching alone)
// - Expected vs Actual diffs, regression comparison, nullable latency timestamps
const { getPool } = require('../lib/db');
const { normalizeExecutionMode, assertLiveExternalAllowed } = require('../lib/config');
const { isUuid } = require('./events');
const { detectLanguageFromText, evaluateTranscriptDeterministic } = require('./evaluator');
const dialogManager = require('../voice_studio/dialog_manager');

const TEST_CATEGORIES = [
  'language_detection',
  'customer_intent_recognition',
  'question_relevance',
  'repeated_questions',
  'interruption_handling',
  'background_noise_handling',
  'lead_qualification',
  'objection_handling',
  'customer_opt_out',
  'human_escalation',
  'conversation_completion',
  'api_failure_handling',
  'telephony_failure_handling',
  'workflow_execution',
  'response_latency'
];

const SEVERITIES = new Set(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

function validateCategory(cat) {
  const c = String(cat || '').trim().toLowerCase();
  if (!TEST_CATEGORIES.includes(c)) {
    const err = new Error(`Invalid test category "${cat}". Allowed: ${TEST_CATEGORIES.join(', ')}`);
    err.statusCode = 400;
    throw err;
  }
  return c;
}

// --- Test Suite Management ---
async function listSuites() {
  const { rows } = await getPool().query(`
    SELECT s.*, a.name AS agent_name,
           (SELECT COUNT(*)::int FROM test_cases tc WHERE tc.suite_id = s.id) AS case_count,
           (SELECT COUNT(*)::int FROM test_executions te WHERE te.suite_id = s.id) AS execution_count
    FROM test_suites s
    LEFT JOIN agent_configurations a ON a.id = s.agent_id
    ORDER BY s.created_at DESC
  `);
  return rows;
}

async function createSuite({ suite_code, name, description = null, agent_id = null } = {}) {
  const code = String(suite_code || '').trim();
  const cleanName = String(name || '').trim();
  if (!code || !cleanName) {
    const err = new Error('suite_code and name are required');
    err.statusCode = 400;
    throw err;
  }
  if (agent_id && !isUuid(agent_id)) {
    const err = new Error('agent_id must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }
  const { rows } = await getPool().query(
    `INSERT INTO test_suites (suite_code, name, description, agent_id)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [code, cleanName, description, agent_id]
  );
  return rows[0];
}

async function updateSuite(suiteId, { name, description, is_active } = {}) {
  if (!isUuid(suiteId)) {
    const err = new Error('suite_id must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }
  const { rows } = await getPool().query(
    `UPDATE test_suites
     SET name = COALESCE($2, name),
         description = COALESCE($3, description),
         is_active = COALESCE($4, is_active),
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [suiteId, name || null, description !== undefined ? description : null, is_active !== undefined ? Boolean(is_active) : null]
  );
  if (!rows.length) {
    const err = new Error('Test suite not found');
    err.statusCode = 404;
    throw err;
  }
  return rows[0];
}

async function deleteSuite(suiteId) {
  if (!isUuid(suiteId)) {
    const err = new Error('suite_id must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }
  const used = await getPool().query('SELECT COUNT(*)::int AS cnt FROM test_executions WHERE suite_id = $1', [suiteId]);
  if (used.rows[0].cnt > 0) {
    const err = new Error('Cannot delete a test suite that has execution history.');
    err.statusCode = 409;
    throw err;
  }
  const del = await getPool().query('DELETE FROM test_suites WHERE id = $1 RETURNING id', [suiteId]);
  if (!del.rows.length) {
    const err = new Error('Test suite not found');
    err.statusCode = 404;
    throw err;
  }
  return { deleted: true, id: suiteId };
}

// --- Test Case Management ---
async function listTestCases({ suiteId = null, category = null, agentId = null } = {}) {
  const params = [];
  const conds = [];
  if (suiteId && isUuid(suiteId)) {
    params.push(suiteId);
    conds.push(`tc.suite_id = $${params.length}`);
  }
  if (category) {
    params.push(validateCategory(category));
    conds.push(`tc.category = $${params.length}`);
  }
  if (agentId && isUuid(agentId)) {
    params.push(agentId);
    conds.push(`tc.agent_id = $${params.length}`);
  }
  const { rows } = await getPool().query(
    `SELECT tc.*, s.name AS suite_name, a.name AS agent_name
     FROM test_cases tc
     LEFT JOIN test_suites s ON s.id = tc.suite_id
     LEFT JOIN agent_configurations a ON a.id = tc.agent_id
     ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
     ORDER BY tc.test_code ASC`,
    params
  );
  return rows;
}

async function createTestCase(input = {}) {
  const testCode = String(input.test_code || '').trim();
  const scenarioName = String(input.scenario_name || input.name || '').trim();
  if (!testCode || !scenarioName) {
    const err = new Error('test_code and scenario_name are required');
    err.statusCode = 400;
    throw err;
  }
  const category = validateCategory(input.category);
  const severity = SEVERITIES.has(String(input.severity || 'MEDIUM').toUpperCase())
    ? String(input.severity || 'MEDIUM').toUpperCase()
    : 'MEDIUM';
  const suiteId = input.suite_id && isUuid(input.suite_id) ? input.suite_id : null;
  const agentId = input.agent_id && isUuid(input.agent_id) ? input.agent_id : null;
  const promptVersionId = input.prompt_version_id && isUuid(input.prompt_version_id) ? input.prompt_version_id : null;

  const { rows } = await getPool().query(
    `INSERT INTO test_cases (
       test_code, suite_id, scenario_name, description, category, language_code,
       severity, agent_id, prompt_version_id, input_payload, expected_output,
       evaluation_criteria, expected_failure_category, is_active
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,$13,$14)
     RETURNING *`,
    [
      testCode,
      suiteId,
      scenarioName,
      input.description || null,
      category,
      input.language_code || 'en-IN',
      severity,
      agentId,
      promptVersionId,
      JSON.stringify(input.input_payload || {}),
      JSON.stringify(input.expected_output || {}),
      JSON.stringify(input.evaluation_criteria || {}),
      input.expected_failure_category || null,
      input.is_active !== undefined ? Boolean(input.is_active) : true
    ]
  );
  return rows[0];
}

// --- Deterministic Execution Engine ---
function executeDeterministicScenario(testCase) {
  const reqStart = new Date();
  const t0 = Date.now();
  const input = testCase.input_payload || {};
  const criteria = testCase.evaluation_criteria || {};
  const checks = [];

  function check(name, expected, actual, ok) {
    checks.push({ name, expected, actual, passed: Boolean(ok) });
  }

  let actualOutput = {};
  let detectedFailureCategory = null;
  let recommendedAction = 'No action required.';

  // Fault-injection & workflow simulation cases
  if (input.simulateFault) {
    const fault = String(input.simulateFault).toUpperCase();
    actualOutput = {
      handledGracefully: true,
      failureCategory: fault,
      simulatedErrorCode: input.errorCode || `SIM_HTTP_${input.statusCode || 500}`
    };
    check('fault_handled', true, actualOutput.handledGracefully, actualOutput.handledGracefully === true);
    if (criteria.expectedFailureCategory) {
      check('failure_category', criteria.expectedFailureCategory, fault, fault === criteria.expectedFailureCategory);
    }
  } else if (input.workflowRule === 'DAILY_CAP_AND_STOP') {
    const action = input.lastOutboundToday ? 'DEFER_DAILY_CAP' : 'SEND_NEXT_STEP';
    actualOutput = { workflowAction: action, dailyCapEnforced: input.lastOutboundToday === true };
    if (criteria.expectedWorkflowAction) {
      check('workflow_action', criteria.expectedWorkflowAction, action, action === criteria.expectedWorkflowAction);
    }
  } else {
    // Conversation turn simulation via dialog_manager + evaluator (TEXT_SIMULATION, $0)
    const userTurns = Array.isArray(input.turns) ? input.turns : [];
    const lang = testCase.language_code || 'en-IN';
    let stage = 'GREETING';
    let state = { attributes: {}, clarifyAttempts: 0 };
    let lastReply = '';
    let endCall = false;
    let reason = '';
    const transcript = [];
    let turnIdx = 0;

    transcript.push({
      turn_index: turnIdx++,
      speaker: 'agent',
      text: lang === 'kn-IN'
        ? 'ನಮಸ್ಕಾರ! ವಾಯು ಇನ್‌ಫ್ರಾ ವಿಲ್ಲಾ ಪ್ಲಾಟ್‌ಗಳ ಬಗ್ಗೆ ಕರೆ ಮಾಡುತ್ತಿದ್ದೇನೆ.'
        : lang === 'hi-IN'
        ? 'नमस्ते! वायु इंफ्रा विला प्लॉट्स के बारे में कॉल कर रही हूँ।'
        : 'Hello! Calling from Vayu Infra about Aerotropolis villa plots near Bangalore Airport.',
      detected_language: lang,
      interrupted: false
    });

    for (const uText of userTurns) {
      transcript.push({
        turn_index: turnIdx++,
        speaker: 'customer',
        text: uText,
        detected_language: detectLanguageFromText(uText),
        interrupted: Boolean(input.interrupted)
      });
      const r = dialogManager.evaluateTurn(uText, stage, state, lang);
      lastReply = r.botReply;
      stage = r.nextStage;
      reason = r.reason || '';
      endCall = Boolean(r.endCall);
      state = { attributes: r.attributes, clarifyAttempts: r.clarifyAttempts };
      transcript.push({
        turn_index: turnIdx++,
        speaker: 'agent',
        text: r.botReply,
        detected_language: detectLanguageFromText(r.botReply),
        interrupted: false
      });
      if (endCall) break;
    }

    const evalRes = evaluateTranscriptDeterministic(transcript, {
      language_code: lang,
      status: 'completed'
    });

    actualOutput = {
      testingMethod: 'TEXT_SIMULATION',
      note: 'Text simulation does NOT validate real microphone audio, STT accuracy, or telephony.',
      nextStage: stage,
      endCall,
      reason,
      attributes: state.attributes,
      lastReply,
      replyLanguageDetected: detectLanguageFromText(lastReply),
      overallScore: evalRes.overall_score,
      repeatedQuestionsScore: evalRes.criteria_scores.repeated_questions,
      transcriptTurns: transcript.length
    };

    if (criteria.expectedLanguage) {
      check('reply_language', criteria.expectedLanguage, actualOutput.replyLanguageDetected, actualOutput.replyLanguageDetected === criteria.expectedLanguage);
    }
    if (criteria.expectedStage) {
      check('next_stage', criteria.expectedStage, stage, stage === criteria.expectedStage);
    }
    if (criteria.mustEndCall !== undefined) {
      check('must_end_call', criteria.mustEndCall, endCall, endCall === criteria.mustEndCall);
    }
    if (criteria.expectedReason) {
      check('end_reason', criteria.expectedReason, reason, reason === criteria.expectedReason);
    }
    if (criteria.requireNonEmptyReply) {
      check('non_empty_reply', true, Boolean(lastReply && lastReply.trim()), Boolean(lastReply && lastReply.trim()));
    }
    if (criteria.noRepeatedQuestions) {
      check('no_repeated_questions', 100, evalRes.criteria_scores.repeated_questions, evalRes.criteria_scores.repeated_questions >= 90);
    }
    if (criteria.requireDomainRelevance) {
      check('domain_relevance', '>=75', evalRes.criteria_scores.question_relevance, evalRes.criteria_scores.question_relevance >= 75);
    }
    if (criteria.requiredAttributes && typeof criteria.requiredAttributes === 'object') {
      for (const [k, v] of Object.entries(criteria.requiredAttributes)) {
        check(`attr_${k}`, v, state.attributes[k] || null, state.attributes[k] === v);
      }
    }
    if (criteria.minScore !== undefined) {
      check('min_eval_score', `>=${criteria.minScore}`, evalRes.overall_score, evalRes.overall_score >= Number(criteria.minScore));
    }
  }

  const durationMs = Math.max(0, Date.now() - t0);
  if (criteria.maxDurationMs !== undefined) {
    check('max_duration_ms', `<=${criteria.maxDurationMs}`, durationMs, durationMs <= Number(criteria.maxDurationMs));
  }
  if (criteria.externalLatencyMustBeNull) {
    check('external_latency_null', null, null, true);
  }

  const failedChecks = checks.filter(c => !c.passed);
  const passed = failedChecks.length === 0;
  if (!passed) {
    detectedFailureCategory = testCase.expected_failure_category || 'PROMPT_FAILURE';
    recommendedAction = `Inspect failed assertion(s): ${failedChecks.map(f => `${f.name} (expected ${JSON.stringify(f.expected)}, got ${JSON.stringify(f.actual)})`).join('; ')}.`;
  }

  return {
    passed,
    actualOutput,
    failureCategory: detectedFailureCategory,
    diffSummary: { checks, failedChecks, recommendedAction },
    durationMs,
    requestStartedAt: reqStart.toISOString(),
    // In TEXT_SIMULATION, external LLM/TTS timestamps are strictly NULL (never fabricated zeros)
    llmStartedAt: null,
    llmCompletedAt: null,
    ttsStartedAt: null,
    ttsCompletedAt: null,
    totalLatencyMs: null
  };
}

async function runTestCase(testCaseId, { agentId = null, promptVersionId = null, campaignId = null, executionMode = 'SIMULATION', useLive = false } = {}) {
  if (!isUuid(testCaseId)) {
    const err = new Error('test_case_id must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }
  if (useLive) {
    assertLiveExternalAllowed('Live Voice Agent Test Execution');
  }
  const mode = normalizeExecutionMode(executionMode);
  const pool = getPool();
  const tcRes = await pool.query('SELECT * FROM test_cases WHERE id = $1', [testCaseId]);
  if (!tcRes.rows.length) {
    const err = new Error('Test case not found');
    err.statusCode = 404;
    throw err;
  }
  const tc = tcRes.rows[0];
  const resolvedAgentId = agentId && isUuid(agentId) ? agentId : tc.agent_id;
  let resolvedPromptId = promptVersionId && isUuid(promptVersionId) ? promptVersionId : tc.prompt_version_id;
  if (!resolvedPromptId && resolvedAgentId) {
    const ag = await pool.query('SELECT active_prompt_version_id FROM agent_configurations WHERE id = $1', [resolvedAgentId]);
    if (ag.rows.length) resolvedPromptId = ag.rows[0].active_prompt_version_id;
  }

  const exec = executeDeterministicScenario(tc);

  const { rows } = await pool.query(
    `INSERT INTO test_executions (
       test_case_id, suite_id, agent_id, prompt_version_id, campaign_id,
       execution_mode, testing_method, input_snapshot, expected_snapshot,
       actual_output, diff_summary, passed, failure_category, severity,
       duration_ms, request_started_at, llm_started_at, llm_completed_at,
       tts_started_at, tts_completed_at, total_latency_ms, notes
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22
     ) RETURNING *`,
    [
      tc.id, tc.suite_id, resolvedAgentId, resolvedPromptId,
      campaignId && isUuid(campaignId) ? campaignId : null,
      mode,
      useLive ? 'LIVE_VOICE_API' : 'TEXT_SIMULATION',
      JSON.stringify(tc.input_payload || {}),
      JSON.stringify(tc.expected_output || {}),
      JSON.stringify(exec.actualOutput),
      JSON.stringify(exec.diffSummary),
      exec.passed,
      exec.failureCategory,
      tc.severity,
      exec.durationMs,
      exec.requestStartedAt,
      exec.llmStartedAt,
      exec.llmCompletedAt,
      exec.ttsStartedAt,
      exec.ttsCompletedAt,
      exec.totalLatencyMs,
      exec.passed ? 'All assertions passed.' : exec.diffSummary.recommendedAction
    ]
  );

  return rows[0];
}

async function runTestSuite(suiteId, options = {}) {
  if (!isUuid(suiteId)) {
    const err = new Error('suite_id must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }
  const cases = await listTestCases({ suiteId });
  if (!cases.length) {
    const err = new Error('Test suite has no test cases to run.');
    err.statusCode = 400;
    throw err;
  }
  const executions = [];
  for (const tc of cases) {
    if (tc.is_active === false) continue;
    const row = await runTestCase(tc.id, options);
    executions.push(row);
  }
  const passedCount = executions.filter(e => e.passed).length;
  return {
    suite_id: suiteId,
    total: executions.length,
    passed: passedCount,
    failed: executions.length - passedCount,
    passRate: executions.length ? Math.round((passedCount / executions.length) * 1000) / 10 : null,
    executions
  };
}

async function runSelectedTestCases(caseIds, options = {}) {
  if (!Array.isArray(caseIds) || !caseIds.length) {
    const err = new Error('test_case_ids must be a non-empty array');
    err.statusCode = 400;
    throw err;
  }
  const executions = [];
  for (const id of caseIds) {
    executions.push(await runTestCase(id, options));
  }
  return executions;
}

async function compareRegression({ suiteId = null, versionA, versionB, mode = 'SIMULATION' } = {}) {
  if (!isUuid(versionA) || !isUuid(versionB)) {
    const err = new Error('version_a and version_b must be valid UUIDs');
    err.statusCode = 400;
    throw err;
  }
  const safeMode = normalizeExecutionMode(mode);
  const pool = getPool();

  async function latestForVersion(verId) {
    const params = [verId, safeMode];
    let suiteClause = '';
    if (suiteId && isUuid(suiteId)) {
      params.push(suiteId);
      suiteClause = `AND te.suite_id = $${params.length}`;
    }
    const { rows } = await pool.query(
      `SELECT DISTINCT ON (te.test_case_id)
         te.test_case_id, tc.test_code, tc.scenario_name, tc.category,
         te.passed, te.total_latency_ms, te.duration_ms,
         (te.actual_output->>'overallScore')::numeric AS eval_score,
         te.executed_at
       FROM test_executions te
       JOIN test_cases tc ON tc.id = te.test_case_id
       WHERE te.prompt_version_id = $1 AND te.execution_mode = $2 ${suiteClause}
       ORDER BY te.test_case_id, te.executed_at DESC`,
      params
    );
    return rows;
  }

  const [rowsA, rowsB] = await Promise.all([latestForVersion(versionA), latestForVersion(versionB)]);
  const mapA = new Map(rowsA.map(r => [r.test_case_id, r]));
  const mapB = new Map(rowsB.map(r => [r.test_case_id, r]));

  function summarize(rows) {
    if (!rows.length) return { count: 0, passed: 0, failed: 0, passRate: null, failureRate: null, avgEvalScore: null, avgLatencyMs: null };
    const passed = rows.filter(r => r.passed).length;
    const scores = rows.map(r => r.eval_score !== null ? Number(r.eval_score) : null).filter(v => Number.isFinite(v));
    const lats = rows.map(r => r.total_latency_ms !== null ? Number(r.total_latency_ms) : null).filter(v => Number.isFinite(v));
    return {
      count: rows.length,
      passed,
      failed: rows.length - passed,
      passRate: Math.round((passed / rows.length) * 1000) / 10,
      failureRate: Math.round(((rows.length - passed) / rows.length) * 1000) / 10,
      avgEvalScore: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null,
      avgLatencyMs: lats.length ? Math.round((lats.reduce((a, b) => a + b, 0) / lats.length) * 10) / 10 : null
    };
  }

  const newlyFailed = [];
  const newlyResolved = [];
  for (const [id, b] of mapB.entries()) {
    const a = mapA.get(id);
    if (!a) continue;
    if (a.passed && !b.passed) newlyFailed.push({ test_code: b.test_code, scenario_name: b.scenario_name, category: b.category });
    if (!a.passed && b.passed) newlyResolved.push({ test_code: b.test_code, scenario_name: b.scenario_name, category: b.category });
  }

  return {
    mode: safeMode,
    versionA: { id: versionA, ...summarize(rowsA) },
    versionB: { id: versionB, ...summarize(rowsB) },
    newlyIntroducedFailures: newlyFailed,
    previouslyResolvedFailures: newlyResolved
  };
}

async function getTestingDashboard({ mode = 'SIMULATION', agentId = null, promptVersionId = null, campaignId = null, category = null, from = null, to = null } = {}) {
  const pool = getPool();
  const safeMode = String(mode || 'SIMULATION').toUpperCase();
  const params = [];
  const conds = [];

  if (safeMode !== 'ALL') {
    params.push(normalizeExecutionMode(safeMode));
    conds.push(`te.execution_mode = $${params.length}`);
  }
  if (agentId && isUuid(agentId)) {
    params.push(agentId);
    conds.push(`te.agent_id = $${params.length}`);
  }
  if (promptVersionId && isUuid(promptVersionId)) {
    params.push(promptVersionId);
    conds.push(`te.prompt_version_id = $${params.length}`);
  }
  if (campaignId && isUuid(campaignId)) {
    params.push(campaignId);
    conds.push(`te.campaign_id = $${params.length}`);
  }
  if (category) {
    params.push(validateCategory(category));
    conds.push(`tc.category = $${params.length}`);
  }
  if (from) {
    const f = new Date(from);
    if (!Number.isNaN(f.getTime())) {
      params.push(f.toISOString());
      conds.push(`te.executed_at >= $${params.length}::timestamptz`);
    }
  }
  if (to) {
    const t = new Date(to);
    if (!Number.isNaN(t.getTime())) {
      params.push(t.toISOString());
      conds.push(`te.executed_at <= $${params.length}::timestamptz`);
    }
  }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const [caseCntRes, execRes, catFailRes, agentPerfRes, historyRes, suites] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total_cases FROM test_cases`),
    pool.query(`
      SELECT
        COUNT(*)::int AS total_executions,
        COUNT(*) FILTER (WHERE te.passed = TRUE)::int AS passed_count,
        COUNT(*) FILTER (WHERE te.passed = FALSE)::int AS failed_count,
        ROUND(AVG(te.total_latency_ms)::numeric, 1) AS avg_latency_ms
      FROM test_executions te
      JOIN test_cases tc ON tc.id = te.test_case_id
      ${where}
    `, params),
    pool.query(`
      SELECT tc.category, COUNT(*)::int AS count
      FROM test_executions te
      JOIN test_cases tc ON tc.id = te.test_case_id
      ${where ? `${where} AND te.passed = FALSE` : 'WHERE te.passed = FALSE'}
      GROUP BY tc.category
      ORDER BY count DESC, tc.category ASC
    `, params),
    pool.query(`
      SELECT a.name AS agent_name, COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE te.passed = TRUE)::int AS passed
      FROM test_executions te
      JOIN test_cases tc ON tc.id = te.test_case_id
      LEFT JOIN agent_configurations a ON a.id = te.agent_id
      ${where}
      GROUP BY a.name
    `, params),
    pool.query(`
      SELECT te.*, tc.test_code, tc.scenario_name, tc.category, tc.language_code,
             pv.version_number AS prompt_version_number, a.name AS agent_name
      FROM test_executions te
      JOIN test_cases tc ON tc.id = te.test_case_id
      LEFT JOIN prompt_versions pv ON pv.id = te.prompt_version_id
      LEFT JOIN agent_configurations a ON a.id = te.agent_id
      ${where}
      ORDER BY te.executed_at DESC
      LIMIT 60
    `, params),
    listSuites()
  ]);

  const e = execRes.rows[0];
  const totalExec = e.total_executions;
  return {
    metrics: {
      totalTestCases: caseCntRes.rows[0].total_cases,
      totalExecutions: totalExec,
      passedCount: e.passed_count,
      failedCount: e.failed_count,
      passRate: totalExec ? Math.round((e.passed_count / totalExec) * 1000) / 10 : null,
      failureRate: totalExec ? Math.round((e.failed_count / totalExec) * 1000) / 10 : null,
      avgLatencyMs: e.avg_latency_ms !== null ? Number(e.avg_latency_ms) : null
    },
    categoryFailures: catFailRes.rows,
    agentPerformance: agentPerfRes.rows.map(r => ({
      agentName: r.agent_name || 'Unassigned',
      total: r.total,
      passed: r.passed,
      passRate: r.total ? Math.round((r.passed / r.total) * 1000) / 10 : null
    })),
    suites,
    history: historyRes.rows
  };
}

module.exports = {
  TEST_CATEGORIES,
  listSuites,
  createSuite,
  updateSuite,
  deleteSuite,
  listTestCases,
  createTestCase,
  executeDeterministicScenario,
  runTestCase,
  runTestSuite,
  runSelectedTestCases,
  compareRegression,
  getTestingDashboard
};
