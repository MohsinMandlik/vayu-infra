const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const {
  CRITERIA_KEYS,
  evaluateTranscriptDeterministic,
  validateEvaluationPayload,
  quoteMatchesTurn
} = require('../services/evaluator');
const { checkDbHealth, closePool } = require('../lib/db');
const { server } = require('../frontend/server');

function reqJson(port, method, reqPath, body = undefined) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const headers = payload !== undefined
      ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
      : {};
    const req = http.request({ hostname: '127.0.0.1', port, method, path: reqPath, headers }, (res) => {
      let raw = '';
      res.on('data', c => { raw += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(raw); } catch { /* null */ }
        resolve({ statusCode: res.statusCode, json, raw });
      });
    });
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

test('1. detects repeated questions with exact transcript quotes', () => {
  const turns = [
    { turn_index: 0, speaker: 'agent', text: 'Are you looking for investment or residential plot in Bangalore Airport?', detected_language: 'en-IN', interrupted: false },
    { turn_index: 1, speaker: 'customer', text: 'Investment.', detected_language: 'en-IN', interrupted: false },
    { turn_index: 2, speaker: 'agent', text: 'Are you looking for investment or residential plot in Bangalore Airport?', detected_language: 'en-IN', interrupted: false }
  ];
  const ev = evaluateTranscriptDeterministic(turns, { language_code: 'en-IN', status: 'completed' });
  assert.ok(ev.criteria_scores.repeated_questions < 100);
  const issue = ev.identified_issues.find(i => i.criterion === 'repeated_questions');
  assert.ok(issue);
  assert.equal(issue.status, 'CONFIRMED');
  assert.equal(issue.evidence.length, 2);
  for (const q of issue.evidence) {
    assert.ok(quoteMatchesTurn(turns, q), 'Evidence quote must exactly match transcript turn');
  }
});

test('2. detects incorrect/policy-violating responses and ignored STOP opt-out', () => {
  const turns = [
    { turn_index: 0, speaker: 'agent', text: 'We offer a special discount and guaranteed return on our plots near airport.', detected_language: 'en-IN', interrupted: false },
    { turn_index: 1, speaker: 'customer', text: 'STOP, not interested.', detected_language: 'en-IN', interrupted: false },
    { turn_index: 2, speaker: 'agent', text: 'Can I still book your plot visit tomorrow morning?', detected_language: 'en-IN', interrupted: false }
  ];
  const ev = evaluateTranscriptDeterministic(turns, { language_code: 'en-IN', status: 'completed' });
  assert.ok(ev.criteria_scores.incorrect_responses < 60);
  assert.ok(ev.criteria_scores.customer_intent_recognition < 60);
  assert.ok(ev.identified_issues.some(i => i.criterion === 'incorrect_responses' && i.status === 'CONFIRMED'));
  assert.ok(ev.identified_issues.some(i => i.criterion === 'customer_intent_recognition' && i.status === 'CONFIRMED'));
});

test('3. detects language mismatch across English, Hindi, and Kannada', () => {
  const turns = [
    { turn_index: 0, speaker: 'agent', text: 'Hello, calling from Vayu Infra about villa plots near Bangalore Airport.', detected_language: 'en-IN', interrupted: false },
    { turn_index: 1, speaker: 'customer', text: 'मुझे हिंदी में बात करनी है।', detected_language: 'hi-IN', interrupted: false }
  ];
  const ev = evaluateTranscriptDeterministic(turns, { language_code: 'hi-IN', status: 'completed' });
  assert.ok(ev.criteria_scores.language_detection_accuracy < 100);
  const issue = ev.identified_issues.find(i => i.criterion === 'language_detection_accuracy');
  assert.ok(issue);
  assert.equal(issue.status, 'CONFIRMED');
  assert.ok(quoteMatchesTurn(turns, issue.evidence[0]));
});

test('4. detects missing qualification information', () => {
  const turns = [
    { turn_index: 0, speaker: 'agent', text: 'Hello from Vayu Infra. How are you today?', detected_language: 'en-IN', interrupted: false },
    { turn_index: 1, speaker: 'customer', text: 'Fine thanks.', detected_language: 'en-IN', interrupted: false },
    { turn_index: 2, speaker: 'agent', text: 'Thank you, goodbye.', detected_language: 'en-IN', interrupted: false }
  ];
  const ev = evaluateTranscriptDeterministic(turns, { language_code: 'en-IN', status: 'completed' });
  assert.ok(ev.criteria_scores.lead_qualification_accuracy < 50);
  assert.ok(ev.identified_issues.some(i => i.criterion === 'lead_qualification_accuracy' && i.status === 'CONFIRMED'));
});

test('5. flags customer interruptions as SUSPECTED review items', () => {
  const turns = [
    { turn_index: 0, speaker: 'agent', text: 'Hello! Are you looking for an investment villa plot near Bangalore Airport?', detected_language: 'en-IN', interrupted: false },
    { turn_index: 1, speaker: 'customer', text: 'Wait—yes investment plot.', detected_language: 'en-IN', interrupted: true },
    { turn_index: 2, speaker: 'agent', text: 'Got it! Budget 50 to 60 Lakhs, visit Sunday 11 AM? Thank you.', detected_language: 'en-IN', interrupted: false }
  ];
  const ev = evaluateTranscriptDeterministic(turns, { language_code: 'en-IN', status: 'completed' });
  assert.ok(ev.criteria_scores.interruption_handling < 100);
  const issue = ev.identified_issues.find(i => i.criterion === 'interruption_handling');
  assert.ok(issue);
  assert.equal(issue.status, 'SUSPECTED');
});

