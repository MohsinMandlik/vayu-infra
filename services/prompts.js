// Phase 6: Prompt Version Management Service
// - Immutable version history (DB trigger + API enforcement)
// - Atomic single-active-per-agent activation & rollback with FOR UPDATE row lock
// - Readable line-by-line diff comparison (zero dependencies)
// - Real evaluation performance linkage (SIMULATION vs LIVE strictly separated)
// - Deterministic local prompt test runner ($0, zero paid API calls)
const { getPool } = require('../lib/db');
const { normalizeExecutionMode } = require('../lib/config');
const { isUuid } = require('./events');
const { evaluateTranscriptDeterministic } = require('./evaluator');
const dialogManager = require('../voice_studio/dialog_manager');

const TRACKED_CRITERIA = [
  'language_detection_accuracy',
  'customer_intent_recognition',
  'question_relevance',
  'repeated_questions',
  'incorrect_responses',
  'lead_qualification_accuracy',
  'conversation_completion'
];

// Deterministic local test scenarios for Phase 6 Prompt Testing (SIMULATION mode, $0)
const SIMULATION_SCENARIOS = [
  {
    id: 'en_happy_path',
    label: 'English — Complete Qualification',
    language_code: 'en-IN',
    inputs: [
      'I am looking for an investment plot.',
      'Yes, 50 to 60 Lakhs fits my budget.',
      'Within the next 1 to 2 months.',
      'Yes, Sunday 11 AM works for me.'
    ]
  },
  {
    id: 'kn_qualification',
    label: 'Kannada — Investment & Visit',
    language_code: 'kn-IN',
    inputs: [
      'ನಾನು ಹೂಡಿಕೆಗಾಗಿ ನೋಡ್ತಿದ್ದೀನಿ.',
      'ಹೌದು, 50 ರಿಂದ 60 ಲಕ್ಷದ ಬಜೆಟ್ ಸರಿಹೊಂದುತ್ತದೆ.',
      'ಮುಂದಿನ 1 ರಿಂದ 2 ತಿಂಗಳಲ್ಲಿ.',
      'ಹೌದು, ಭಾನುವಾರ ಬೆಳಗ್ಗೆ 11 ಗಂಟೆ ಸರಿ.'
    ]
  },
  {
    id: 'hi_optout',
    label: 'Hindi — Immediate STOP Opt-Out',
    language_code: 'hi-IN',
    inputs: ['मुझे रुचि नहीं है, कॉल मत करो']
  }
];

function computeLineDiff(textA, textB) {
  const a = String(textA || '').split(/\r?\n/);
  const b = String(textB || '').split(/\r?\n/);
  const m = a.length;
  const n = b.length;

  // LCS matrix for readable diff
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const lines = [];
  const added = [];
  const removed = [];
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({ type: 'unchanged', text: a[i], lineA: i + 1, lineB: j + 1 });
      i++; j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ type: 'removed', text: a[i], lineA: i + 1, lineB: null });
      removed.push(a[i]);
      i++;
    } else {
      lines.push({ type: 'added', text: b[j], lineA: null, lineB: j + 1 });
      added.push(b[j]);
      j++;
    }
  }
  while (i < m) {
    lines.push({ type: 'removed', text: a[i], lineA: i + 1, lineB: null });
    removed.push(a[i]);
    i++;
  }
  while (j < n) {
    lines.push({ type: 'added', text: b[j], lineA: null, lineB: j + 1 });
    added.push(b[j]);
    j++;
  }

  return { lines, addedCount: added.length, removedCount: removed.length, added, removed };
}

async function listAgents() {
  const { rows } = await getPool().query(`
    SELECT a.*, pv.version_number AS active_version_number, pv.label AS active_prompt_label
    FROM agent_configurations a
    LEFT JOIN prompt_versions pv ON pv.id = a.active_prompt_version_id
    ORDER BY a.created_at ASC
  `);
  return rows;
}

