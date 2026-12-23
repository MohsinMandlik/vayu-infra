// Zero-cost tests for Option A: Backend-Proxied Live Browser Voice Testing
// Uses mocked Sarvam client — makes ZERO paid API calls and cleans up all test rows.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const browserVoice = require('../services/browser_voice');
const { checkDbHealth, closePool, getPool } = require('../lib/db');
const { server } = require('../frontend/server');

// Portability: mocked BROWSER_LIVE tests require a non-empty SARVAM_API_KEY check in startSession().
// Never uses a real key or makes real Sarvam API calls; restores original env value after the file runs.
const _origSarvamApiKey = process.env.SARVAM_API_KEY;
test.before(() => {
  if (!process.env.SARVAM_API_KEY) {
    process.env.SARVAM_API_KEY = 'mock-test-key';
  }
});
test.after(() => {
  if (_origSarvamApiKey === undefined) {
    delete process.env.SARVAM_API_KEY;
  } else {
    process.env.SARVAM_API_KEY = _origSarvamApiKey;
  }
});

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
        try { json = JSON.parse(raw); } catch { /* text/html */ }
        resolve({ statusCode: res.statusCode, json, raw });
      });
    });
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

test('browser voice status never leaks API key and declares honest turn-based capabilities', async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    const status = await reqJson(port, 'GET', '/api/browser-voice/status');
    assert.equal(status.statusCode, 200);
    assert.equal(status.json.apiKey, undefined);
    assert.equal(status.json.sarvamApiKey, undefined);
    assert.equal(status.json.audioSavedToDisk, false);
    assert.equal(status.json.defaultMaxDurationSec, 120);
    assert.equal(status.json.automaticRetries, 0);
    assert.equal(status.json.maxConcurrentLiveSessions, 1);
    assert.equal(status.json.remainingBalanceVerified, false);
    assert.equal(status.json.capabilities.turnBasedAudio, true);
    assert.equal(status.json.capabilities.realTimeStreaming, false);
    assert.equal(status.json.capabilities.voiceInterruptionBargeIn, false);
    assert.equal(status.json.capabilities.partialTranscripts, false);

    const page = await reqJson(port, 'GET', '/browser-voice.html');
    assert.equal(page.statusCode, 200);
    assert.ok(page.raw.includes('turn-based STT'));
    assert.ok(!page.raw.includes('SARVAM_API_KEY'));
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('browser voice lifecycle: cost confirmation guard, SIMULATION dry-run, mocked BROWSER_LIVE, duration cap & stop', async (t) => {
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  const createdCallIds = [];
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();

  try {
    // 1. BROWSER_LIVE without explicit allow_live_cost confirmation is rejected (400)
    const blocked = await reqJson(port, 'POST', '/api/browser-voice/sessions', {
      session_mode: 'BROWSER_LIVE',
      language_code: 'en-IN',
      allow_live_cost: false
    });
    assert.equal(blocked.statusCode, 400);
    assert.ok(blocked.json.error.includes('allow_live_cost'));

    // 2. SIMULATION dry-run session (₹0, NULL external latency)
    const simStart = await reqJson(port, 'POST', '/api/browser-voice/sessions', {
      session_mode: 'SIMULATION',
      language_code: 'en-IN',
      max_duration_sec: 120
    });
    assert.equal(simStart.statusCode, 201);
    assert.equal(simStart.json.session.provider, 'BROWSER_SIMULATION');
    assert.equal(simStart.json.session.executionMode, 'SIMULATION');
    const simId = simStart.json.session.sessionId;
    createdCallIds.push(simId);

    const simTurn = await reqJson(port, 'POST', `/api/browser-voice/sessions/${simId}/turn`, {
      text_input: 'I am looking for an investment plot.'
    });
    assert.equal(simTurn.statusCode, 200);
    assert.equal(simTurn.json.latencies.totalLatencyMs, null);
    assert.equal(simTurn.json.audioBase64, null);

    const simEnd = await reqJson(port, 'POST', `/api/browser-voice/sessions/${simId}/end`, { reason: 'TEST_DONE' });
    assert.equal(simEnd.statusCode, 200);

    // 3. Stopped session immediately rejects further turns (409)
    const afterEnd = await reqJson(port, 'POST', `/api/browser-voice/sessions/${simId}/turn`, { text_input: 'hello?' });
    assert.equal(afterEnd.statusCode, 409);

    // 4. Mocked BROWSER_LIVE session (uses mock client — ZERO paid API calls)
    const liveSess = await browserVoice.startSession({
      sessionMode: 'BROWSER_LIVE',
      languageCode: 'hi-IN',
      allowLiveCost: true,
      maxDurationSec: 60
    });
    createdCallIds.push(liveSess.sessionId);
    assert.equal(liveSess.provider, 'BROWSER_LIVE');
    assert.equal(liveSess.executionMode, 'LIVE');

    // 4b. Second concurrent BROWSER_LIVE session is blocked (409 LIVE_SESSION_ALREADY_ACTIVE)
    await assert.rejects(
      browserVoice.startSession({
        sessionMode: 'BROWSER_LIVE',
        languageCode: 'en-IN',
        allowLiveCost: true,
        maxDurationSec: 60
      }),
      { code: 'LIVE_SESSION_ALREADY_ACTIVE', statusCode: 409 }
    );

    const mockClient = {
      stt: async () => ({ transcript: 'मुझे इन्वेस्टमेंट के लिए प्लॉट चाहिए।', detectedLanguage: 'hi-IN' }),
      llm: async () => 'बढ़िया! हमारे प्लॉट 50 से 60 लाख में उपलब्ध हैं। क्या आप रविवार को आ सकते हैं?',
      tts: async () => Buffer.from('FAKE_WAV_DATA').toString('base64')
    };

    const liveTurn = await browserVoice.processTurn(
      liveSess.sessionId,
      { audioBase64: Buffer.from('FAKE_MIC_PCM').toString('base64'), mimeType: 'audio/wav' },
      { sarvamClient: mockClient }
    );
    assert.equal(liveTurn.provider, 'BROWSER_LIVE');
    assert.equal(liveTurn.executionMode, 'LIVE');
    assert.ok(typeof liveTurn.latencies.sttLatencyMs === 'number');
    assert.ok(typeof liveTurn.latencies.llmLatencyMs === 'number');
    assert.ok(typeof liveTurn.latencies.ttsLatencyMs === 'number');
    assert.ok(typeof liveTurn.latencies.totalLatencyMs === 'number');

    // 5. Duration limit automatically stops session (409 MAX_DURATION_REACHED)
    const futureMs = Date.now() + 120 * 1000;
    await assert.rejects(
      browserVoice.processTurn(liveSess.sessionId, { textInput: 'late turn' }, { sarvamClient: mockClient, nowMs: futureMs }),
      { code: 'MAX_DURATION_REACHED', statusCode: 409 }
    );

    // Verify DB stores transcript turns cleanly
    const trRows = await getPool().query('SELECT COUNT(*)::int AS cnt FROM conversation_transcripts WHERE call_id = $1', [liveSess.sessionId]);
    assert.equal(trRows.rows[0].cnt, 2);
  } finally {
    const p = getPool();
    if (createdCallIds.length) {
      await p.query('DELETE FROM calls WHERE id = ANY($1::uuid[])', [createdCallIds]);
    }
    await p.query(`DELETE FROM leads WHERE external_lead_ref IN ('BROWSER-TEST-SIM-USER', 'BROWSER-TEST-LIVE-USER')`);
    await new Promise(r => server.close(r));
    await closePool();
  }
});

test('LIVE language resolution: auto-detect, explicit override, isolated word guard, low-confidence fallback & speaker mapping', () => {
  // Correct TTS speakers for all 3 languages
  assert.equal(browserVoice.getSpeakerForLanguage('en-IN'), 'simran_en_sales');
  assert.equal(browserVoice.getSpeakerForLanguage('hi-IN'), 'simran_hi_sales');
  assert.equal(browserVoice.getSpeakerForLanguage('kn-IN'), 'chaitra_kn_conversation');

  // English -> Hindi auto-switch
  const enToHi = browserVoice.resolveTurnLanguage({
    transcript: 'मुझे बेंगलुरु में प्लॉट चाहिए',
    previousLanguage: 'en-IN',
    detectedLanguage: 'hi-IN',
    languageProbability: 0.94,
    autoDetect: true
  });
  assert.equal(enToHi.languageCode, 'hi-IN');
  assert.equal(enToHi.switched, true);
  assert.equal(enToHi.switchReason, 'STT_AUTO_DETECTED');
  assert.equal(enToHi.speaker, 'simran_hi_sales');

  // Hindi -> Kannada auto-switch
  const hiToKn = browserVoice.resolveTurnLanguage({
    transcript: 'ನನಗೆ ಬಿಟಿಎಂ ಲೇಔಟ್‌ನಲ್ಲಿ ಅಪಾರ್ಟ್‌ಮೆಂಟ್ ಬೇಕು',
    previousLanguage: 'hi-IN',
    detectedLanguage: 'kn-IN',
    languageProbability: 0.91,
    autoDetect: true
  });
  assert.equal(hiToKn.languageCode, 'kn-IN');
  assert.equal(hiToKn.switched, true);
  assert.equal(hiToKn.speaker, 'chaitra_kn_conversation');

  // Single isolated word must NOT switch language
  const singleWord = browserVoice.resolveTurnLanguage({
    transcript: 'Okay',
    previousLanguage: 'hi-IN',
    detectedLanguage: 'en-IN',
    languageProbability: 0.95,
    autoDetect: true
  });
  assert.equal(singleWord.languageCode, 'hi-IN');
  assert.equal(singleWord.switched, false);
  assert.equal(singleWord.switchReason, 'ISOLATED_WORD_IGNORED');

  // Uncertain / low-confidence detection falls back to previous language
  const lowConf = browserVoice.resolveTurnLanguage({
    transcript: 'something unclear mixed words',
    previousLanguage: 'en-IN',
    detectedLanguage: 'kn-IN',
    languageProbability: 0.42,
    autoDetect: true
  });
  assert.equal(lowConf.languageCode, 'en-IN');
  assert.equal(lowConf.switched, false);
  assert.equal(lowConf.uncertain, true);
  assert.equal(lowConf.switchReason, 'LOW_CONFIDENCE_FALLBACK');

  // Missing detectedLanguage falls back to previous language
  const nullDetect = browserVoice.resolveTurnLanguage({
    transcript: 'some text here',
    previousLanguage: 'hi-IN',
    detectedLanguage: null,
    languageProbability: null,
    autoDetect: true
  });
  assert.equal(nullDetect.languageCode, 'hi-IN');
  assert.equal(nullDetect.uncertain, true);
  assert.equal(nullDetect.switchReason, 'DETECTION_UNAVAILABLE_FALLBACK');

  // Explicit customer request overrides auto-detection
  const explicitOverride = browserVoice.resolveTurnLanguage({
    transcript: 'Please speak in English from now on',
    previousLanguage: 'kn-IN',
    detectedLanguage: 'hi-IN',
    languageProbability: 0.99,
    autoDetect: true
  });
  assert.equal(explicitOverride.languageCode, 'en-IN');
  assert.equal(explicitOverride.switched, true);
  assert.equal(explicitOverride.switchReason, 'EXPLICIT_USER_REQUEST');
  assert.equal(explicitOverride.speaker, 'simran_en_sales');

  // Invalid non-JSON response throws typed 502 error
  assert.throws(
    () => browserVoice.safeParseJson('<html>502 Bad Gateway</html>', 'Sarvam STT'),
    { code: 'SARVAM_INVALID_RESPONSE', statusCode: 502 }
  );
});

test('LIVE reliability & credit guards: WAV check, duplicate lock, STOP skips LLM/TTS, maxTurns, context & latency persistence', async (t) => {
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  const createdIds = [];
  try {
    // Session 1: Language switching EN -> HI -> KN preserving history + latency event persistence
    const s1 = await browserVoice.startSession({
      sessionMode: 'BROWSER_LIVE',
      languageCode: 'en-IN',
      allowLiveCost: true,
      maxDurationSec: 120,
      maxTurns: 3,
      autoDetectLanguage: true
    });
    createdIds.push(s1.sessionId);

    let sttCalls = 0;
    let llmCalls = 0;
    let ttsCalls = 0;
    let lastLlmMessages = [];
    const seenTtsSpeakers = [];

    // Header-only 44-byte WAV must be rejected BEFORE calling STT
    const emptyWav = Buffer.alloc(44);
    emptyWav.write('RIFF', 0, 'ascii');
    emptyWav.write('WAVE', 8, 'ascii');
    await assert.rejects(
      browserVoice.processTurn(s1.sessionId, { audioBase64: emptyWav.toString('base64'), mimeType: 'audio/wav' }, {
        sarvamClient: {
          stt: async () => { sttCalls++; return { transcript: '', detectedLanguage: null }; },
          llm: async () => { llmCalls++; return ''; },
          tts: async () => { ttsCalls++; return ''; }
        }
      }),
      { code: 'AUDIO_TOO_SHORT', statusCode: 400 }
    );
    assert.equal(sttCalls, 0);

    // Turn 1 (English) with slight delay to verify duplicate concurrent turn lock (409 TURN_IN_PROGRESS)
    const slowMock = {
      stt: async () => {
        sttCalls++;
        await new Promise(r => setTimeout(r, 40));
        return { transcript: 'I want an apartment in BTM Layout for 60 lakhs', detectedLanguage: 'en-IN', languageProbability: 0.96 };
      },
      llm: async (_k, { messages }) => {
        llmCalls++;
        lastLlmMessages = messages;
        return 'Great! Is this for personal use or investment?';
      },
      tts: async (_k, { speaker }) => {
        ttsCalls++;
        seenTtsSpeakers.push(speaker);
        return Buffer.from('WAV_EN').toString('base64');
      }
    };
    const p1 = browserVoice.processTurn(s1.sessionId, { audioBase64: Buffer.from('VALID_AUDIO_BYTES').toString('base64') }, { sarvamClient: slowMock });
    await assert.rejects(
      browserVoice.processTurn(s1.sessionId, { textInput: 'duplicate concurrent click' }, { sarvamClient: slowMock }),
      { code: 'TURN_IN_PROGRESS', statusCode: 409 }
    );
    const t1 = await p1;
    assert.equal(t1.language.languageCode, 'en-IN');
    assert.equal(t1.turnProgress.completed, 1);

    // Turn 2: Switch EN -> HI (must preserve Turn 1 in LLM history!)
    const hiMock = {
      stt: async () => { sttCalls++; return { transcript: 'हिंदी में बताइए यह रहने के लिए है', detectedLanguage: 'hi-IN', languageProbability: 0.92 }; },
      llm: async (_k, { messages }) => { llmCalls++; lastLlmMessages = messages; return 'समझ गई, आप अपने रहने के लिए देख रहे हैं।'; },
      tts: async (_k, { speaker }) => { ttsCalls++; seenTtsSpeakers.push(speaker); return Buffer.from('WAV_HI').toString('base64'); }
    };
    const t2 = await browserVoice.processTurn(s1.sessionId, { audioBase64: Buffer.from('VALID_AUDIO_HI').toString('base64') }, { sarvamClient: hiMock });
    assert.equal(t2.language.languageCode, 'hi-IN');
    assert.equal(t2.language.switched, true);
    assert.ok(lastLlmMessages.some(m => m.content.includes('BTM Layout')), 'Turn 1 context must persist after language switch');

    // Turn 3: Switch HI -> KN and hit maxTurns=3 -> ends cleanly with MAX_TURNS_REACHED
    const knMock = {
      stt: async () => { sttCalls++; return { transcript: 'ಕನ್ನಡದಲ್ಲಿ ಮುಂದಿನ ತಿಂಗಳು ಖರೀದಿಸುತ್ತೇನೆ', detectedLanguage: 'kn-IN', languageProbability: 0.90 }; },
      llm: async (_k, { messages }) => { llmCalls++; lastLlmMessages = messages; return 'ಉತ್ತಮ! ಮುಂದಿನ ತಿಂಗಳು ಖರೀದಿಗೆ ಸರಿ.'; },
      tts: async (_k, { speaker }) => { ttsCalls++; seenTtsSpeakers.push(speaker); return Buffer.from('WAV_KN').toString('base64'); }
    };
    const t3 = await browserVoice.processTurn(s1.sessionId, { audioBase64: Buffer.from('VALID_AUDIO_KN').toString('base64') }, { sarvamClient: knMock });
    assert.equal(t3.language.languageCode, 'kn-IN');
    assert.equal(t3.ended, true);
    assert.equal(t3.endReason, 'MAX_TURNS_REACHED');
    assert.deepEqual(seenTtsSpeakers, ['simran_en_sales', 'simran_hi_sales', 'chaitra_kn_conversation']);
    assert.equal(sttCalls, 3);
    assert.equal(llmCalls, 3);
    assert.equal(ttsCalls, 3);

    // Verify per-stage latency breakdown persisted in call_completed (NOT follow_up_initiated!)
    const badEvRows = await getPool().query(
      `SELECT COUNT(*)::int AS cnt FROM call_events WHERE call_id = $1 AND event_type = 'follow_up_initiated'`,
      [s1.sessionId]
    );
    assert.equal(badEvRows.rows[0].cnt, 0, 'Must never misuse follow_up_initiated for turn latency');

    const details = await browserVoice.getSessionDetails(s1.sessionId);
    assert.equal(details.turnLatencies.length, 3);
    assert.equal(typeof details.turnLatencies[0].stt_latency_ms, 'number');
    assert.equal(typeof details.turnLatencies[0].llm_latency_ms, 'number');
    assert.equal(typeof details.turnLatencies[0].tts_latency_ms, 'number');
    assert.equal(typeof details.turnLatencies[0].total_latency_ms, 'number');
    assert.equal(details.collectedAttributes.propertyType, 'Apartment');
    assert.equal(details.collectedAttributes.location, 'BTM Layout');
    assert.equal(details.collectedAttributes.budget, '60 Lakhs');
    assert.equal(details.collectedAttributes.purpose, 'Personal Use');
    assert.equal(details.collectedAttributes.timeline, 'ಮುಂದಿನ ತಿಂಗಳು');

    // Session 2: STOP opt-out ends immediately WITHOUT calling paid LLM or TTS
    const s2 = await browserVoice.startSession({
      sessionMode: 'BROWSER_LIVE',
      languageCode: 'en-IN',
      allowLiveCost: true,
      maxDurationSec: 120,
      maxTurns: 6
    });
    createdIds.push(s2.sessionId);
    let stopLlmCalled = false;
    let stopTtsCalled = false;
    const stopRes = await browserVoice.processTurn(
      s2.sessionId,
      { textInput: 'Stop, not interested. Do not call me.' },
      {
        sarvamClient: {
          stt: async () => ({ transcript: '', detectedLanguage: null }),
          llm: async () => { stopLlmCalled = true; return ''; },
          tts: async () => { stopTtsCalled = true; return ''; }
        }
      }
    );
    assert.equal(stopRes.ended, true);
    assert.equal(stopRes.endReason, 'OPT_OUT');
    assert.equal(stopLlmCalled, false);
    assert.equal(stopTtsCalled, false);
    assert.equal(stopRes.latencies.llmLatencyMs, null);
    assert.equal(stopRes.latencies.ttsLatencyMs, null);
  } finally {
    const p = getPool();
    if (createdIds.length) {
      await p.query('DELETE FROM calls WHERE id = ANY($1::uuid[])', [createdIds]);
    }
    await p.query(`DELETE FROM leads WHERE external_lead_ref IN ('BROWSER-TEST-SIM-USER', 'BROWSER-TEST-LIVE-USER')`);
    await closePool();
  }
});

test('LIVE review fixes: explicit TTS speaker, textInput certainty, low-confidence prompt note, attributes & HTTP params', async (t) => {
  // 1. Explicit speaker override respected by buildTtsRequestPayload
  const overridePayload = browserVoice.buildTtsRequestPayload({
    text: 'Hello',
    languageCode: 'en-IN',
    speaker: 'deven_en_conversation'
  });
  assert.equal(overridePayload.speaker, 'deven_en_conversation');
  const defaultPayload = browserVoice.buildTtsRequestPayload({ text: 'नमस्ते', languageCode: 'hi-IN' });
  assert.equal(defaultPayload.speaker, 'simran_hi_sales');

  // 2. Typed text input is NOT marked uncertain just because STT was not involved
  const textLang = browserVoice.resolveTurnLanguage({
    transcript: 'I am looking for a plot in Devanahalli',
    previousLanguage: 'en-IN',
    detectedLanguage: null,
    languageProbability: null,
    autoDetect: true,
    inputSource: 'text'
  });
  assert.equal(textLang.languageCode, 'en-IN');
  assert.equal(textLang.uncertain, false);
  assert.equal(textLang.switchReason, 'TEXT_INPUT_CONFIRMED_LANGUAGE');

  // 3. Frontend playback error & no-redundant-end contract check
  const fs = require('node:fs');
  const path = require('node:path');
  const feJs = fs.readFileSync(path.join(__dirname, '..', 'frontend/public/js/browser-voice.js'), 'utf8');
  assert.ok(feJs.includes('TTS playback failed'));
  assert.ok(feJs.includes('Audio autoplay was blocked'));
  assert.ok(feJs.includes('endCurrentSession(json.endReason || \'CONVERSATION_COMPLETED\', false)'));

  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  const createdIds = [];
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    // 4. HTTP-level test for max_turns & auto_detect_language
    const httpSess = await reqJson(port, 'POST', '/api/browser-voice/sessions', {
      session_mode: 'BROWSER_LIVE',
      language_code: 'en-IN',
      allow_live_cost: true,
      max_duration_sec: 120,
      max_turns: 4,
      auto_detect_language: false
    });
    assert.equal(httpSess.statusCode, 201);
    assert.equal(httpSess.json.session.maxTurns, 4);
    assert.equal(httpSess.json.session.autoDetectLanguage, false);
    createdIds.push(httpSess.json.session.sessionId);

    const endHttp = await reqJson(port, 'POST', `/api/browser-voice/sessions/${httpSess.json.session.sessionId}/end`, { reason: 'TEST_DONE' });
    assert.equal(endHttp.statusCode, 200);

    // 5. Low-confidence STT detection injects uncertain note into LLM system prompt without switching
    //    AND typed textInput injects known attributes without uncertain note
    const liveSess = await browserVoice.startSession({
      sessionMode: 'BROWSER_LIVE',
      languageCode: 'en-IN',
      allowLiveCost: true,
      maxTurns: 4,
      autoDetectLanguage: true
    });
    createdIds.push(liveSess.sessionId);

    let capturedSystemPrompt = '';
    const lowConfClient = {
      stt: async () => ({ transcript: 'uh maybe some property near hebbal', detectedLanguage: 'kn-IN', languageProbability: 0.42 }),
      llm: async (_k, { messages }) => { capturedSystemPrompt = messages[0].content; return 'Would you prefer English, Hindi, or Kannada?'; },
      tts: async () => Buffer.from('WAV_OK').toString('base64')
    };
    const rLow = await browserVoice.processTurn(
      liveSess.sessionId,
      { audioBase64: Buffer.from('AUDIO_SAMPLE').toString('base64') },
      { sarvamClient: lowConfClient }
    );
    assert.equal(rLow.language.languageCode, 'en-IN');
    assert.equal(rLow.language.uncertain, true);
    assert.ok(capturedSystemPrompt.includes('language detection was uncertain'));
    assert.equal(rLow.attributes.location, 'Hebbal');

    const rText = await browserVoice.processTurn(
      liveSess.sessionId,
      { textInput: 'My budget is 65 lakhs for an apartment' },
      { sarvamClient: lowConfClient }
    );
    assert.equal(rText.language.uncertain, false);
    assert.ok(!capturedSystemPrompt.includes('language detection was uncertain'));
    assert.ok(capturedSystemPrompt.includes('Hebbal'));
    assert.equal(rText.attributes.location, 'Hebbal');
    assert.equal(rText.attributes.budget, '65 Lakhs');
    assert.equal(rText.attributes.propertyType, 'Apartment');

    await browserVoice.endSession(liveSess.sessionId, { reason: 'TEST_DONE' });

    // 6. Retrieve persisted session details + latency + attributes via HTTP GET
    const detailsRes = await reqJson(port, 'GET', `/api/browser-voice/sessions/${liveSess.sessionId}`);
    assert.equal(detailsRes.statusCode, 200);
    assert.equal(detailsRes.json.turnLatencies.length, 2);
    assert.equal(detailsRes.json.collectedAttributes.location, 'Hebbal');
    assert.equal(detailsRes.json.collectedAttributes.budget, '65 Lakhs');
    assert.equal(detailsRes.json.collectedAttributes.propertyType, 'Apartment');
  } finally {
    const p = getPool();
    if (createdIds.length) {
      await p.query('DELETE FROM calls WHERE id = ANY($1::uuid[])', [createdIds]);
    }
    await p.query(`DELETE FROM leads WHERE external_lead_ref IN ('BROWSER-TEST-SIM-USER', 'BROWSER-TEST-LIVE-USER')`);
    await new Promise(r => server.close(r));
    await closePool();
  }
});

