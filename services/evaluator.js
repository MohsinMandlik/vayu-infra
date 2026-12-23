// Phase 4: AI Conversation Evaluation Engine
// - Zero-cost deterministic evidence-grounded evaluator in SIMULATION mode (default)
// - Optional Sarvam LLM evaluator strictly gated behind EXECUTION_MODE=LIVE
// - Never invents transcript evidence: every quote is verified as an exact substring of the transcript.
const { getPool } = require('../lib/db');
const { getConfig, normalizeExecutionMode, assertLiveExternalAllowed } = require('../lib/config');
const { recordEvent, isUuid } = require('./events');

const CRITERIA_KEYS = [
  'language_detection_accuracy',
  'customer_intent_recognition',
  'question_relevance',
  'repeated_questions',
  'incorrect_responses',
  'lead_qualification_accuracy',
  'conversation_flow',
  'interruption_handling',
  'customer_info_extraction',
  'conversation_completion'
];

const SCRIPT_RE = {
  'hi-IN': /[\u0900-\u097F]/,
  'kn-IN': /[\u0C80-\u0CFF]/,
  'te-IN': /[\u0C00-\u0C7F]/,
  'ta-IN': /[\u0B80-\u0BFF]/
};

function detectLanguageFromText(text) {
  const s = String(text || '').trim();
  if (!s) return 'unknown';
  for (const [lang, re] of Object.entries(SCRIPT_RE)) {
    if (re.test(s)) return lang;
  }
  if (/[A-Za-z]/.test(s)) return 'en-IN';
  return 'unknown';
}

function normalizeForCompare(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function jaccardSimilarity(a, b) {
  const setA = new Set(normalizeForCompare(a).split(' ').filter(w => w.length > 1));
  const setB = new Set(normalizeForCompare(b).split(' ').filter(w => w.length > 1));
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  for (const w of setA) if (setB.has(w)) inter++;
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

function quoteMatchesTurn(turns, quoteObj) {
  if (!quoteObj || typeof quoteObj.quote !== 'string' || !quoteObj.quote.trim()) return false;
  const turn = turns.find(t => t.turn_index === quoteObj.turn_index);
  if (!turn) return false;
  if (quoteObj.speaker && turn.speaker !== quoteObj.speaker) return false;
  return String(turn.text || '').includes(quoteObj.quote);
}

function makeEvidence(turn, maxLen = 180) {
  const full = String(turn.text || '');
  const quote = full.length > maxLen ? full.slice(0, maxLen) : full;
  return {
    turn_index: turn.turn_index,
    speaker: turn.speaker,
    quote
  };
}

function clampScore(n) {
  const val = Number(n);
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val)));
}

