// Tests for Web Speech API + Context-Aware Deterministic Simulation Agent (0 Sarvam API calls)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { evaluateContextualTurn, extractSlots } = require('../services/simulation_agent');
const browserVoice = require('../services/browser_voice');
const { checkDbHealth, closePool, getPool } = require('../lib/db');
const { ROOT_DIR } = require('../lib/config');

test('greeting and audio check respond naturally instead of jumping to budget pitch', () => {
  const r1 = evaluateContextualTurn('Hi, can you hear me?', {}, 'en-IN');
  assert.equal(r1.intent, 'AUDIO_CHECK');
  assert.equal(r1.botReply, 'Yes, I can hear you. How can I help you today?');
  assert.ok(!r1.botReply.includes('50 to 60 Lakhs'));
  assert.equal(r1.endCall, false);

  const r2 = evaluateContextualTurn('Hello', {}, 'en-IN');
  assert.equal(r2.intent, 'GREETING');
  assert.equal(r2.endCall, false);
});

test('handles empty input, general questions, and unrelated off-topic questions', () => {
  const empty = evaluateContextualTurn('   ', {}, 'en-IN');
  assert.equal(empty.intent, 'EMPTY');
  assert.equal(empty.endCall, false);

  const general = evaluateContextualTurn('Who are you?', {}, 'en-IN');
  assert.equal(general.intent, 'GENERAL_INFO');
  assert.ok(general.botReply.includes('Vayu Infra'));

  const ot1 = evaluateContextualTurn('What is the weather today?', {}, 'en-IN');
  assert.equal(ot1.intent, 'OFF_TOPIC');
  assert.equal(ot1.endCall, false);

  const ot2 = evaluateContextualTurn('Tell me a joke', ot1, 'en-IN');
  assert.equal(ot2.intent, 'OFF_TOPIC_HANDOFF');
  assert.equal(ot2.endCall, true);
});

test('extracts budget and property slots without inventing missing customer info', () => {
  const slots = extractSlots('My budget is around 50 lakhs for a residential plot.');
  assert.equal(slots.budget, '50 Lakhs');
  assert.equal(slots.propertyType, 'Residential Plot');
  assert.equal(slots.location, undefined);
  assert.equal(slots.purpose, undefined);
  assert.equal(slots.timeline, undefined);
});

test('maintains multi-turn context across slots without repeating questions and completes cleanly', () => {
  let state = {};

  const t1 = evaluateContextualTurn('I am looking for a residential plot.', state, 'en-IN');
  assert.equal(t1.slots.propertyType, 'Residential Plot');
  assert.ok(t1.botReply.toLowerCase().includes('location'));
  state = t1;

  const t2 = evaluateContextualTurn('Devanahalli', { ...state, slots: { ...state.slots, location: 'Devanahalli' } }, 'en-IN');
  assert.ok(t2.botReply.toLowerCase().includes('budget'));
  state = t2;

  const t3 = evaluateContextualTurn('My budget is around 50 lakhs.', state, 'en-IN');
  assert.equal(t3.slots.budget, '50 Lakhs');
  assert.ok(t3.botReply.toLowerCase().includes('investment'));
  state = t3;

  const t4 = evaluateContextualTurn('I want to invest.', state, 'en-IN');
  assert.equal(t4.slots.purpose, 'Investment');
  assert.ok(t4.botReply.toLowerCase().includes('timeline'));
  state = t4;

  const t5 = evaluateContextualTurn('Within 2 months', state, 'en-IN');
  assert.ok(t5.botReply.toLowerCase().includes('site visit'));
  assert.equal(t5.awaitingSiteVisit, true);
  state = t5;

  const t6 = evaluateContextualTurn('Yes, Sunday works', state, 'en-IN');
  assert.equal(t6.intent, 'SITE_VISIT_CONFIRMED');
  assert.equal(t6.endCall, true);
});

test('supports Hindi and Kannada greetings, opt-out, and slot extraction', () => {
  const hiAudio = evaluateContextualTurn('क्या आप मुझे सुन पा रहे हैं?', {}, 'hi-IN');
  assert.equal(hiAudio.intent, 'AUDIO_CHECK');
  assert.ok(/[\u0900-\u097F]/.test(hiAudio.botReply));

  const hiStop = evaluateContextualTurn('मुझे रुचि नहीं है, कॉल मत करो', {}, 'hi-IN');
  assert.equal(hiStop.intent, 'OPT_OUT');
  assert.equal(hiStop.endCall, true);

  const knAudio = evaluateContextualTurn('ನನ್ನ ಧ್ವನಿ ಕೇಳಿಸುತ್ತಿದೆಯಾ?', {}, 'kn-IN');
  assert.equal(knAudio.intent, 'AUDIO_CHECK');
  assert.ok(/[\u0C80-\u0CFF]/.test(knAudio.botReply));

  const knSlot = evaluateContextualTurn('ನಾನು ಹೂಡಿಕೆಗಾಗಿ ಪ್ಲಾಟ್ ನೋಡುತ್ತಿದ್ದೇನೆ', {}, 'kn-IN');
  assert.equal(knSlot.slots.purpose, 'Investment');
  assert.equal(knSlot.slots.propertyType, 'Residential Plot');
  assert.ok(/[\u0C80-\u0CFF]/.test(knSlot.botReply));
});