test('STT saaras:v4 transcribe payload, sanitized HTTP error logging & audio metadata diagnostics', () => {
  const { sanitizeErrorBody } = require('../lib/http_retry');

  // 1. Auto-detect ON -> model=saaras:v4, mode=transcribe, language_code=unknown
  const autoP = browserVoice.buildSttMultipartPayload({
    audioBuffer: Buffer.from('FAKE_WAV'),
    languageCode: 'en-IN',
    autoDetect: true,
    mimeType: 'audio/wav',
    boundary: 'TESTBOUNDARY'
  });
  const autoStr = autoP.body.toString('utf8');
  assert.equal(autoP.model, 'saaras:v4');
  assert.equal(autoP.mode, 'transcribe');
  assert.equal(autoP.languageCode, 'unknown');
  assert.ok(autoStr.includes('name="model"\r\n\r\nsaaras:v4'));
  assert.ok(autoStr.includes('name="mode"\r\n\r\ntranscribe'));
  assert.ok(autoStr.includes('name="language_code"\r\n\r\nunknown'));

  // 2. Auto-detect OFF -> preserves explicit language selection
  const explicitP = browserVoice.buildSttMultipartPayload({
    audioBuffer: Buffer.from('FAKE_WAV'),
    languageCode: 'hi-IN',
    autoDetect: false,
    mimeType: 'audio/wav',
    boundary: 'TESTBOUNDARY'
  });
  assert.equal(explicitP.languageCode, 'hi-IN');
  assert.ok(explicitP.body.toString('utf8').includes('name="language_code"\r\n\r\nhi-IN'));

  // 3. Sanitized error body redacts secrets & truncates at 500 chars
  const leaked = '{"error":"bad key","api_key":"sk_super_secret_123456","detail":"' + 'x'.repeat(600) + '"}';
  const safe = sanitizeErrorBody(leaked, 500);
  assert.ok(!safe.includes('sk_super_secret_123456'));
  assert.ok(safe.includes('[REDACTED]'));
  assert.ok(safe.endsWith('...[truncated]'));
  assert.ok(safe.length <= 520);

  // 4. Audio metadata calculation on 1-second 16kHz mono 16-bit PCM WAV
  const wav = Buffer.alloc(44 + 32000);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + 32000, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(32000, 40);

  const meta = browserVoice.inspectAudioMetadata(wav, 'audio/wav');
  assert.equal(meta.isWav, true);
  assert.equal(meta.byteLength, 32044);
  assert.equal(meta.channels, 1);
  assert.equal(meta.sampleRate, 16000);
  assert.equal(meta.bitsPerSample, 16);
  assert.equal(meta.estimatedDurationSec, 1);
  assert.equal(meta.mimeType, 'audio/wav');

  const nonWav = browserVoice.inspectAudioMetadata(Buffer.from('NOT_WAV'), 'audio/webm');
  assert.equal(nonWav.isWav, false);
  assert.equal(nonWav.sampleRate, null);
  assert.equal(nonWav.estimatedDurationSec, null);
});