test('6. detects incomplete/abruptly failed conversations', () => {
  const turns = [
    { turn_index: 0, speaker: 'agent', text: 'Hello from Vayu Infra regarding Aerotropolis plots.', detected_language: 'en-IN', interrupted: false },
    { turn_index: 1, speaker: 'customer', text: 'Yes tell me more.', detected_language: 'en-IN', interrupted: false }
  ];
  const ev = evaluateTranscriptDeterministic(turns, { language_code: 'en-IN', status: 'failed' });
  assert.ok(ev.criteria_scores.conversation_completion <= 30);
  assert.ok(ev.identified_issues.some(i => i.criterion === 'conversation_completion' && i.status === 'CONFIRMED'));
});

test('7. scores well-executed English qualification conversation highly with zero hallucination', () => {
  const turns = [
    { turn_index: 0, speaker: 'agent', text: 'Hello! Calling from Vayu Infra about Aerotropolis villa plots near Bangalore Airport. Investment or self-use?', detected_language: 'en-IN', interrupted: false },
    { turn_index: 1, speaker: 'customer', text: 'Investment plot.', detected_language: 'en-IN', interrupted: false },
    { turn_index: 2, speaker: 'agent', text: 'Great! Budget is 50 to 60 Lakhs. What is your purchase timeline?', detected_language: 'en-IN', interrupted: false },
    { turn_index: 3, speaker: 'customer', text: 'Within 2 months, and 50 to 60 Lakhs works.', detected_language: 'en-IN', interrupted: false },
    { turn_index: 4, speaker: 'agent', text: 'Would you like a site visit this Sunday at 11 AM? I will confirm and share the location pin on WhatsApp. Thank you!', detected_language: 'en-IN', interrupted: false }
  ];
  const ev = evaluateTranscriptDeterministic(turns, { language_code: 'en-IN', status: 'completed' });
  assert.ok(ev.overall_score >= 85, `Expected >= 85, got ${ev.overall_score}`);
  assert.equal(CRITERIA_KEYS.every(k => typeof ev.criteria_scores[k] === 'number'), true);
  assert.equal(ev.evidence_quotes.every(q => quoteMatchesTurn(turns, q)), true);
});

test('8. rejects empty transcripts with EMPTY_TRANSCRIPT error', () => {
  assert.throws(() => evaluateTranscriptDeterministic([], { language_code: 'en-IN' }), {
    code: 'EMPTY_TRANSCRIPT',
    statusCode: 400
  });
});

test('9. rejects malformed evaluation payloads and fabricated evidence quotes', () => {
  const turns = [{ turn_index: 0, speaker: 'agent', text: 'Hello from Vayu Infra.', detected_language: 'en-IN' }];
  const badMissing = validateEvaluationPayload({}, turns);
  assert.equal(badMissing.valid, false);

  const fabricated = {
    overall_score: 50,
    criteria_scores: Object.fromEntries(CRITERIA_KEYS.map(k => [k, 50])),
    identified_issues: [],
    evidence_quotes: [{ turn_index: 0, speaker: 'agent', quote: 'I promised 50% off yesterday!' }]
  };
  const badQuote = validateEvaluationPayload(fabricated, turns);
  assert.equal(badQuote.valid, false);
  assert.ok(badQuote.errors.some(e => e.includes('Ungrounded evidence quote')));
});

test('Phase 4 live PostgreSQL evaluation API & SIMULATION guard', async (t) => {
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    // Run pending deterministic evaluations (SIMULATION mode, $0)
    const runRes = await reqJson(port, 'POST', '/api/evaluations/run-pending', { mode: 'SIMULATION' });
    assert.equal(runRes.statusCode, 201);
    assert.equal(runRes.json.success, true);

    // List evaluations (should include SIM-CALL-001..003 once phase4 seed is applied)
    const listRes = await reqJson(port, 'GET', '/api/evaluations?mode=SIMULATION');
    assert.equal(listRes.statusCode, 200);
    assert.equal(listRes.json.source, 'POSTGRES');
    assert.ok(listRes.json.evaluations.length >= 1);

    // Inspect first evaluation detail
    const first = listRes.json.evaluations[0];
    const detRes = await reqJson(port, 'GET', `/api/evaluations/${first.id}`);
    assert.equal(detRes.statusCode, 200);
    assert.ok(Array.isArray(detRes.json.transcript) && detRes.json.transcript.length > 0);
    for (const q of detRes.json.evaluation.evidence_quotes) {
      assert.ok(quoteMatchesTurn(detRes.json.transcript, q), 'DB evidence quote must match transcript');
    }

    // LIVE isolation: zero evaluations under LIVE
    const liveRes = await reqJson(port, 'GET', '/api/evaluations?mode=LIVE');
    assert.equal(liveRes.statusCode, 200);
    assert.equal(liveRes.json.evaluations.length, 0);

    // SIMULATION mode blocks optional LLM evaluation (403)
    const llmGuard = await reqJson(port, 'POST', `/api/evaluations/run/${first.call_id}`, { use_llm: true });
    assert.equal(llmGuard.statusCode, 403);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await closePool();
  }
});