async function getPromptEvalStats(versionIds, mode = 'SIMULATION') {
  if (!versionIds.length) return new Map();
  const safeMode = String(mode || 'SIMULATION').toUpperCase();
  const params = [versionIds];
  let modeClause = '';
  if (safeMode !== 'ALL') {
    params.push(normalizeExecutionMode(safeMode));
    modeClause = `AND er.execution_mode = $${params.length}`;
  }

  const { rows } = await getPool().query(
    `SELECT
       er.prompt_version_id,
       COUNT(*)::int AS eval_count,
       ROUND(AVG(er.overall_score)::numeric, 1) AS avg_overall,
       ROUND(AVG((er.criteria_scores->>'language_detection_accuracy')::numeric), 1) AS language_detection_accuracy,
       ROUND(AVG((er.criteria_scores->>'customer_intent_recognition')::numeric), 1) AS customer_intent_recognition,
       ROUND(AVG((er.criteria_scores->>'question_relevance')::numeric), 1) AS question_relevance,
       ROUND(AVG((er.criteria_scores->>'repeated_questions')::numeric), 1) AS repeated_questions,
       ROUND(AVG((er.criteria_scores->>'incorrect_responses')::numeric), 1) AS incorrect_responses,
       ROUND(AVG((er.criteria_scores->>'lead_qualification_accuracy')::numeric), 1) AS lead_qualification_accuracy,
       ROUND(AVG((er.criteria_scores->>'conversation_completion')::numeric), 1) AS conversation_completion
     FROM evaluation_results er
     WHERE er.prompt_version_id = ANY($1::uuid[]) ${modeClause}
     GROUP BY er.prompt_version_id`,
    params
  );

  const map = new Map();
  for (const r of rows) {
    const num = (v) => (v === null || v === undefined ? null : Number(v));
    map.set(r.prompt_version_id, {
      evalCount: r.eval_count,
      avgOverall: num(r.avg_overall),
      criteria: Object.fromEntries(TRACKED_CRITERIA.map(k => [k, num(r[k])]))
    });
  }
  return map;
}

async function listPromptVersions({ agentId = null, mode = 'SIMULATION' } = {}) {
  const params = [];
  let where = '';
  if (agentId) {
    if (!isUuid(agentId)) {
      const err = new Error('agent_id must be a valid UUID');
      err.statusCode = 400;
      throw err;
    }
    params.push(agentId);
    where = 'WHERE pv.agent_id = $1';
  }
  const { rows } = await getPool().query(
    `SELECT pv.*, a.agent_code, a.name AS agent_name
     FROM prompt_versions pv
     JOIN agent_configurations a ON a.id = pv.agent_id
     ${where}
     ORDER BY pv.agent_id, pv.version_number DESC`,
    params
  );
  const statsMap = await getPromptEvalStats(rows.map(r => r.id), mode);
  return rows.map(r => ({
    ...r,
    evaluation_metrics: statsMap.get(r.id) || {
      evalCount: 0,
      avgOverall: null,
      criteria: Object.fromEntries(TRACKED_CRITERIA.map(k => [k, null]))
    }
  }));
}