test('BUG 1 & BUG 2 regression: prompt v2 grounded (v1 preserved), no invented budget, 6 consecutive turns & mic lifecycle guards', async (t) => {
  const fs = require('node:fs');
  const path = require('node:path');
  const feJs = fs.readFileSync(path.join(__dirname, '..', 'frontend/public/js/browser-voice.js'), 'utf8');

  // Static contract checks for BUG 2 frontend mic lifecycle guards
  assert.ok(feJs.includes('if (isSending) {'), 'toggleSpeakTurn must guard against isSending');
  assert.ok(feJs.includes('el(\'bvPushToTalkBtn\').disabled = true;'), 'sendTurnPayload must disable speak button while processing');
  assert.ok(feJs.includes('stopMic();\n        resetSpeakButtonState();'), 'mic init catch must call stopMic() and resetSpeakButtonState()');
  assert.ok(feJs.includes('Session ended automatically: maximum duration limit reached.'), 'must explain MAX_DURATION_REACHED');
  assert.ok(feJs.includes('Session ended automatically: maximum turn limit reached'), 'must explain MAX_TURNS_REACHED');
  assert.ok(feJs.includes('Session ended: customer requested opt-out (STOP).'), 'must explain OPT_OUT');

  // Verify extractLiveAttributes does NOT invent budget on apartment/location inquiry
  const attrs = browserVoice.extractLiveAttributes('Hi, I am looking for an apartment in Devanahalli, Bangalore.');
  assert.equal(attrs.propertyType, 'Apartment');
  assert.equal(attrs.location, 'Devanahalli');
  assert.equal(attrs.budget, undefined);

  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  const p = getPool();
  const createdIds = [];
  try {
    // 1. Verify immutable prompt v1 is preserved AND current active version is grounded (v2 or newer v3)
    const pvRes = await p.query(
      `SELECT pv.id, pv.version_number, pv.system_prompt, a.active_prompt_version_id
       FROM prompt_versions pv
       JOIN agent_configurations a ON a.id = pv.agent_id
       WHERE pv.version_number >= 1
       ORDER BY pv.version_number ASC`
    );
    const v1 = pvRes.rows.find(r => r.version_number === 1);
    const active = pvRes.rows.find(r => r.id === r.active_prompt_version_id);
    assert.ok(v1, 'Prompt v1 must remain preserved');
    assert.ok(active && active.version_number >= 2, 'Active prompt must be v2 or newer grounded version');
    assert.ok(!active.system_prompt.includes('50-60L'), 'Active prompt must not hardcode 50-60L budget');
    assert.ok(active.system_prompt.toLowerCase().includes('no live inventory'), 'Active prompt must state no live inventory lookup is connected');

    // 2. Start LIVE session (mocked Sarvam client, 0 credits) and verify active prompt linkage
    const liveSess = await browserVoice.startSession({
      sessionMode: 'BROWSER_LIVE',
      languageCode: 'en-IN',
      allowLiveCost: true,
      maxDurationSec: 120,
      maxTurns: 6,
      autoDetectLanguage: true
    });
    createdIds.push(liveSess.sessionId);
    assert.equal(liveSess.promptVersionId, active.id, 'LIVE session must link active grounded prompt');

    // 3. Six consecutive recording cycles (mocked WAV + mocked Sarvam client)
    const wav = Buffer.alloc(44 + 16000);
    wav.write('RIFF', 0, 'ascii');
    wav.writeUInt32LE(36 + 16000, 4);
    wav.write('WAVE', 8, 'ascii');
    wav.write('fmt ', 12, 'ascii');
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(16000, 24);
    wav.writeUInt32LE(32000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36, 'ascii');
    wav.writeUInt32LE(16000, 40);

    const turnTexts = [
      'Hi, I am looking for an apartment in Devanahalli, Bangalore.',
      'It is for personal use.',
      'What options are available?',
      'Maybe next month.',
      'Can we schedule later?',
      'Thank you for the details.'
    ];
    let firstSystemPrompt = '';
    for (let i = 0; i < turnTexts.length; i++) {
      const mockClient = {
        stt: async () => ({ transcript: turnTexts[i], detectedLanguage: 'en-IN', languageProbability: 0.95 }),
        llm: async (_k, { messages }) => {
          if (i === 0) firstSystemPrompt = messages[0].content;
          return 'Could you share your approximate budget?';
        },
        tts: async () => Buffer.from('MOCK_WAV').toString('base64')
      };
      const out = await browserVoice.processTurn(
        liveSess.sessionId,
        { audioBase64: wav.toString('base64'), mimeType: 'audio/wav' },
        { sarvamClient: mockClient }
      );
      assert.equal(out.turnProgress.completed, i + 1);
      if (i === 0) {
        assert.equal(out.attributes.propertyType, 'Apartment');
        assert.equal(out.attributes.location, 'Devanahalli');
        assert.equal(out.attributes.budget, undefined, 'Budget must remain undefined when customer did not state one');
        assert.ok(!firstSystemPrompt.includes('50-60L'), 'LLM prompt must not contain hardcoded 50-60L budget');
        assert.ok(firstSystemPrompt.toLowerCase().includes('no live inventory lookup is connected'));
        assert.ok(firstSystemPrompt.toLowerCase().includes('never assume, state, or quote a customer budget'));
      }
      if (i < 5) assert.equal(out.ended, false);
      else {
        assert.equal(out.ended, true);
        assert.equal(out.endReason, 'MAX_TURNS_REACHED');
      }
    }

    const dbCall = await p.query('SELECT prompt_version_id, turn_count FROM calls WHERE id = $1', [liveSess.sessionId]);
    assert.equal(dbCall.rows[0].prompt_version_id, active.id);
    assert.equal(dbCall.rows[0].turn_count, 12);
  } finally {
    if (createdIds.length) {
      await p.query('DELETE FROM calls WHERE id = ANY($1::uuid[])', [createdIds]);
    }
    await p.query(`DELETE FROM leads WHERE external_lead_ref IN ('BROWSER-TEST-SIM-USER', 'BROWSER-TEST-LIVE-USER')`);
    await closePool();
  }
});