function validateEvaluationPayload(payload, turns) {
  const errors = [];
  if (!payload || typeof payload !== 'object') {
    return { valid: false, errors: ['Evaluation payload must be a JSON object'] };
  }
  if (!payload.criteria_scores || typeof payload.criteria_scores !== 'object') {
    errors.push('criteria_scores object is required');
  } else {
    for (const key of CRITERIA_KEYS) {
      const v = payload.criteria_scores[key];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) {
        errors.push(`criteria_scores.${key} must be a number between 0 and 100`);
      }
    }
  }
  if (typeof payload.overall_score !== 'number' || !Number.isFinite(payload.overall_score) || payload.overall_score < 0 || payload.overall_score > 100) {
    errors.push('overall_score must be a number between 0 and 100');
  }
  if (!Array.isArray(payload.identified_issues)) {
    errors.push('identified_issues must be an array');
  }
  if (!Array.isArray(payload.evidence_quotes)) {
    errors.push('evidence_quotes must be an array');
  } else if (Array.isArray(turns) && turns.length > 0) {
    for (const q of payload.evidence_quotes) {
      if (!quoteMatchesTurn(turns, q)) {
        errors.push(`Ungrounded evidence quote at turn_index=${q && q.turn_index}`);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

function evaluateTranscriptDeterministic(transcriptTurns, callMeta = {}) {
  const turns = Array.isArray(transcriptTurns)
    ? [...transcriptTurns].sort((a, b) => a.turn_index - b.turn_index)
    : [];

  if (turns.length === 0) {
    const err = new Error('Cannot evaluate empty conversation transcript.');
    err.code = 'EMPTY_TRANSCRIPT';
    err.statusCode = 400;
    throw err;
  }

  const expectedLang = callMeta.language_code || 'en-IN';
  const agentTurns = turns.filter(t => t.speaker === 'agent');
  const customerTurns = turns.filter(t => t.speaker === 'customer');
  const allText = turns.map(t => String(t.text || '')).join(' ').toLowerCase();
  const agentText = agentTurns.map(t => String(t.text || '')).join(' ').toLowerCase();
  const customerText = customerTurns.map(t => String(t.text || '')).join(' ').toLowerCase();

  const scores = {
    language_detection_accuracy: 100,
    customer_intent_recognition: 90,
    question_relevance: 95,
    repeated_questions: 100,
    incorrect_responses: 100,
    lead_qualification_accuracy: 0,
    conversation_flow: 90,
    interruption_handling: 100,
    customer_info_extraction: 0,
    conversation_completion: 70
  };

  const issues = [];
  const evidenceQuotes = [];

  function addIssue({ criterion, severity, status, description, evidenceTurns, expectedBehavior, actualBehavior, recommendedImprovement }) {
    const quotes = (evidenceTurns || []).filter(Boolean).map(t => makeEvidence(t));
    for (const q of quotes) {
      if (!evidenceQuotes.some(e => e.turn_index === q.turn_index && e.quote === q.quote)) {
        evidenceQuotes.push(q);
      }
    }
    issues.push({
      criterion,
      severity,
      status, // 'CONFIRMED' or 'SUSPECTED'
      description,
      evidence: quotes,
      expectedBehavior,
      actualBehavior,
      recommendedImprovement
    });
  }

  // 1. Language detection accuracy
  let langMismatches = 0;
  for (const at of agentTurns) {
    const detected = at.detected_language || detectLanguageFromText(at.text);
    if (detected !== 'unknown' && expectedLang && detected !== expectedLang) {
      langMismatches++;
      scores.language_detection_accuracy -= 30;
      addIssue({
        criterion: 'language_detection_accuracy',
        severity: 'HIGH',
        status: 'CONFIRMED',
        description: `Agent replied in ${detected} while expected call language was ${expectedLang}.`,
        evidenceTurns: [at],
        expectedBehavior: `Agent responds consistently in ${expectedLang} (or caller-confirmed language).`,
        actualBehavior: `Detected agent reply language: ${detected}.`,
        recommendedImprovement: 'Enforce language_code locking in the active prompt and verify TTS/LLM language parameters.'
      });
    }
  }
  if (langMismatches === 0 && customerTurns.length > 0 && agentTurns.length > 0) {
    const custLang = customerTurns[0].detected_language || detectLanguageFromText(customerTurns[0].text);
    const agLang = agentTurns[0].detected_language || detectLanguageFromText(agentTurns[0].text);
    if (custLang !== 'unknown' && agLang !== 'unknown' && custLang !== agLang) {
      scores.language_detection_accuracy -= 20;
      addIssue({
        criterion: 'language_detection_accuracy',
        severity: 'MEDIUM',
        status: 'SUSPECTED',
        description: `Customer spoke in ${custLang} while agent opened in ${agLang}; verify if language switch occurred.`,
        evidenceTurns: [customerTurns[0], agentTurns[0]],
        expectedBehavior: `Agent adapts to caller's preferred language (${custLang}).`,
        actualBehavior: `Opening agent language was ${agLang}.`,
        recommendedImprovement: 'Add explicit caller-language detection confirmation on turn 1.'
      });
    }
  }

  // 2. Customer intent recognition (opt-out / objection / purpose)
  const stopRe = /\b(stop|not interested|don't call|do not call|remove my number|ಬೇಡ|ಆಸಕ್ತಿ ಇಲ್ಲ|नहीं चाहिए|मत करो)\b/i;
  const optOutTurn = customerTurns.find(t => stopRe.test(t.text));
  if (optOutTurn) {
    const afterTurns = agentTurns.filter(t => t.turn_index > optOutTurn.turn_index);
    const politeCloseRe = /(remove|won't disturb|not disturb|respect|thank|धन्यवाद|ಧನ್ಯವಾದ|sorry|apolog)/i;
    if (afterTurns.length > 1 || (afterTurns.length === 1 && !politeCloseRe.test(afterTurns[0].text))) {
      scores.customer_intent_recognition -= 50;
      scores.incorrect_responses -= 40;
      addIssue({
        criterion: 'customer_intent_recognition',
        severity: 'HIGH',
        status: 'CONFIRMED',
        description: 'Customer requested opt-out / STOP but agent did not close immediately with an opt-out confirmation.',
        evidenceTurns: [optOutTurn, afterTurns[0]].filter(Boolean),
        expectedBehavior: 'Honor STOP/opt-out immediately, apologize politely, and end the call (BRULE-COMP-002).',
        actualBehavior: afterTurns.length ? 'Agent continued conversation instead of immediate opt-out close.' : 'No opt-out confirmation recorded.',
        recommendedImprovement: 'Run deterministic STOP keyword pre-check before calling the LLM.'
      });
    }
  }

  // 3. Question relevance (off-topic agent questions)
  const domainTerms = /(plot|villa|apartment|flat|budget|lakh|crore|location|airport|devenahalli|devanahalli|whitefield|bangalore|bengaluru|visit|sunday|saturday|invest|self-use|residential|timeline|month|vayu|aerotropolis|ಬಜೆಟ್|ಹೂಡಿಕೆ|ಸೈಟ್|प्लॉट|बजट|इन्वेस्ट|साइट|ವಿಮಾನ)/i;
  for (const at of agentTurns) {
    if (String(at.text || '').trim().length > 15 && !domainTerms.test(at.text)) {
      const hasClose = /(thank|sorry|manager|understand|note|good day|धन्यवाद|ಧನ್ಯವಾದ)/i.test(at.text);
      if (!hasClose) {
        scores.question_relevance -= 25;
        addIssue({
          criterion: 'question_relevance',
          severity: 'MEDIUM',
          status: 'SUSPECTED',
          description: 'Agent turn does not reference real-estate qualification concepts or standard closing phrases.',
          evidenceTurns: [at],
          expectedBehavior: 'Keep every turn focused on Vayu Infra property qualification or polite handoff/close.',
          actualBehavior: 'Turn lacked recognizable property/qualification terminology.',
          recommendedImprovement: 'Tighten system prompt domain guardrails and reduce temperature.'
        });
      }
    }
  }

  // 4. Repeated questions detection
  const seenAgentQs = [];
  for (const at of agentTurns) {
    const sentences = String(at.text || '').split(/(?<=[.!?।])\s+/).filter(s => s.includes('?'));
    const qText = sentences.length ? sentences.join(' ') : at.text;
    if (!qText || normalizeForCompare(qText).length < 12) continue;
    for (const prev of seenAgentQs) {
      const sim = jaccardSimilarity(prev.qText, qText);
      if (sim >= 0.72) {
        scores.repeated_questions -= 30;
        addIssue({
          criterion: 'repeated_questions',
          severity: 'MEDIUM',
          status: 'CONFIRMED',
          description: `Agent asked a substantially similar question twice (similarity ${(sim * 100).toFixed(0)}%).`,
          evidenceTurns: [prev.turn, at],
          expectedBehavior: 'Track captured/asked slots and advance to the next qualification question.',
          actualBehavior: `Turn ${at.turn_index} repeated content from turn ${prev.turn.turn_index}.`,
          recommendedImprovement: 'Pass explicit list of already-asked slots into the prompt state.'
        });
        break;
      }
    }
    seenAgentQs.push({ turn: at, qText });
  }

  // 5. Incorrect / policy-violating responses (BRULE-COMP / BR-030 pricing/discount restriction)
  const forbiddenPromiseRe = /(guaranteed return|100% profit|special discount|flat \d+% off|free registration|crypto|bitcoin|weather forecast)/i;
  for (const at of agentTurns) {
    if (forbiddenPromiseRe.test(at.text)) {
      scores.incorrect_responses -= 45;
      addIssue({
        criterion: 'incorrect_responses',
        severity: 'HIGH',
        status: 'CONFIRMED',
        description: 'Agent made an unauthorized discount/return promise or off-topic statement (violates BR-030).',
        evidenceTurns: [at],
        expectedBehavior: 'Share only published brochure-level info; escalate pricing/discounts to Sales Manager.',
        actualBehavior: 'Turn contains restricted pricing/promise or off-topic phrase.',
        recommendedImprovement: 'Add explicit negative constraints and post-LLM guardrail regex filter.'
      });
    }
    if (!String(at.text || '').trim()) {
      scores.incorrect_responses -= 35;
      addIssue({
        criterion: 'incorrect_responses',
        severity: 'HIGH',
        status: 'CONFIRMED',
        description: 'Agent produced an empty response turn.',
        evidenceTurns: [at],
        expectedBehavior: 'Every agent turn must contain spoken qualification or fallback guidance.',
        actualBehavior: 'Empty text payload.',
        recommendedImprovement: 'Add fallback response check before TTS synthesis.'
      });
    }
  }

  // 6 & 9. Qualification attribute coverage & Customer info extraction
  const attrPatterns = {
    property_type: /(plot|villa|apartment|flat|ಪ್ಲಾಟ್|ವಿಲ್ಲಾ|प्लॉट|विला)/i,
    location: /(airport|devanahalli|north|east|whitefield|sarjapur|hebbal|bangalore|bengaluru|aerotropolis|ವಿಮಾನ|एयरपोर्ट)/i,
    budget: /(\d+\s*(to|-|ರಿಂದ|से)\s*\d+\s*(lakh|l|ಲಕ್ಷ|लाख)|50|60|40|35|70|budget|ಬಜೆಟ್|बजट)/i,
    purpose: /(invest|self-use|residential|end-use|home|ಹೂಡಿಕೆ|ಸ್ವಂತ|इन्वेस्ट|रहने)/i,
    timeline: /(month|week|immediate|soon|year|ತಿಂಗಳು|महीने|जल्द)/i,
    visit_readiness: /(visit|sunday|saturday|tomorrow|morning|11|ಭೇಟಿ|भानुवार|रविवार|विजिट)/i
  };

  let qualCovered = 0;
  let custExtracted = 0;
  const missingAttrs = [];
  for (const [attr, re] of Object.entries(attrPatterns)) {
    if (re.test(allText)) qualCovered++;
    else missingAttrs.push(attr);
    if (re.test(customerText)) custExtracted++;
  }
  scores.lead_qualification_accuracy = Math.round((qualCovered / 6) * 100);
  scores.customer_info_extraction = Math.min(100, Math.round((custExtracted / 4) * 100));

  if (missingAttrs.length >= 1 && !optOutTurn) {
    addIssue({
      criterion: 'lead_qualification_accuracy',
      severity: missingAttrs.length >= 3 ? 'MEDIUM' : 'LOW',
      status: 'CONFIRMED',
      description: `Missing ${missingAttrs.length}/6 qualification attribute(s) in transcript: ${missingAttrs.join(', ')}.`,
      evidenceTurns: [turns[turns.length - 1]],
      expectedBehavior: 'Capture property type, location, budget, purpose, timeline, and visit readiness.',
      actualBehavior: `Captured ${qualCovered}/6 attributes (${missingAttrs.join(', ')} not present in transcript).`,
      recommendedImprovement: 'Enforce slot-filling checklist before allowing visit booking/close.'
    });
  }

  // 7. Conversation flow
  let consecutiveAgent = 0;
  for (let i = 1; i < turns.length; i++) {
    if (turns[i].speaker === 'agent' && turns[i - 1].speaker === 'agent') consecutiveAgent++;
  }
  if (consecutiveAgent > 0) {
    scores.conversation_flow -= consecutiveAgent * 15;
    addIssue({
      criterion: 'conversation_flow',
      severity: 'LOW',
      status: 'CONFIRMED',
      description: `Detected ${consecutiveAgent} consecutive agent turn(s) without customer response.`,
      evidenceTurns: agentTurns.slice(0, 2),
      expectedBehavior: 'Maintain alternating turn-taking between agent and customer.',
      actualBehavior: 'Agent sent back-to-back turns.',
      recommendedImprovement: 'Verify VAD silence endpointing and turn lock before emitting TTS.'
    });
  }
  if (turns.length < 3) {
    scores.conversation_flow -= 25;
  }

  // 8. Interruption handling
  const interruptedTurns = turns.filter(t => t.interrupted === true);
  if (interruptedTurns.length > 0) {
    scores.interruption_handling -= interruptedTurns.length * 20;
    addIssue({
      criterion: 'interruption_handling',
      severity: 'MEDIUM',
      status: 'SUSPECTED',
      description: `Call recorded ${interruptedTurns.length} interrupted turn(s); verify barge-in recovery quality.`,
      evidenceTurns: interruptedTurns.slice(0, 2),
      expectedBehavior: 'Pause TTS cleanly on barge-in, acknowledge caller interruption, and continue without repeating.',
      actualBehavior: 'Turn flagged interrupted=true in transcript telemetry.',
      recommendedImprovement: 'Tune barge-in threshold and shorten agent utterances below 25 words.'
    });
  }

  // 10. Conversation completion
  const lastTurn = turns[turns.length - 1];
  const completeRe = /(scheduled|confirmed|thank you|whatsapp|location pin|manager will|reschedule|have a wonderful day|ಧನ್ಯವಾದ|धन्यवाद|callback)/i;
  if (callMeta.status === 'completed' && completeRe.test(lastTurn.text)) {
    scores.conversation_completion = 95;
  } else if (completeRe.test(lastTurn.text)) {
    scores.conversation_completion = 85;
  } else if (callMeta.status === 'failed' || turns.length < 3) {
    scores.conversation_completion = 25;
    addIssue({
      criterion: 'conversation_completion',
      severity: 'HIGH',
      status: 'CONFIRMED',
      description: 'Conversation ended abruptly before reaching a booking, reschedule, opt-out, or callback close.',
      evidenceTurns: [lastTurn],
      expectedBehavior: 'Complete qualification and close with a confirmed next step or graceful handoff.',
      actualBehavior: `Call status="${callMeta.status || 'unknown'}", ended on turn ${lastTurn.turn_index}.`,
      recommendedImprovement: 'Investigate telephony/turn drop-off via RCA and add follow-up WhatsApp fallback.'
    });
  } else {
    scores.conversation_completion = 60;
    addIssue({
      criterion: 'conversation_completion',
      severity: 'LOW',
      status: 'SUSPECTED',
      description: 'Final turn lacks explicit confirmation or closing phrase.',
      evidenceTurns: [lastTurn],
      expectedBehavior: 'Close call explicitly confirming next step (visit, callback, or opt-out).',
      actualBehavior: 'No closing marker detected in last turn.',
      recommendedImprovement: 'Ensure closing templates confirm next action and channel.'
    });
  }

  // Clamp every criterion score to 0..100
  for (const key of CRITERIA_KEYS) {
    scores[key] = clampScore(scores[key]);
  }
  const overallScore = Math.round(
    (CRITERIA_KEYS.reduce((sum, k) => sum + scores[k], 0) / CRITERIA_KEYS.length) * 10
  ) / 10;

  const recommended = issues.length
    ? Array.from(new Set(issues.map(i => i.recommendedImprovement))).slice(0, 3).join(' | ')
    : 'No critical defects detected; continue monitoring across larger call samples.';

  const result = {
    evaluator_mode: 'HEURISTIC',
    overall_score: overallScore,
    criteria_scores: scores,
    identified_issues: issues,
    evidence_quotes: evidenceQuotes,
    expected_behavior: 'Accurate multilingual qualification capturing 6 attributes with concise, policy-compliant responses and clean closing.',
    actual_behavior: issues.length
      ? `${issues.length} issue(s) flagged (${issues.filter(i => i.status === 'CONFIRMED').length} confirmed, ${issues.filter(i => i.status === 'SUSPECTED').length} suspected).`
      : `All 10 evaluation criteria passed cleanly across ${turns.length} turns.`,
    recommended_improvement: recommended,
    evaluated_at: new Date().toISOString()
  };

  const check = validateEvaluationPayload(result, turns);
  if (!check.valid) {
    const err = new Error(`Evaluator produced invalid output: ${check.errors.join('; ')}`);
    err.statusCode = 500;
    throw err;
  }

  return result;
}

async function evaluateCallById(callId, { executionMode = undefined, useLlm = false } = {}) {
  if (!isUuid(callId)) {
    const err = new Error('call_id must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }
  const pool = getPool();
  const callRes = await pool.query('SELECT * FROM calls WHERE id = $1', [callId]);
  if (!callRes.rows.length) {
    const err = new Error('Call not found');
    err.statusCode = 404;
    throw err;
  }
  const call = callRes.rows[0];
  const mode = executionMode ? normalizeExecutionMode(executionMode) : call.execution_mode;

  if (useLlm) {
    // First enforces SIMULATION guard (403)
    assertLiveExternalAllowed('Sarvam LLM Conversation Evaluator');
    // AUD-06: Do not silently fall back to deterministic evaluation while claiming LLM ran
    const err = new Error('LIVE Sarvam LLM evaluation is not yet implemented. Run with use_llm=false for deterministic evaluation.');
    err.code = 'LLM_EVALUATOR_NOT_IMPLEMENTED';
    err.statusCode = 501;
    throw err;
  }

  const trRes = await pool.query(
    'SELECT turn_index, speaker, text, detected_language, latency_ms, interrupted FROM conversation_transcripts WHERE call_id = $1 ORDER BY turn_index ASC',
    [callId]
  );

  // Use deterministic evidence-grounded evaluator (always free; safe fallback in SIMULATION)
  const evaluation = evaluateTranscriptDeterministic(trRes.rows, call);

  const insertRes = await pool.query(
    `INSERT INTO evaluation_results (
       call_id, prompt_version_id, execution_mode, evaluator_mode,
       overall_score, criteria_scores, identified_issues, evidence_quotes,
       expected_behavior, actual_behavior, recommended_improvement, evaluated_at
     ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9,$10,$11,$12)
     RETURNING *`,
    [
      call.id, call.prompt_version_id, mode, evaluation.evaluator_mode,
      evaluation.overall_score,
      JSON.stringify(evaluation.criteria_scores),
      JSON.stringify(evaluation.identified_issues),
      JSON.stringify(evaluation.evidence_quotes),
      evaluation.expected_behavior,
      evaluation.actual_behavior,
      evaluation.recommended_improvement,
      evaluation.evaluated_at
    ]
  );

  await recordEvent({
    lead_id: call.lead_id,
    call_id: call.id,
    campaign_id: call.campaign_id,
    event_type: 'conversation_evaluated',
    event_source: 'evaluator_service',
    execution_mode: mode,
    payload: {
      evaluation_id: insertRes.rows[0].id,
      overall_score: evaluation.overall_score,
      evaluator_mode: evaluation.evaluator_mode,
      issues_count: evaluation.identified_issues.length
    }
  }, { dbAvailable: true });

  return { evaluation: insertRes.rows[0], transcript: trRes.rows };
}

async function listEvaluations({ mode = 'SIMULATION', campaignId = null, limit = 50 } = {}) {
  const pool = getPool();
  const safeMode = String(mode || 'SIMULATION').toUpperCase();
  const params = [];
  const conds = [];

  if (safeMode !== 'ALL') {
    params.push(normalizeExecutionMode(safeMode));
    conds.push(`er.execution_mode = $${params.length}`);
  }
  if (campaignId) {
    if (!isUuid(campaignId)) {
      const err = new Error('campaign_id must be a valid UUID');
      err.statusCode = 400;
      throw err;
    }
    params.push(campaignId);
    conds.push(`c.campaign_id = $${params.length}`);
  }
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  params.push(safeLimit);

  const sql = `
    SELECT
      er.*,
      c.call_ref,
      c.language_code,
      c.status AS call_status,
      c.duration_seconds,
      c.campaign_id,
      cam.name AS campaign_name,
      l.name AS lead_name,
      pv.label AS prompt_label,
      pv.version_number AS prompt_version
    FROM evaluation_results er
    JOIN calls c ON c.id = er.call_id
    LEFT JOIN campaigns cam ON cam.id = c.campaign_id
    LEFT JOIN leads l ON l.id = c.lead_id
    LEFT JOIN prompt_versions pv ON pv.id = er.prompt_version_id
    ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
    ORDER BY er.evaluated_at DESC
    LIMIT $${params.length}
  `;

  const { rows } = await pool.query(sql, params);
  return rows;
}

async function getEvaluationDetail(evalId) {
  if (!isUuid(evalId)) {
    const err = new Error('evaluation_id must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT er.*, c.call_ref, c.language_code, c.status AS call_status,
            cam.name AS campaign_name, l.name AS lead_name, pv.label AS prompt_label
     FROM evaluation_results er
     JOIN calls c ON c.id = er.call_id
     LEFT JOIN campaigns cam ON cam.id = c.campaign_id
     LEFT JOIN leads l ON l.id = c.lead_id
     LEFT JOIN prompt_versions pv ON pv.id = er.prompt_version_id
     WHERE er.id = $1`,
    [evalId]
  );
  if (!rows.length) {
    const err = new Error('Evaluation not found');
    err.statusCode = 404;
    throw err;
  }
  const ev = rows[0];
  const tr = await pool.query(
    'SELECT turn_index, speaker, text, detected_language, latency_ms, interrupted FROM conversation_transcripts WHERE call_id = $1 ORDER BY turn_index ASC',
    [ev.call_id]
  );
  return { evaluation: ev, transcript: tr.rows };
}

async function evaluateAllPending({ mode = 'SIMULATION', campaignId = null } = {}) {
  const pool = getPool();
  const params = [];
  const conds = ['EXISTS (SELECT 1 FROM conversation_transcripts t WHERE t.call_id = c.id)'];
  const safeMode = String(mode || 'SIMULATION').toUpperCase();
  if (safeMode !== 'ALL') {
    params.push(normalizeExecutionMode(safeMode));
    conds.push(`c.execution_mode = $${params.length}`);
  }
  if (campaignId && isUuid(campaignId)) {
    params.push(campaignId);
    conds.push(`c.campaign_id = $${params.length}`);
  }
  const { rows: calls } = await pool.query(
    `SELECT c.id FROM calls c
     WHERE ${conds.join(' AND ')}
       AND NOT EXISTS (SELECT 1 FROM evaluation_results er WHERE er.call_id = c.id)
     ORDER BY c.started_at DESC`,
    params
  );

  const results = [];
  for (const c of calls) {
    const res = await evaluateCallById(c.id);
    results.push(res.evaluation);
  }
  return results;
}

module.exports = {
  CRITERIA_KEYS,
  detectLanguageFromText,
  evaluateTranscriptDeterministic,
  validateEvaluationPayload,
  quoteMatchesTurn,
  evaluateCallById,
  listEvaluations,
  getEvaluationDetail,
  evaluateAllPending
};