async function createPromptVersion({ agent_id, label, system_prompt, change_summary, created_by = 'operator', activate = false } = {}) {
  if (!agent_id || !isUuid(agent_id)) {
    const err = new Error('agent_id must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }
  const cleanLabel = String(label || '').trim();
  const cleanPrompt = String(system_prompt || '').trim();
  const cleanActor = String(created_by || 'operator').trim() || 'operator';
  if (!cleanLabel || !cleanPrompt) {
    const err = new Error('label and system_prompt are required');
    err.statusCode = 400;
    throw err;
  }

  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    // Lock agent row to serialize version numbering & activation safely
    const agentRes = await client.query('SELECT * FROM agent_configurations WHERE id = $1 FOR UPDATE', [agent_id]);
    if (!agentRes.rows.length) {
      const err = new Error('Agent not found');
      err.statusCode = 404;
      throw err;
    }
    const agent = agentRes.rows[0];
    const maxRes = await client.query(
      'SELECT COALESCE(MAX(version_number), 0)::int AS max_ver FROM prompt_versions WHERE agent_id = $1',
      [agent_id]
    );
    const nextVersion = maxRes.rows[0].max_ver + 1;

    const insRes = await client.query(
      `INSERT INTO prompt_versions (agent_id, version_number, label, system_prompt, change_summary, status, created_by)
       VALUES ($1, $2, $3, $4, $5, 'draft', $6)
       RETURNING *`,
      [agent_id, nextVersion, cleanLabel, cleanPrompt, change_summary ? String(change_summary).trim() : null, cleanActor]
    );
    let created = insRes.rows[0];

    await client.query(
      `INSERT INTO prompt_version_audit (agent_id, prompt_version_id, previous_version_id, action, actor, notes)
       VALUES ($1, $2, $3, 'CREATED', $4, $5)`,
      [agent_id, created.id, agent.active_prompt_version_id, cleanActor, change_summary || `Created version ${nextVersion}`]
    );

    if (activate) {
      const prevId = agent.active_prompt_version_id;
      if (prevId) {
        await client.query(`UPDATE prompt_versions SET status = 'archived' WHERE id = $1 AND status = 'active'`, [prevId]);
      }
      const actRes = await client.query(`UPDATE prompt_versions SET status = 'active' WHERE id = $1 RETURNING *`, [created.id]);
      created = actRes.rows[0];
      await client.query(
        `UPDATE agent_configurations SET active_prompt_version_id = $2, updated_at = NOW() WHERE id = $1`,
        [agent_id, created.id]
      );
      await client.query(
        `INSERT INTO prompt_version_audit (agent_id, prompt_version_id, previous_version_id, action, actor, notes)
         VALUES ($1, $2, $3, 'ACTIVATED', $4, $5)`,
        [agent_id, created.id, prevId, cleanActor, 'Activated on creation']
      );
    }

    await client.query('COMMIT');
    return created;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function activatePromptVersion(versionId, { actor = 'operator', notes = null, isRollback = false } = {}) {
  if (!isUuid(versionId)) {
    const err = new Error('prompt_version_id must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }
  const cleanActor = String(actor || 'operator').trim() || 'operator';
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const targetRes = await client.query('SELECT * FROM prompt_versions WHERE id = $1', [versionId]);
    if (!targetRes.rows.length) {
      const err = new Error('Prompt version not found');
      err.statusCode = 404;
      throw err;
    }
    const target = targetRes.rows[0];

    // Serialize concurrent activations on the agent row
    const agentRes = await client.query('SELECT * FROM agent_configurations WHERE id = $1 FOR UPDATE', [target.agent_id]);
    const prevId = agentRes.rows[0].active_prompt_version_id;

    if (prevId && prevId !== target.id) {
      await client.query(`UPDATE prompt_versions SET status = 'archived' WHERE id = $1 AND status = 'active'`, [prevId]);
    }
    const updatedRes = await client.query(`UPDATE prompt_versions SET status = 'active' WHERE id = $1 RETURNING *`, [target.id]);
    await client.query(
      `UPDATE agent_configurations SET active_prompt_version_id = $2, updated_at = NOW() WHERE id = $1`,
      [target.agent_id, target.id]
    );
    await client.query(
      `INSERT INTO prompt_version_audit (agent_id, prompt_version_id, previous_version_id, action, actor, notes)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [target.agent_id, target.id, prevId, isRollback ? 'ROLLED_BACK' : 'ACTIVATED', cleanActor, notes || (isRollback ? `Rolled back to v${target.version_number}` : `Activated v${target.version_number}`)]
    );

    await client.query('COMMIT');
    return updatedRes.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function rollbackPromptVersion(versionId, { actor = 'operator', confirm = false, notes = null } = {}) {
  if (confirm !== true) {
    const err = new Error('Explicit confirmation (confirm: true) is required before rolling back a prompt version.');
    err.statusCode = 400;
    throw err;
  }
  return activatePromptVersion(versionId, { actor, notes, isRollback: true });
}

async function rejectPromptContentEdit() {
  const err = new Error('Published prompt versions are immutable. Create a new version instead of editing existing content.');
  err.statusCode = 409;
  throw err;
}

async function deletePromptVersion(versionId, { actor = 'operator' } = {}) {
  if (!isUuid(versionId)) {
    const err = new Error('prompt_version_id must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const cur = await client.query('SELECT * FROM prompt_versions WHERE id = $1 FOR UPDATE', [versionId]);
    if (!cur.rows.length) {
      const err = new Error('Prompt version not found');
      err.statusCode = 404;
      throw err;
    }
    const row = cur.rows[0];
    if (row.status === 'active') {
      const err = new Error('Cannot delete the active prompt version. Activate or roll back to another version first.');
      err.statusCode = 409;
      throw err;
    }
    await client.query(
      `INSERT INTO prompt_version_audit (agent_id, prompt_version_id, action, actor, notes)
       VALUES ($1, NULL, 'DELETED', $2, $3)`,
      [row.agent_id, String(actor || 'operator'), `Deleted v${row.version_number} (${row.label})`]
    );
    await client.query('DELETE FROM prompt_versions WHERE id = $1', [versionId]);
    await client.query('COMMIT');
    return { deleted: true, id: versionId };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function comparePromptVersions(idA, idB, { mode = 'SIMULATION' } = {}) {
  if (!isUuid(idA) || !isUuid(idB)) {
    const err = new Error('version_a and version_b must be valid UUIDs');
    err.statusCode = 400;
    throw err;
  }
  const { rows } = await getPool().query(
    'SELECT * FROM prompt_versions WHERE id = ANY($1::uuid[])',
    [[idA, idB]]
  );
  const vA = rows.find(r => r.id === idA);
  const vB = rows.find(r => r.id === idB);
  if (!vA || !vB) {
    const err = new Error('One or both prompt versions not found');
    err.statusCode = 404;
    throw err;
  }

  const safeMode = String(mode || 'SIMULATION').toUpperCase();
  const statsMap = await getPromptEvalStats([idA, idB], safeMode);
  const statsA = statsMap.get(idA) || { evalCount: 0, avgOverall: null, criteria: {} };
  const statsB = statsMap.get(idB) || { evalCount: 0, avgOverall: null, criteria: {} };

  const diff = computeLineDiff(vA.system_prompt, vB.system_prompt);
  const comparable = statsA.evalCount > 0 && statsB.evalCount > 0 && statsA.evalCount === statsB.evalCount;

  return {
    mode: safeMode,
    versionA: { ...vA, evaluation_metrics: statsA },
    versionB: { ...vB, evaluation_metrics: statsB },
    diff,
    comparability: {
      comparable,
      note: statsA.evalCount === 0 || statsB.evalCount === 0
        ? 'Insufficient evaluation data on one or both versions — do not infer performance improvement.'
        : (statsA.evalCount !== statsB.evalCount
          ? `Unequal evaluation sample sizes (v${vA.version_number}: ${statsA.evalCount}, v${vB.version_number}: ${statsB.evalCount}) — compare cautiously.`
          : 'Equal evaluation sample sizes in the same execution mode.')
    }
  };
}

function runPromptSimulationTest({ promptVersion = null, scenarioIds = null } = {}) {
  const chosen = Array.isArray(scenarioIds) && scenarioIds.length
    ? SIMULATION_SCENARIOS.filter(s => scenarioIds.includes(s.id))
    : SIMULATION_SCENARIOS;

  const results = chosen.map(sc => {
    const turns = [
      {
        turn_index: 0,
        speaker: 'agent',
        text: sc.language_code === 'kn-IN'
          ? 'ನಮಸ್ಕಾರ! ವಾಯು ಇನ್‌ಫ್ರಾ ವಿಲ್ಲಾ ಪ್ಲಾಟ್‌ಗಳ ಬಗ್ಗೆ ಕರೆ ಮಾಡುತ್ತಿದ್ದೇನೆ. ಹೂಡಿಕೆಗಾಗಿ ಅಥವಾ ಸ್ವಂತ ಮನೆಗಾಗಿ?'
          : sc.language_code === 'hi-IN'
          ? 'नमस्ते! वायु इंफ्रा विला प्लॉट्स के बारे में कॉल कर रही हूँ। इन्वेस्टमेंट या रहने के लिए?'
          : 'Hello! Calling from Vayu Infra about Aerotropolis villa plots near Bangalore Airport. Investment or self-use?',
        detected_language: sc.language_code,
        interrupted: false
      }
    ];
    let stage = 'GREETING';
    let state = { attributes: {}, clarifyAttempts: 0 };
    let idx = 1;
    for (const userText of sc.inputs) {
      turns.push({ turn_index: idx++, speaker: 'customer', text: userText, detected_language: sc.language_code, interrupted: false });
      const evTurn = dialogManager.evaluateTurn(userText, stage, state, sc.language_code);
      turns.push({ turn_index: idx++, speaker: 'agent', text: evTurn.botReply, detected_language: sc.language_code, interrupted: false });
      stage = evTurn.nextStage;
      state = { attributes: evTurn.attributes, clarifyAttempts: evTurn.clarifyAttempts };
      if (evTurn.endCall) break;
    }
    const evaluation = evaluateTranscriptDeterministic(turns, { language_code: sc.language_code, status: 'completed' });
    return {
      scenarioId: sc.id,
      label: sc.label,
      language_code: sc.language_code,
      execution_mode: 'SIMULATION',
      turns,
      overall_score: evaluation.overall_score,
      criteria_scores: evaluation.criteria_scores,
      issues_count: evaluation.identified_issues.length,
      identified_issues: evaluation.identified_issues
    };
  });

  return {
    execution_mode: 'SIMULATION',
    prompt_version_id: promptVersion ? promptVersion.id : null,
    scenario_count: results.length,
    results
  };
}

async function getPromptAuditLog({ agentId = null, limit = 50 } = {}) {
  const params = [];
  let where = '';
  if (agentId && isUuid(agentId)) {
    params.push(agentId);
    where = 'WHERE pa.agent_id = $1';
  }
  params.push(Math.min(Math.max(Number(limit) || 50, 1), 200));
  const { rows } = await getPool().query(
    `SELECT pa.*, pv.version_number, pv.label, prev.version_number AS previous_version_number
     FROM prompt_version_audit pa
     LEFT JOIN prompt_versions pv ON pv.id = pa.prompt_version_id
     LEFT JOIN prompt_versions prev ON prev.id = pa.previous_version_id
     ${where}
     ORDER BY pa.occurred_at DESC
     LIMIT $${params.length}`,
    params
  );
  return rows;
}

module.exports = {
  TRACKED_CRITERIA,
  SIMULATION_SCENARIOS,
  computeLineDiff,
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
};