test('latency optimisations: keepAlive agent, TLS verification, socket reuse, chunked Base64 WAV integrity & honest labels', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { sharedHttpsAgent, destroySharedAgents, requestWithRetry } = require('../lib/http_retry');

  // 1. Shared HTTPS agent config & normal TLS verification
  assert.equal(sharedHttpsAgent.keepAlive, true);
  assert.equal(sharedHttpsAgent.maxSockets, 4);
  assert.equal(sharedHttpsAgent.options.rejectUnauthorized, true);
  assert.equal(typeof destroySharedAgents, 'function');

  // 2. Verify maxRetries: 0 preserved on all 3 Sarvam REST calls in services/browser_voice.js
  const bvSvc = fs.readFileSync(path.join(__dirname, '..', 'services/browser_voice.js'), 'utf8');
  const retryZeroMatches = bvSvc.match(/maxRetries:\s*0/g) || [];
  assert.equal(retryZeroMatches.length, 3, 'All 3 Sarvam REST calls must keep maxRetries: 0');

  // 3. Verify real TCP socket reuse across 2 sequential requests using keepAlive agent (local mock server, 0 Sarvam calls)
  const localAgent = new http.Agent({ keepAlive: true, maxSockets: 4 });
  const socketRefs = new Set();
  const mockServer = http.createServer((req, res) => {
    socketRefs.add(req.socket);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise(r => mockServer.listen(0, '127.0.0.1', r));
  const { port } = mockServer.address();
  try {
    const r1 = await requestWithRetry({ protocol: 'http:', hostname: '127.0.0.1', port, path: '/t1', method: 'GET', agent: localAgent }, { maxRetries: 0 });
    const r2 = await requestWithRetry({ protocol: 'http:', hostname: '127.0.0.1', port, path: '/t2', method: 'GET', agent: localAgent }, { maxRetries: 0 });
    assert.equal(r1.statusCode, 200);
    assert.equal(r2.statusCode, 200);
    assert.equal(socketRefs.size, 1, 'Expected keep-alive agent to reuse the exact same TCP socket');
  } finally {
    localAgent.destroy();
    await new Promise(r => mockServer.close(r));
  }

  // 4. Chunked Base64 encoding integrity on a >32 KB (100 KB) 16kHz mono 16-bit PCM WAV
  const pcmBytes = 96000; // 3 seconds @ 16kHz mono 16-bit PCM
  const wav = Buffer.alloc(44 + pcmBytes);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + pcmBytes, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(pcmBytes, 40);
  for (let i = 44; i < wav.length; i++) wav[i] = i % 251;

  // Execute the exact chunked encoder logic
  const bytes = new Uint8Array(wav.buffer, wav.byteOffset, wav.byteLength);
  const chunkSize = 0x8000;
  const chunks = [];
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
  }
  const encoded = Buffer.from(chunks.join(''), 'binary').toString('base64');
  const decoded = Buffer.from(encoded, 'base64');
  assert.equal(Buffer.compare(decoded, wav), 0, 'Decoded WAV must be byte-for-byte identical');

  const meta = browserVoice.inspectAudioMetadata(decoded, 'audio/wav');
  assert.equal(meta.isWav, true);
  assert.equal(meta.sampleRate, 16000);
  assert.equal(meta.channels, 1);
  assert.equal(meta.bitsPerSample, 16);
  assert.equal(meta.estimatedDurationSec, 3);

  // 5. Honest latency labels & client timing checks in frontend HTML/JS
  const html = fs.readFileSync(path.join(__dirname, '..', 'frontend/public/browser-voice.html'), 'utf8');
  const feJs = fs.readFileSync(path.join(__dirname, '..', 'frontend/public/js/browser-voice.js'), 'utf8');
  assert.ok(html.includes('Backend Total: —'));
  assert.ok(html.includes('Client RT: —'));
  assert.ok(html.includes('Playback Prep: —'));
  assert.ok(feJs.includes('chunkSize = 0x8000'));
  assert.ok(feJs.includes('Backend Total:'));
  assert.ok(feJs.includes('Client RT:'));
  assert.ok(feJs.includes('Playback Prep:'));
  assert.ok(feJs.includes('audio.oncanplay = recordPlayPrep'));
  assert.ok(feJs.includes('function stopActiveAudio()'));
  assert.ok(feJs.includes('if (activeAudio !== audio) return;'));
  assert.ok(feJs.includes('{ isReplay: true }'));
});