test('browser-voice.js integrates Web Speech API error handling and external service disclosure', () => {
  const js = fs.readFileSync(path.join(ROOT_DIR, 'frontend/public/js/browser-voice.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT_DIR, 'frontend/public/browser-voice.html'), 'utf8');
  assert.ok(js.includes('SpeechRecognition'));
  assert.ok(js.includes('webkitSpeechRecognition'));
  assert.ok(js.includes('not-allowed'));
  assert.ok(js.includes('no-speech'));
  assert.ok(js.includes('Listening...'));
  assert.ok(html.includes('browser vendor'));
  assert.ok(html.includes('0 Sarvam API credits'));
});

test('SIMULATION browser voice session makes ZERO Sarvam API calls and persists contextual reply', async (t) => {
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  let sarvamCalls = 0;
  const spySarvam = {
    stt: async () => { sarvamCalls++; throw new Error('Sarvam STT must NEVER be called in SIMULATION'); },
    llm: async () => { sarvamCalls++; throw new Error('Sarvam LLM must NEVER be called in SIMULATION'); },
    tts: async () => { sarvamCalls++; throw new Error('Sarvam TTS must NEVER be called in SIMULATION'); }
  };

  let sessionId = null;
  try {
    const sess = await browserVoice.startSession({
      sessionMode: 'SIMULATION',
      languageCode: 'en-IN'
    });
    sessionId = sess.sessionId;

    const emptyTurn = await browserVoice.processTurn(sessionId, { textInput: '' }, { sarvamClient: spySarvam });
    assert.equal(emptyTurn.emptySpeech, true);
    assert.equal(sarvamCalls, 0);

    const greet = await browserVoice.processTurn(sessionId, { textInput: 'Hi, can you hear me?' }, { sarvamClient: spySarvam });
    assert.equal(greet.agentReply, 'Yes, I can hear you. How can I help you today?');
    assert.equal(greet.latencies.totalLatencyMs, null);
    assert.equal(sarvamCalls, 0);

    await browserVoice.endSession(sessionId, { reason: 'TEST_DONE' });
    assert.equal(sarvamCalls, 0);
  } finally {
    const p = getPool();
    if (sessionId) {
      await p.query('DELETE FROM calls WHERE id = $1', [sessionId]);
    }
    await p.query(`DELETE FROM leads WHERE external_lead_ref = 'BROWSER-TEST-SIM-USER'`);
    await closePool();
  }
});

test('regression 1: greeting followed by property enquiry preserves flow without restarting', () => {
  const g = evaluateContextualTurn('Hello', {}, 'en-IN');
  assert.equal(g.intent, 'GREETING');
  assert.equal(g.lastAskedSlot, null);

  const p = evaluateContextualTurn('Hello, I am interested in apartments.', g, 'en-IN');
  assert.equal(p.slots.propertyType, 'Apartment');
  assert.equal(p.lastAskedSlot, 'location');
  assert.ok(p.botReply.toLowerCase().includes('location'));
});

test('regression 2: location answer "In BTM Layout." after location question continues without restarting', () => {
  const t1 = evaluateContextualTurn('Hello, I am interested in apartments.', {}, 'en-IN');
  assert.equal(t1.slots.propertyType, 'Apartment');
  assert.equal(t1.lastAskedSlot, 'location');

  const t2 = evaluateContextualTurn('In BTM Layout.', t1, 'en-IN');
  assert.equal(t2.intent, 'SLOT_CAPTURED');
  assert.equal(t2.slots.propertyType, 'Apartment');
  assert.equal(t2.slots.location, 'BTM Layout');
  assert.equal(t2.lastAskedSlot, 'budget');
  assert.ok(!t2.botReply.includes('I am the Vayu Infra assistant'));
  assert.ok(t2.botReply.includes('BTM Layout'));
  assert.ok(t2.botReply.toLowerCase().includes('budget'));
});

test('regression 3 & 4: budget answer after budget question and purpose extraction', () => {
  const t1 = evaluateContextualTurn('I am interested in apartments.', {}, 'en-IN');
  const t2 = evaluateContextualTurn('In BTM Layout.', t1, 'en-IN');
  const t3 = evaluateContextualTurn('60 lakhs.', t2, 'en-IN');
  assert.equal(t3.slots.budget, '60 Lakhs');
  assert.equal(t3.slots.propertyType, 'Apartment');
  assert.equal(t3.slots.location, 'BTM Layout');
  assert.equal(t3.lastAskedSlot, 'purpose');
  assert.ok(t3.botReply.toLowerCase().includes('personal use'));

  const t4 = evaluateContextualTurn('For personal use.', t3, 'en-IN');
  assert.equal(t4.slots.purpose, 'Personal Use');
  assert.equal(t4.lastAskedSlot, 'timeline');
  assert.ok(t4.botReply.toLowerCase().includes('timeline'));
});

test('regression 5: multi-slot extraction from a single customer message asks only next missing slot', () => {
  const r = evaluateContextualTurn(
    "I'm looking for an apartment in BTM Layout with a budget of 60 lakhs for personal use.",
    {},
    'en-IN'
  );
  assert.equal(r.slots.propertyType, 'Apartment');
  assert.equal(r.slots.location, 'BTM Layout');
  assert.equal(r.slots.budget, '60 Lakhs');
  assert.equal(r.slots.purpose, 'Personal Use');
  assert.equal(r.slots.timeline, undefined);
  assert.equal(r.lastAskedSlot, 'timeline');
  assert.ok(r.botReply.includes('Apartment'));
  assert.ok(r.botReply.includes('BTM Layout'));
  assert.ok(r.botReply.includes('60 Lakhs'));
  assert.ok(r.botReply.includes('Personal Use'));
  assert.ok(r.botReply.toLowerCase().includes('timeline'));
  assert.ok(!r.botReply.toLowerCase().includes('which location'));
  assert.ok(!r.botReply.toLowerCase().includes('approximate budget'));
});

test('regression 6: customer changing previously provided info updates only that slot and keeps all others', () => {
  const t1 = evaluateContextualTurn(
    "I'm looking for an apartment in BTM Layout with a budget of 60 lakhs for personal use.",
    {},
    'en-IN'
  );
  const t2 = evaluateContextualTurn('Actually change my budget to 75 lakhs.', t1, 'en-IN');
  assert.equal(t2.intent, 'SLOT_UPDATED');
  assert.equal(t2.slots.propertyType, 'Apartment');
  assert.equal(t2.slots.location, 'BTM Layout');
  assert.equal(t2.slots.budget, '75 Lakhs');
  assert.equal(t2.slots.purpose, 'Personal Use');
  assert.equal(t2.lastAskedSlot, 'timeline');
  assert.ok(t2.botReply.toLowerCase().includes('updated your budget to 75 lakhs'));

  const t3 = evaluateContextualTurn('Move it to Whitefield', t2, 'en-IN');
  assert.equal(t3.intent, 'SLOT_UPDATED');
  assert.equal(t3.slots.location, 'Whitefield');
  assert.equal(t3.slots.budget, '75 Lakhs');
  assert.equal(t3.slots.propertyType, 'Apartment');
  assert.equal(t3.slots.purpose, 'Personal Use');
});

test('regression 7: greeting and unclear input mid-conversation never restart the conversation', () => {
  const t1 = evaluateContextualTurn('I want an apartment.', {}, 'en-IN');
  assert.equal(t1.lastAskedSlot, 'location');

  const midGreet = evaluateContextualTurn('Hello!', t1, 'en-IN');
  assert.equal(midGreet.intent, 'GREETING_MID_CONVERSATION');
  assert.equal(midGreet.slots.propertyType, 'Apartment');
  assert.equal(midGreet.lastAskedSlot, 'location');
  assert.ok(!midGreet.botReply.includes('I am the Vayu Infra assistant'));
  assert.ok(midGreet.botReply.toLowerCase().includes('location'));

  const unclear = evaluateContextualTurn('hmm not sure', t1, 'en-IN');
  assert.equal(unclear.intent, 'CLARIFY');
  assert.equal(unclear.slots.propertyType, 'Apartment');
  assert.equal(unclear.lastAskedSlot, 'location');
  assert.ok(!unclear.botReply.includes('I am the Vayu Infra assistant'));
  assert.ok(unclear.botReply.toLowerCase().includes('location'));
});

test('regression 8: separate concurrent SIMULATION sessions do not share customer information', async (t) => {
  const health = await checkDbHealth();
  if (!health.connected) {
    t.skip(`PostgreSQL offline (${health.error})`);
    return;
  }

  let s1 = null;
  let s2 = null;
  try {
    const sess1 = await browserVoice.startSession({ sessionMode: 'SIMULATION', languageCode: 'en-IN' });
    const sess2 = await browserVoice.startSession({ sessionMode: 'SIMULATION', languageCode: 'en-IN' });
    s1 = sess1.sessionId;
    s2 = sess2.sessionId;

    await browserVoice.processTurn(s1, { textInput: 'I am looking for an apartment in BTM Layout.' });
    const r2 = await browserVoice.processTurn(s2, { textInput: 'I am looking for a villa in Devanahalli.' });

    assert.equal(r2.attributes.propertyType, 'Villa');
    assert.equal(r2.attributes.location, 'Devanahalli');
    assert.notEqual(r2.attributes.location, 'BTM Layout');

    const r1 = await browserVoice.processTurn(s1, { textInput: '60 lakhs.' });
    assert.equal(r1.attributes.propertyType, 'Apartment');
    assert.equal(r1.attributes.location, 'BTM Layout');
    assert.equal(r1.attributes.budget, '60 Lakhs');

    await browserVoice.endSession(s1, { reason: 'TEST_DONE' });
    await browserVoice.endSession(s2, { reason: 'TEST_DONE' });
  } finally {
    const p = getPool();
    for (const id of [s1, s2].filter(Boolean)) {
      await p.query('DELETE FROM calls WHERE id = $1', [id]);
    }
    await p.query(`DELETE FROM leads WHERE external_lead_ref = 'BROWSER-TEST-SIM-USER'`);
    await closePool();
  }
});

test('timeline extraction supports English, Hindi, Kannada relative expressions and undecided replies without inventing dates', () => {
  const enCases = [
    ['After 2 days.', 'after 2 days'],
    ['Tomorrow.', 'tomorrow'],
    ['Next week.', 'next week'],
    ['Within 15 days.', 'within 15 days'],
    ['Next month.', 'next month'],
    ['Immediately.', 'immediately'],
    ["I haven't decided yet.", 'Not decided']
  ];
  for (const [input, expected] of enCases) {
    const res = extractSlots(input, { lastAskedSlot: 'timeline' });
    assert.equal(res.timeline, expected, `EN timeline failed for "${input}"`);
    assert.equal(res.propertyType, undefined);
    assert.equal(res.location, undefined);
    assert.equal(res.budget, undefined);
    assert.equal(res.purpose, undefined);
  }

  const hiCases = [
    ['दो दिन बाद।', 'दो दिन बाद'],
    ['अगले हफ्ते।', 'अगले हफ्ते'],
    ['कल।', 'कल'],
    ['अगले महीने।', 'अगले महीने']
  ];
  for (const [input, expected] of hiCases) {
    const res = extractSlots(input, { lastAskedSlot: 'timeline' });
    assert.equal(res.timeline, expected, `HI timeline failed for "${input}"`);
  }

  const knCases = [
    ['ಎರಡು ದಿನಗಳ ನಂತರ.', 'ಎರಡು ದಿನಗಳ ನಂತರ'],
    ['ಮುಂದಿನ ವಾರ.', 'ಮುಂದಿನ ವಾರ'],
    ['ನಾಳೆ.', 'ನಾಳೆ'],
    ['ಮುಂದಿನ ತಿಂಗಳು.', 'ಮುಂದಿನ ತಿಂಗಳು']
  ];
  for (const [input, expected] of knCases) {
    const res = extractSlots(input, { lastAskedSlot: 'timeline' });
    assert.equal(res.timeline, expected, `KN timeline failed for "${input}"`);
  }
});

test('timeline answer "After 2 days." preserves prior slots, does not repeat question, and advances to siteVisit', () => {
  const t1 = evaluateContextualTurn(
    "I'm looking for an apartment in BTM Layout with a budget of 60 lakhs for personal use.",
    {},
    'en-IN'
  );
  assert.equal(t1.lastAskedSlot, 'timeline');

  const t2 = evaluateContextualTurn('After 2 days.', t1, 'en-IN');
  assert.equal(t2.intent, 'QUALIFICATION_FOLLOWUP');
  assert.equal(t2.slots.propertyType, 'Apartment');
  assert.equal(t2.slots.location, 'BTM Layout');
  assert.equal(t2.slots.budget, '60 Lakhs');
  assert.equal(t2.slots.purpose, 'Personal Use');
  assert.equal(t2.slots.timeline, 'after 2 days');
  assert.equal(t2.lastAskedSlot, 'siteVisit');
  assert.equal(t2.awaitingSiteVisit, true);
  assert.ok(!t2.botReply.toLowerCase().includes("didn't quite catch that"));
  assert.ok(t2.botReply.toLowerCase().includes('site visit'));

  const undecided = evaluateContextualTurn("I haven't decided yet.", t1, 'en-IN');
  assert.equal(undecided.slots.timeline, 'Not decided');
  assert.equal(undecided.slots.location, 'BTM Layout');
  assert.equal(undecided.lastAskedSlot, 'siteVisit');
  assert.ok(undecided.botReply.toLowerCase().includes('site visit'));
});