test('attribute correction regression: purpose negation/contrast, budget correction, ambiguity & PostgreSQL persistence', async (t) => {
  // 1. All required purpose correction/contrast cases
  assert.equal(browserVoice.extractLiveAttributes('Personal use rather than investment', { purpose: 'Investment' }).purpose, 'Personal Use');
  assert.equal(browserVoice.extractLiveAttributes('Not for investment, for personal use', { purpose: 'Investment' }).purpose, 'Personal Use');
  assert.equal(browserVoice.extractLiveAttributes('Investment instead of personal use', { purpose: 'Personal Use' }).purpose, 'Investment');
  assert.equal(browserVoice.extractLiveAttributes('I changed my mind. It is for my family, not investment', { purpose: 'Investment' }).purpose, 'Personal Use');
  assert.equal(browserVoice.extractLiveAttributes('Actually, investment is my purpose, not personal use', { purpose: 'Personal Use' }).purpose, 'Investment');

  // 2. Ambiguous statement mentioning both without clear negation preserves previous attribute
  const ambiguous = browserVoice.extractLiveAttributes('Maybe investment or personal use, I am open to both', { purpose: 'Investment' });
  assert.equal(ambiguous.purpose, 'Investment');
  const ambiguousEmpty = browserVoice.extractLiveAttributes('Maybe investment or personal use, I am open to both', {});
  assert.equal(ambiguousEmpty.purpose, undefined);

  // 3. Budget correction within a single message selects corrected non-negated value
  const correctedBudget = browserVoice.extractLiveAttributes('My budget is 60 lakhs. Actually, it is 45 lakhs, not 60 lakhs.', {});
  assert.equal(correctedBudget.budget, '45 Lakhs');

  // 4. Multi-turn PostgreSQL persistence & Session Detail API verification (mocked Sarvam client, 0 credits)
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  const p = getPool();
  const createdIds = [];
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    const sess = await browserVoice.startSession({
      sessionMode: 'BROWSER_LIVE',
      languageCode: 'en-IN',
      allowLiveCost: true,
      maxTurns: 4,
      autoDetectLanguage: true
    });
    createdIds.push(sess.sessionId);

    const mockClient = {
      stt: async () => ({ transcript: '', detectedLanguage: 'en-IN', languageProbability: 1 }),
      llm: async () => 'Noted, updated your details.',
      tts: async () => Buffer.from('MOCK_WAV').toString('base64')
    };

    const t1 = await browserVoice.processTurn(
      sess.sessionId,
      { textInput: 'Hi, I am looking for an apartment in Devanahalli. My budget is 60 lakhs. Actually, it is 45 lakhs, not 60 lakhs. For investment.' },
      { sarvamClient: mockClient }
    );
    assert.equal(t1.attributes.propertyType, 'Apartment');
    assert.equal(t1.attributes.location, 'Devanahalli');
    assert.equal(t1.attributes.budget, '45 Lakhs');
    assert.equal(t1.attributes.purpose, 'Investment');

    const t2 = await browserVoice.processTurn(
      sess.sessionId,
      { textInput: 'Actually I have changed my mind, my budget is 50 lakhs and I am looking for personal use rather than investment.' },
      { sarvamClient: mockClient }
    );
    assert.equal(t2.attributes.budget, '50 Lakhs');
    assert.equal(t2.attributes.purpose, 'Personal Use');
    assert.equal(t2.attributes.location, 'Devanahalli');
    assert.equal(t2.attributes.propertyType, 'Apartment');

    await browserVoice.endSession(sess.sessionId, { reason: 'TEST_DONE' });

    const detailsRes = await reqJson(port, 'GET', `/api/browser-voice/sessions/${sess.sessionId}`);
    assert.equal(detailsRes.statusCode, 200);
    assert.equal(detailsRes.json.collectedAttributes.budget, '50 Lakhs');
    assert.equal(detailsRes.json.collectedAttributes.purpose, 'Personal Use');
    assert.equal(detailsRes.json.collectedAttributes.location, 'Devanahalli');
    assert.equal(detailsRes.json.collectedAttributes.propertyType, 'Apartment');
  } finally {
    if (createdIds.length) {
      await p.query('DELETE FROM calls WHERE id = ANY($1::uuid[])', [createdIds]);
    }
    await p.query(`DELETE FROM leads WHERE external_lead_ref IN ('BROWSER-TEST-SIM-USER', 'BROWSER-TEST-LIVE-USER')`);
    await new Promise(r => server.close(r));
    await closePool();
  }
});

test('Hindi female-agent gender consistency: prompt v3 active (v1/v2 preserved), explicit customer gender & EN->HI->EN switch', async (t) => {
  // 1. Unit tests for explicit-only gender extraction (never infer from names!)
  assert.equal(browserVoice.extractExplicitCustomerGender('My name is Priya, I want a plot'), null);
  assert.equal(browserVoice.extractExplicitCustomerGender('My name is Rahul, looking in Devanahalli'), null);
  assert.equal(browserVoice.extractExplicitCustomerGender('I am a woman looking for an apartment'), 'female');
  assert.equal(browserVoice.extractExplicitCustomerGender('मैं एक महिला हूँ'), 'female');
  assert.equal(browserVoice.extractExplicitCustomerGender('I am a man looking for a villa'), 'male');
  assert.equal(browserVoice.extractExplicitCustomerGender('मैं एक पुरुष हूँ'), 'male');

  // 2. Hindi instruction enforces feminine first-person agent grammar & respects explicit/unknown customer gender
  const hiUnknown = browserVoice.buildLanguageInstruction('hi-IN', null);
  assert.ok(hiUnknown.includes('मैं समझ गई'));
  assert.ok(hiUnknown.includes('मैं आपकी मदद कर सकती हूँ'));
  assert.ok(hiUnknown.includes('gender-neutral'));
  assert.ok(hiUnknown.includes('do NOT assume gender'));

  const hiFemale = browserVoice.buildLanguageInstruction('hi-IN', 'female');
  assert.ok(hiFemale.includes('मैं समझ गई'));
  assert.ok(hiFemale.includes('explicitly identified as female'));
  assert.ok(hiFemale.includes('देख रही हैं'));

  const hiMale = browserVoice.buildLanguageInstruction('hi-IN', 'male');
  assert.ok(hiMale.includes('मैं समझ गई'));
  assert.ok(hiMale.includes('explicitly identified as male'));
  assert.ok(hiMale.includes('देख रहे हैं'));

  // 3. English and Kannada remain unchanged (no Hindi gender instructions leaked)
  assert.equal(browserVoice.buildLanguageInstruction('en-IN', 'female'), 'Respond exclusively in English.');
  assert.equal(browserVoice.buildLanguageInstruction('kn-IN', 'male'), 'Respond exclusively in Kannada (ಕನ್ನಡ).');

  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  const p = getPool();
  const createdIds = [];
  try {
    // 4. Verify v1 and v2 remain intact and v3 is active
    const pvRes = await p.query(
      `SELECT pv.id, pv.version_number, pv.system_prompt, a.active_prompt_version_id
       FROM prompt_versions pv
       JOIN agent_configurations a ON a.id = pv.agent_id
       WHERE pv.version_number IN (1, 2, 3)
       ORDER BY pv.version_number ASC`
    );
    const v1 = pvRes.rows.find(r => r.version_number === 1);
    const v2 = pvRes.rows.find(r => r.version_number === 2);
    const v3 = pvRes.rows.find(r => r.version_number === 3);
    assert.ok(v1 && v2 && v3, 'Prompts v1, v2, and v3 must all exist');
    assert.equal(v3.active_prompt_version_id, v3.id, 'Prompt v3 must be active');
    assert.ok(v1.system_prompt.includes('50-60L'), 'v1 must remain preserved untouched');
    assert.ok(v2.system_prompt.toLowerCase().includes('no live inventory') && !v2.system_prompt.includes('feminine first-person'), 'v2 must remain preserved untouched');
    assert.ok(v3.system_prompt.includes('feminine first-person'));

    // 5. Multi-turn EN -> HI (unknown, then explicitly female) -> EN preserving history & attributes
    const sess = await browserVoice.startSession({
      sessionMode: 'BROWSER_LIVE',
      languageCode: 'en-IN',
      allowLiveCost: true,
      maxTurns: 6,
      autoDetectLanguage: true
    });
    createdIds.push(sess.sessionId);
    assert.equal(sess.promptVersionId, v3.id);

    const capturedPrompts = [];
    const capturedHistoryLengths = [];
    const makeMock = (transcript, detectedLanguage, reply, speakerCheck) => ({
      stt: async () => ({ transcript, detectedLanguage, languageProbability: 0.96 }),
      llm: async (_k, { messages }) => {
        capturedPrompts.push(messages[0].content);
        capturedHistoryLengths.push(messages.length);
        return reply;
      },
      tts: async (_k, { speaker }) => {
        if (speakerCheck) assert.equal(speaker, speakerCheck);
        return Buffer.from('MOCK_WAV').toString('base64');
      }
    });

    const audio = Buffer.from('VALID_AUDIO_BYTES').toString('base64');

    // Turn 1: EN
    const t1 = await browserVoice.processTurn(sess.sessionId, { audioBase64: audio }, {
      sarvamClient: makeMock('Hi, my name is Priya, I want an apartment in Devanahalli for 50 lakhs', 'en-IN', 'Got it! Is this for investment or personal use?', 'simran_en_sales')
    });
    assert.equal(t1.language.languageCode, 'en-IN');
    assert.ok(!capturedPrompts[0].includes('Always use feminine first-person Hindi grammar'));

    // Turn 2: EN -> HI (unknown customer gender despite name "Priya" -> must stay gender-neutral)
    const t2 = await browserVoice.processTurn(sess.sessionId, { audioBase64: audio }, {
      sarvamClient: makeMock('हिंदी में बताइए यह रहने के लिए है', 'hi-IN', 'मैं समझ गई, मैंने नोट कर लिया है। आपका पसंदीदा समय क्या है?', 'simran_hi_sales')
    });
    assert.equal(t2.language.languageCode, 'hi-IN');
    assert.equal(t2.language.switched, true);
    assert.ok(capturedPrompts[1].includes('मैं समझ गई'));
    assert.ok(capturedPrompts[1].includes('gender-neutral'));
    assert.ok(capturedPrompts[1].includes('Devanahalli'));

    // Turn 3: HI (explicitly female customer -> feminine customer agreement)
    const t3 = await browserVoice.processTurn(sess.sessionId, { audioBase64: audio }, {
      sarvamClient: makeMock('मैं एक महिला हूँ और 3 महीने में खरीदना चाहती हूँ', 'hi-IN', 'मैं समझ गई। क्या आप इस सप्ताह साइट विजिट करना चाह रही हैं?', 'simran_hi_sales')
    });
    assert.equal(t3.language.languageCode, 'hi-IN');
    assert.ok(capturedPrompts[2].includes('explicitly identified as female'));
    assert.ok(capturedPrompts[2].includes('Devanahalli'));
    assert.ok(capturedPrompts[2].includes('50 Lakhs'));

    // Turn 4: HI -> EN (must preserve history & all collected attributes, no Hindi rules in EN prompt)
    const t4 = await browserVoice.processTurn(sess.sessionId, { audioBase64: audio }, {
      sarvamClient: makeMock('Please continue in English, summarize my details', 'en-IN', 'Apartment in Devanahalli, 50 Lakhs, Personal Use.', 'simran_en_sales')
    });
    assert.equal(t4.language.languageCode, 'en-IN');
    assert.equal(t4.language.switched, true);
    assert.ok(capturedPrompts[3].includes('Respond exclusively in English.'));
    assert.ok(capturedPrompts[3].includes('Devanahalli'));
    assert.ok(capturedPrompts[3].includes('50 Lakhs'));
    assert.ok(capturedPrompts[3].includes('Personal Use'));
    assert.ok(capturedHistoryLengths[3] >= 8, 'Full prior EN/HI history must remain intact');

    await browserVoice.endSession(sess.sessionId, { reason: 'TEST_DONE' });
  } finally {
    if (createdIds.length) {
      await p.query('DELETE FROM calls WHERE id = ANY($1::uuid[])', [createdIds]);
    }
    await p.query(`DELETE FROM leads WHERE external_lead_ref IN ('BROWSER-TEST-SIM-USER', 'BROWSER-TEST-LIVE-USER')`);
    await closePool();
  }
});
