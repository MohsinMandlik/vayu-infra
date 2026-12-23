// Option A: Backend-Proxied Live Browser Voice Testing Service
// - Architecture: Turn-based STT (saaras:v4, mode=transcribe) -> LLM (sarvam-105b-conversations) -> TTS (bulbul:v4-flash)
// - Keeps SARVAM_API_KEY strictly server-side (NEVER returned or logged)
// - Zero audio written to disk (in-memory turn buffer only)
// - Clearly distinguishes BROWSER_LIVE (provider='BROWSER_LIVE', execution_mode='LIVE')
//   from SIMULATION (provider='BROWSER_SIMULATION', execution_mode='SIMULATION') and TELEPHONY
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getPool } = require('../lib/db');
const { ROOT_DIR } = require('../lib/config');
const { logger } = require('../lib/logger');
const { requestWithRetry } = require('../lib/http_retry');
const { recordEvent, isUuid } = require('./events');
const dialogManager = require('../voice_studio/dialog_manager');
const simulationAgent = require('./simulation_agent');

const SUPPORTED_LANGUAGES = ['en-IN', 'hi-IN', 'kn-IN'];
const LANG_NAMES = {
  'en-IN': 'English',
  'hi-IN': 'Hindi (हिंदी)',
  'kn-IN': 'Kannada (ಕನ್ನಡ)'
};
const DEFAULT_SPEAKERS = {
  'en-IN': 'simran_en_sales',
  'hi-IN': 'simran_hi_sales',
  'kn-IN': 'chaitra_kn_conversation'
};

const CAPABILITIES = {
  turnBasedAudio: true,
  realTimeStreaming: false,
  voiceInterruptionBargeIn: false,
  partialTranscripts: false
};

// Active in-memory session state (history, timers, latency accumulator)
const activeSessions = new Map();

function getSarvamKeyServerSide() {
  if (process.env.SARVAM_API_KEY && process.env.SARVAM_API_KEY.trim() && !process.env.SARVAM_API_KEY.includes('your_')) {
    return process.env.SARVAM_API_KEY.trim();
  }
  const files = [
    path.join(ROOT_DIR, '.env'),
    path.join(ROOT_DIR, '.env.sarvam api')
  ];
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    const raw = fs.readFileSync(f, 'utf8');
    const match = raw.match(/SARVAM_API_KEY\s*=\s*(["']?)(.*?)\1(\r?\n|$)/);
    if (match && match[2] && match[2].trim() && !match[2].includes('your_')) {
      return match[2].trim();
    }
  }
  return '';
}

const DEFAULT_LIVE_MAX_DURATION_SEC = 120; // 2 minutes default to conserve remaining free credits
const DEFAULT_LIVE_MAX_TURNS = 6; // 6 turns default (max 18 Sarvam REST calls per session)
const MIN_LANG_CONFIDENCE = 0.65;

const LIVE_OPT_OUT_RE = /\b(stop|not interested|don'?t call|do not call|remove my number|unsubscribe)\b/i;
const LIVE_OPT_OUT_NATIVE_RE = /(ಬೇಡ|ಆಸಕ್ತಿ ಇಲ್ಲ|ಕಾಲ್ ಮಾಡಬೇಡಿ|रुचि नहीं|नहीं चाहिए|कॉल मत)/;

function safeParseJson(raw, serviceName) {
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error(`${serviceName} returned non-JSON response.`);
    err.code = 'SARVAM_INVALID_RESPONSE';
    err.statusCode = 502;
    throw err;
  }
}

function extractExplicitCustomerGender(rawText, existing = null) {
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();
  if (!text) return existing;

  // Strictly explicit self-identification only — never infer from name, voice, or accent
  const explicitFemale =
    /\b(?:i am|i'm|im)\s+(?:a\s+)?(?:woman|female|lady|girl)\b/i.test(lower) ||
    /(?:मैं\s+(?:एक\s+)?(?:महिला|औरत|लड़की)\s+हूँ|main\s+(?:ek\s+)?(?:mahila|aurat|ladki)\s+(?:hoon|hun))/i.test(text);
  const explicitMale =
    /\b(?:i am|i'm|im)\s+(?:a\s+)?(?:man|male|gentleman|boy)\b/i.test(lower) ||
    /(?:मैं\s+(?:एक\s+)?(?:पुरुष|आदमी|लड़का)\s+हूँ|main\s+(?:ek\s+)?(?:purush|aadmi|ladka)\s+(?:hoon|hun))/i.test(text);

  if (explicitFemale && !explicitMale) return 'female';
  if (explicitMale && !explicitFemale) return 'male';
  return existing;
}

function buildLanguageInstruction(lang, customerGender = null) {
  const base = `Respond exclusively in ${LANG_NAMES[lang] || 'English'}.`;
  if (lang !== 'hi-IN') {
    return base;
  }
  const agentRule =
    " Always use feminine first-person Hindi grammar for yourself in every acknowledgement, question, explanation, and follow-up (e.g., 'मैं समझ गई', 'मैं आपकी मदद कर सकती हूँ', 'मैंने नोट कर लिया है'; never use 'मैं समझ गया' or 'कर सकता हूँ').";
  if (customerGender === 'female') {
    return `${base}${agentRule} The customer explicitly identified as female; use polite feminine Hindi agreement when addressing her (e.g., 'क्या आप देख रही हैं?').`;
  }
  if (customerGender === 'male') {
    return `${base}${agentRule} The customer explicitly identified as male; use polite masculine Hindi agreement when addressing him (e.g., 'क्या आप देख रहे हैं?').`;
  }
  return `${base}${agentRule} Customer gender is unknown — do NOT assume gender from name, voice, or accent. Use polite, gender-neutral Hindi constructions (e.g., 'आपकी क्या आवश्यकता है?', 'आप किस लोकेशन में देखना चाहेंगे/चाहेंगी?' -> prefer neutral 'आपका बजट कितना है?', 'कृपया बताएं').`;
}

function getSpeakerForLanguage(languageCode) {
  return DEFAULT_SPEAKERS[languageCode] || DEFAULT_SPEAKERS['en-IN'];
}

function detectExplicitLanguageRequest(transcript) {
  const text = String(transcript || '').trim();
  const lower = text.toLowerCase();
  if (/\b(speak|talk|respond|reply|continue|switch)\s+(?:to|in)\s+english\b|\bin\s+english\b|\benglish\s+please\b/i.test(lower)) {
    return 'en-IN';
  }
  if (/\b(speak|talk|respond|reply|continue|switch)\s+(?:to|in)\s+hindi\b|\bin\s+hindi\b|\bhindi\s+please\b/i.test(lower) ||
      /(हिंदी\s*में|हिन्दी\s*में|हिंदी\s*बोल)/.test(text)) {
    return 'hi-IN';
  }
  if (/\b(speak|talk|respond|reply|continue|switch)\s+(?:to|in)\s+kannada\b|\bin\s+kannada\b|\bkannada\s+please\b/i.test(lower) ||
      /(ಕನ್ನಡದಲ್ಲಿ|ಕನ್ನಡ\s*ಮಾತನಾಡಿ|ಕನ್ನಡ\s*ಬಳಸಿ)/.test(text)) {
    return 'kn-IN';
  }
  return null;
}

function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

function resolveTurnLanguage({
  transcript,
  previousLanguage,
  detectedLanguage = null,
  languageProbability = null,
  autoDetect = true,
  inputSource = 'audio'
}) {
  const prev = SUPPORTED_LANGUAGES.includes(previousLanguage) ? previousLanguage : 'en-IN';
  const explicit = detectExplicitLanguageRequest(transcript);
  if (explicit) {
    return {
      languageCode: explicit,
      previousLanguage: prev,
      detectedLanguage,
      languageProbability,
      switched: explicit !== prev,
      switchReason: 'EXPLICIT_USER_REQUEST',
      uncertain: false,
      speaker: getSpeakerForLanguage(explicit)
    };
  }

  // Typed text input does not pass through STT, so missing detectedLanguage is NOT uncertain
  if (inputSource === 'text') {
    return {
      languageCode: prev,
      previousLanguage: prev,
      detectedLanguage: null,
      languageProbability: null,
      switched: false,
      switchReason: 'TEXT_INPUT_CONFIRMED_LANGUAGE',
      uncertain: false,
      speaker: getSpeakerForLanguage(prev)
    };
  }

  if (!autoDetect) {
    return {
      languageCode: prev,
      previousLanguage: prev,
      detectedLanguage,
      languageProbability,
      switched: false,
      switchReason: 'AUTO_DETECT_DISABLED',
      uncertain: false,
      speaker: getSpeakerForLanguage(prev)
    };
  }

  // No/unsupported detection -> keep previous language, mark uncertain
  if (!detectedLanguage || !SUPPORTED_LANGUAGES.includes(detectedLanguage)) {
    return {
      languageCode: prev,
      previousLanguage: prev,
      detectedLanguage,
      languageProbability,
      switched: false,
      switchReason: 'DETECTION_UNAVAILABLE_FALLBACK',
      uncertain: true,
      speaker: getSpeakerForLanguage(prev)
    };
  }

  // Low confidence detection -> keep previous language, mark uncertain
  if (typeof languageProbability === 'number' && languageProbability < MIN_LANG_CONFIDENCE) {
    return {
      languageCode: prev,
      previousLanguage: prev,
      detectedLanguage,
      languageProbability,
      switched: false,
      switchReason: 'LOW_CONFIDENCE_FALLBACK',
      uncertain: true,
      speaker: getSpeakerForLanguage(prev)
    };
  }

  // Do not switch language on a single isolated word (e.g. "okay", "yes", "hello")
  if (detectedLanguage !== prev && countWords(transcript) <= 1) {
    return {
      languageCode: prev,
      previousLanguage: prev,
      detectedLanguage,
      languageProbability,
      switched: false,
      switchReason: 'ISOLATED_WORD_IGNORED',
      uncertain: false,
      speaker: getSpeakerForLanguage(prev)
    };
  }

  return {
    languageCode: detectedLanguage,
    previousLanguage: prev,
    detectedLanguage,
    languageProbability,
    switched: detectedLanguage !== prev,
    switchReason: detectedLanguage !== prev ? 'STT_AUTO_DETECTED' : 'CONFIRMED_SAME_LANGUAGE',
    uncertain: false,
    speaker: getSpeakerForLanguage(detectedLanguage)
  };
}

function getBrowserVoiceStatus() {
  const key = getSarvamKeyServerSide();
  return {
    configured: Boolean(key && key.length >= 10),
    keyPresent: Boolean(key && key.length >= 10),
    supportedLanguages: SUPPORTED_LANGUAGES,
    speakers: DEFAULT_SPEAKERS,
    defaultMaxDurationSec: DEFAULT_LIVE_MAX_DURATION_SEC,
    maxAllowedDurationSec: 600,
    defaultMaxTurns: DEFAULT_LIVE_MAX_TURNS,
    maxAllowedTurns: 20,
    maxConcurrentLiveSessions: 1,
    automaticRetries: 0,
    autoLanguageDetectionSupported: true,
    capabilities: CAPABILITIES,
    audioSavedToDisk: false,
    remainingBalanceVerified: false,
    estimatedCostNote: 'Credit consumption depends on your active Sarvam billing model (REST STT/LLM/TTS vs. Voice Agent minutes). Remaining credit balance is NOT verified via API here; do not assume 1 credit = ₹1. Check your Sarvam dashboard before starting a LIVE session. SIMULATION mode uses 0 credits.'
  };
}

// --- Real Sarvam REST calls (only invoked in BROWSER_LIVE when user explicitly starts session) ---
function inspectAudioMetadata(audioBuffer, mimeType = 'audio/wav') {
  const bytes = audioBuffer ? audioBuffer.length : 0;
  const isWav = bytes >= 44 && audioBuffer.toString('ascii', 0, 4) === 'RIFF' && audioBuffer.toString('ascii', 8, 12) === 'WAVE';
  if (!isWav) {
    return { byteLength: bytes, mimeType, isWav: false, channels: null, sampleRate: null, bitsPerSample: null, estimatedDurationSec: null };
  }
  const channels = audioBuffer.readUInt16LE(22) || null;
  const sampleRate = audioBuffer.readUInt32LE(24) || null;
  const byteRate = audioBuffer.readUInt32LE(28) || 0;
  const bitsPerSample = audioBuffer.readUInt16LE(34) || null;
  const dataBytes = Math.max(0, bytes - 44);
  const estimatedDurationSec = byteRate > 0 ? Math.round((dataBytes / byteRate) * 100) / 100 : null;
  return { byteLength: bytes, mimeType, isWav: true, channels, sampleRate, bitsPerSample, estimatedDurationSec };
}

function buildSttMultipartPayload({ audioBuffer, languageCode = 'unknown', autoDetect = true, mimeType = 'audio/wav', boundary = null }) {
  const b = boundary || ('----VayuSttBoundary' + crypto.randomBytes(6).toString('hex'));
  const crlf = '\r\n';
  const ext = mimeType.includes('webm') ? 'webm' : 'wav';
  const sttLang = autoDetect ? 'unknown' : (languageCode || 'unknown');

  let header = `--${b}${crlf}Content-Disposition: form-data; name="model"${crlf}${crlf}saaras:v4${crlf}`;
  header += `--${b}${crlf}Content-Disposition: form-data; name="mode"${crlf}${crlf}transcribe${crlf}`;
  header += `--${b}${crlf}Content-Disposition: form-data; name="language_code"${crlf}${crlf}${sttLang}${crlf}`;
  header += `--${b}${crlf}Content-Disposition: form-data; name="file"; filename="turn.${ext}"${crlf}Content-Type: ${mimeType}${crlf}${crlf}`;
  const footer = `${crlf}--${b}--${crlf}`;
  const body = Buffer.concat([Buffer.from(header, 'utf8'), audioBuffer, Buffer.from(footer, 'utf8')]);
  return { boundary: b, model: 'saaras:v4', mode: 'transcribe', languageCode: sttLang, body };
}

async function sarvamSttCall(apiKey, { audioBuffer, languageCode = 'unknown', autoDetect = true, mimeType = 'audio/wav' }) {
  const payload = buildSttMultipartPayload({ audioBuffer, languageCode, autoDetect, mimeType });

  const res = await requestWithRetry({
    protocol: 'https:',
    hostname: 'api.sarvam.ai',
    port: 443,
    path: '/speech-to-text',
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
      'Content-Type': `multipart/form-data; boundary=${payload.boundary}`,
      'Content-Length': payload.body.length
    },
    body: payload.body
  }, { maxRetries: 0, baseDelayMs: 0, timeoutMs: 15000, serviceName: 'browser_voice_stt' });

  const parsed = safeParseJson(res.body, 'Sarvam STT');
  return {
    transcript: String(parsed.transcript || '').trim(),
    detectedLanguage: parsed.language_code || null,
    languageProbability: typeof parsed.language_probability === 'number' ? parsed.language_probability : null
  };
}

async function sarvamLlmCall(apiKey, { messages }) {
  const postData = JSON.stringify({
    model: 'sarvam-105b-conversations',
    messages,
    temperature: 0.6,
    max_tokens: 140
  });
  const res = await requestWithRetry({
    protocol: 'https:',
    hostname: 'api.sarvam.ai',
    port: 443,
    path: '/v1/chat/completions',
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(postData)
    },
    body: postData
  }, { maxRetries: 0, baseDelayMs: 0, timeoutMs: 12000, serviceName: 'browser_voice_llm' });

  const parsed = safeParseJson(res.body, 'Sarvam LLM');
  if (parsed.choices && parsed.choices[0] && parsed.choices[0].message) {
    return String(parsed.choices[0].message.content || '').trim();
  }
  const err = new Error('Sarvam LLM returned empty choices');
  err.code = 'SARVAM_EMPTY_LLM_RESPONSE';
  err.statusCode = 502;
  throw err;
}

function extractLiveAttributes(rawText, existing = {}) {
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();
  const updated = { ...(existing || {}) };
  if (!text) return updated;

  // Property type (explicit mentions only)
  if (/\b(villa\s*plot|residential\s*plot|plot|plots)\b/i.test(lower) || /(ಪ್ಲಾಟ್|प्लॉट)/.test(text)) {
    updated.propertyType = /villa\s*plot/i.test(lower) ? 'Villa Plot' : 'Residential Plot';
  } else if (/\b(villa|villas)\b/i.test(lower) || /(ವಿಲ್ಲಾ|विला)/.test(text)) {
    updated.propertyType = 'Villa';
  } else if (/\b(apartment|apartments|flat|flats|2\s*bhk|3\s*bhk)\b/i.test(lower) || /(ಅಪಾರ್ಟ್‌ಮೆಂಟ್|अपार्टमेंट|फ्लैट)/.test(text)) {
    updated.propertyType = 'Apartment';
  }

  // Location (explicit Bengaluru areas or preposition phrase; never invent)
  const locMatch = lower.match(/\b(btm\s*layout|koramangala|indiranagar|indira\s*nagar|jayanagar|jp\s*nagar|hsr\s*layout|marathahalli|bellandur|devanahalli|airport|whitefield|sarjapur|hebbal|electronic\s*city|yelahanka|north\s*bangalore|north\s*bengaluru|east\s*bangalore|south\s*bangalore|bengaluru|bangalore)\b/i);
  if (locMatch) {
    updated.location = locMatch[1].replace(/\s+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).replace(/\bBtm\b/, 'BTM').replace(/\bHsr\b/, 'HSR').replace(/\bJp\b/, 'JP');
  } else if (/(ಬಿಟಿಎಂ\s*ಲೇಔಟ್|ದೇವನಹಳ್ಳಿ|ವೈಟ್‌ಫೀಲ್ಡ್|ಬೆಂಗಳೂರು)/.test(text)) {
    updated.location = text.match(/(ಬಿಟಿಎಂ\s*ಲೇಔಟ್|ದೇವನಹಳ್ಳಿ|ವೈಟ್‌ಫೀಲ್ಡ್|ಬೆಂಗಳೂರು)/)[1];
  } else if (/(देवनहल्ली|व्हाइटफील्ड|बेंगलुरु|बीटीएम\s*लेआउट)/.test(text)) {
    updated.location = text.match(/(देवनहल्ली|व्हाइटफील्ड|बेंगलुरु|बीटीएम\s*लेआउट)/)[1];
  }

  // Budget (only explicit number + currency unit; handle corrections & negated values without guessing)
  const rangeMatch = lower.match(/(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?)\s*(?:to|-|ರಿಂದ|से)\s*(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?)\s*(lakh|lakhs|lac|lacs|crore|crores|cr|ಲಕ್ಷ|लाख)\b/i);
  if (rangeMatch) {
    updated.budget = `${rangeMatch[1]}-${rangeMatch[2]} ${/cr|crore/i.test(rangeMatch[3]) ? 'Cr' : 'Lakhs'}`;
  } else {
    const budgetRe = /(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?)\s*(lakh|lakhs|lac|lacs|crore|crores|cr|ಲಕ್ಷ|लाख)\b/gi;
    const allMatches = [...lower.matchAll(budgetRe)];
    const nonNegated = allMatches.filter(m => {
      const before = lower.slice(Math.max(0, (m.index || 0) - 24), m.index || 0);
      return !/\b(?:not|rather\s+than|instead\s+of|no)\s+(?:for\s+|around\s+|about\s+|approx\s+|₹|rs\.?\s*)?$/i.test(before);
    });
    if (nonNegated.length > 0) {
      const chosen = nonNegated[nonNegated.length - 1];
      updated.budget = `${chosen[1]} ${/cr|crore/i.test(chosen[2]) ? 'Cr' : 'Lakhs'}`;
    }
  }

  // Purpose (explicit contrast & negation take priority; never guess when genuinely ambiguous)
  const INVEST_RE = /\b(?:invest|investing|investment|resale|appreciation)\b/i;
  const PERSONAL_RE = /\b(?:personal\s*use|self[\s-]*use|own\s*use|living|stay|family|end[\s-]*use)\b/i;
  const hasInvest = INVEST_RE.test(lower) || /(ಹೂಡಿಕೆ|इन्वेस्ट|निवेश)/.test(text);
  const hasPersonal = PERSONAL_RE.test(lower) || /(ಸ್ವಂತ|ಮನೆ|रहने|खुद)/.test(text);

  const investNegatedForPersonal =
    /(?:personal\s*use|self[\s-]*use|own\s*use|living|stay|family|end[\s-]*use)[^.!?]{0,48}\b(?:rather\s+than|instead\s+of|not)\s+(?:for\s+)?(?:invest|investing|investment|resale|appreciation)\b/i.test(lower) ||
    /\b(?:not|instead\s+of|rather\s+than)\s+(?:for\s+)?(?:invest|investing|investment|resale|appreciation)\b[^.!?]{0,48}\b(?:personal\s*use|self[\s-]*use|own\s*use|living|stay|family|end[\s-]*use)\b/i.test(lower);
  const personalNegatedForInvest =
    /(?:invest|investing|investment|resale|appreciation)[^.!?]{0,48}\b(?:rather\s+than|instead\s+of|not)\s+(?:for\s+)?(?:personal\s*use|self[\s-]*use|own\s*use|living|stay|family|end[\s-]*use)\b/i.test(lower) ||
    /\b(?:not|instead\s+of|rather\s+than)\s+(?:for\s+)?(?:personal\s*use|self[\s-]*use|own\s*use|living|stay|family|end[\s-]*use)\b[^.!?]{0,48}\b(?:invest|investing|investment|resale|appreciation)\b/i.test(lower);

  if (investNegatedForPersonal && !personalNegatedForInvest) {
    updated.purpose = 'Personal Use';
  } else if (personalNegatedForInvest && !investNegatedForPersonal) {
    updated.purpose = 'Investment';
  } else if (hasInvest && !hasPersonal) {
    updated.purpose = 'Investment';
  } else if (hasPersonal && !hasInvest) {
    updated.purpose = 'Personal Use';
  }
  // If both match without explicit contrast/negation (genuinely ambiguous), preserve existing updated.purpose.

  // Timeline (explicit relative phrases only; never invent a calendar date)
  const tlEn = lower.match(/\b((?:after|in|within)\s+\d+\s*(?:day|days|week|weeks|month|months|year|years)|\d+\s*(?:day|days|week|weeks|month|months|year|years)|immediately|immediate|asap|next\s*week|next\s*month|this\s*month|next\s*year|this\s*year)\b/i);
  const tlHi = text.match(/((?:अगले|इस|एक|दो|तीन|चार|पाँच|\d+)\s+(?:दिनों|दिन|हफ्ते|हफ्ता|सप्ताह|महीनों|महीने|साल)(?:\s+(?:बाद|में))?|तुरंत|तत्काल)/);
  const tlKn = text.match(/((?:ಮುಂದಿನ|ಈ|ಒಂದು|ಎರಡು|ಮೂರು|ನಾಲ್ಕು|ಐದು|\d+)\s+(?:ದಿನಗಳಲ್ಲಿ|ದಿನಗಳ|ದಿನ|ವಾರದಲ್ಲಿ|ವಾರ|ತಿಂಗಳಲ್ಲಿ|ತಿಂಗಳು|ವರ್ಷ)(?:\s+(?:ನಂತರ|ಒಳಗೆ))?|ನಾಳೆ|ತಕ್ಷಣ)/);
  if (tlEn) updated.timeline = tlEn[1].replace(/\s+/g, ' ').trim();
  else if (tlHi) updated.timeline = tlHi[1].trim();
  else if (tlKn) updated.timeline = tlKn[1].trim();

  return updated;
}

function buildTtsRequestPayload({ text, languageCode, speaker = null }) {
  return {
    inputs: [text],
    target_language_code: languageCode,
    speaker: speaker || getSpeakerForLanguage(languageCode),
    pitch: 0,
    pace: 1.0,
    loudness: 1.5,
    speech_sample_rate: 24000,
    enable_preprocessing: true,
    model: 'bulbul:v4-flash'
  };
}

async function sarvamTtsCall(apiKey, { text, languageCode, speaker = null }) {
  const postData = JSON.stringify(buildTtsRequestPayload({ text, languageCode, speaker }));
  const res = await requestWithRetry({
    protocol: 'https:',
    hostname: 'api.sarvam.ai',
    port: 443,
    path: '/text-to-speech',
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(postData)
    },
    body: postData
  }, { maxRetries: 0, baseDelayMs: 0, timeoutMs: 12000, serviceName: 'browser_voice_tts' });

  const parsed = safeParseJson(res.body, 'Sarvam TTS');
  const audio = parsed.audios && parsed.audios[0] ? parsed.audios[0] : null;
  if (!audio) {
    const err = new Error('Sarvam TTS returned no audio data.');
    err.code = 'SARVAM_EMPTY_TTS_AUDIO';
    err.statusCode = 502;
    throw err;
  }
  return audio;
}

const defaultSarvamClient = {
  stt: sarvamSttCall,
  llm: sarvamLlmCall,
  tts: sarvamTtsCall
};

async function ensureBrowserTestLead(pool, executionMode) {
  const ref = executionMode === 'LIVE' ? 'BROWSER-TEST-LIVE-USER' : 'BROWSER-TEST-SIM-USER';
  const existing = await pool.query('SELECT id FROM leads WHERE external_lead_ref = $1 LIMIT 1', [ref]);
  if (existing.rows.length) return existing.rows[0].id;
  const ins = await pool.query(
    `INSERT INTO leads (external_lead_ref, name, phone, phone_normalized, source, stage, preferred_language, execution_mode)
     VALUES ($1, $2, '+910000009999', '+910000009999', 'Browser Voice Test', 'New Lead', 'English', $3)
     RETURNING id`,
    [ref, executionMode === 'LIVE' ? 'Browser Live Tester' : 'Browser Simulation Tester', executionMode]
  );
  return ins.rows[0].id;
}

async function startSession({
  agentId = null,
  languageCode = 'en-IN',
  sessionMode = 'SIMULATION',
  allowLiveCost = false,
  maxDurationSec = DEFAULT_LIVE_MAX_DURATION_SEC,
  maxTurns = DEFAULT_LIVE_MAX_TURNS,
  autoDetectLanguage = true
} = {}) {
  const normalizedMode = String(sessionMode || 'SIMULATION').trim().toUpperCase();
  const isLiveBrowser = normalizedMode === 'BROWSER_LIVE' || normalizedMode === 'LIVE';
  const executionMode = isLiveBrowser ? 'LIVE' : 'SIMULATION';
  const provider = isLiveBrowser ? 'BROWSER_LIVE' : 'BROWSER_SIMULATION';

  if (!SUPPORTED_LANGUAGES.includes(languageCode)) {
    const err = new Error(`Unsupported language "${languageCode}". Allowed: ${SUPPORTED_LANGUAGES.join(', ')}`);
    err.statusCode = 400;
    throw err;
  }

  const maxSec = Math.min(Math.max(Number(maxDurationSec) || DEFAULT_LIVE_MAX_DURATION_SEC, 30), 600);
  const safeMaxTurns = Math.min(Math.max(Math.floor(Number(maxTurns) || DEFAULT_LIVE_MAX_TURNS), 1), 20);
  const autoDetect = Boolean(autoDetectLanguage);

  if (isLiveBrowser) {
    // Only ONE active BROWSER_LIVE session allowed at a time to protect credits
    for (const s of activeSessions.values()) {
      if (!s.ended && s.provider === 'BROWSER_LIVE') {
        const err = new Error('Another BROWSER_LIVE session is already active. End it before starting a new one.');
        err.code = 'LIVE_SESSION_ALREADY_ACTIVE';
        err.statusCode = 409;
        throw err;
      }
    }
    if (allowLiveCost !== true) {
      const err = new Error('Explicit user confirmation (allow_live_cost: true) is required before starting a LIVE Sarvam session.');
      err.code = 'LIVE_COST_CONFIRMATION_REQUIRED';
      err.statusCode = 400;
      throw err;
    }
    if (!getSarvamKeyServerSide()) {
      const err = new Error('SARVAM_API_KEY is not configured on the backend.');
      err.statusCode = 400;
      throw err;
    }
  }

  const pool = getPool();
  const leadId = await ensureBrowserTestLead(pool, executionMode);

  // Resolve agent & active prompt version
  let agent = null;
  if (agentId && isUuid(agentId)) {
    const ar = await pool.query('SELECT * FROM agent_configurations WHERE id = $1', [agentId]);
    agent = ar.rows[0] || null;
  } else {
    const ar = await pool.query('SELECT * FROM agent_configurations ORDER BY created_at ASC LIMIT 1');
    agent = ar.rows[0] || null;
  }

  let systemPrompt = 'You are a warm real estate sales consultant for Vayu Infra Aerotropolis plots near Bangalore Airport. Keep replies concise (under 2 short sentences). Honor STOP opt-outs immediately.';
  let promptVersionId = null;
  if (agent && agent.active_prompt_version_id) {
    promptVersionId = agent.active_prompt_version_id;
    const pr = await pool.query('SELECT system_prompt FROM prompt_versions WHERE id = $1', [promptVersionId]);
    if (pr.rows.length) systemPrompt = pr.rows[0].system_prompt;
  }

  const callRef = `${isLiveBrowser ? 'BVLIVE' : 'BVSIM'}-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const now = new Date();
  const ins = await pool.query(
    `INSERT INTO calls (
       call_ref, lead_id, agent_id, prompt_version_id, channel, language_code,
       provider, execution_mode, status, turn_count, started_at, connected_at
     ) VALUES ($1,$2,$3,$4,'voice',$5,$6,$7,'connected',0,$8,$8)
     RETURNING *`,
    [callRef, leadId, agent ? agent.id : null, promptVersionId, languageCode, provider, executionMode, now.toISOString()]
  );

  const callRow = ins.rows[0];
  await recordEvent({
    lead_id: leadId,
    call_id: callRow.id,
    event_type: 'call_initiated',
    event_source: provider.toLowerCase(),
    execution_mode: executionMode,
    payload: { provider, language_code: languageCode, max_duration_sec: maxSec, turn_based: true }
  }, { dbAvailable: true });

  activeSessions.set(callRow.id, {
    id: callRow.id,
    callRef,
    leadId,
    provider,
    executionMode,
    languageCode,
    autoDetectLanguage: autoDetect,
    systemPrompt,
    promptVersionId,
    startedAtMs: now.getTime(),
    maxDurationSec: maxSec,
    maxTurns: safeMaxTurns,
    liveTurnsCompleted: 0,
    inFlight: false,
    ended: false,
    nextTurnIndex: 0,
    history: [],
    stage: 'GREETING',
    dialogState: { attributes: {}, clarifyAttempts: 0, slots: {}, offTopicCount: 0, awaitingSiteVisit: false, lastAskedSlot: null },
    latencySamplesMs: [],
    turnTelemetry: []
  });

  logger.info('browser_voice_session_started', { sessionId: callRow.id, provider, executionMode, languageCode, maxDurationSec: maxSec, maxTurns: safeMaxTurns, autoDetectLanguage: autoDetect });

  return {
    sessionId: callRow.id,
    callRef,
    provider,
    executionMode,
    agentId: agent ? agent.id : null,
    promptVersionId,
    languageCode,
    speaker: getSpeakerForLanguage(languageCode),
    autoDetectLanguage: autoDetect,
    maxDurationSec: maxSec,
    maxTurns: safeMaxTurns,
    startedAt: now.toISOString(),
    capabilities: CAPABILITIES
  };
}

async function processTurn(sessionId, { audioBase64 = null, textInput = null, mimeType = 'audio/wav', languageCode = null } = {}, { sarvamClient = defaultSarvamClient, nowMs = Date.now() } = {}) {
  const session = activeSessions.get(sessionId);
  if (!session || session.ended) {
    const err = new Error('Voice session is not active or has already ended.');
    err.code = 'SESSION_ENDED';
    err.statusCode = 409;
    throw err;
  }

  // Prevent duplicate concurrent paid API calls for the same session
  if (session.inFlight) {
    const err = new Error('A turn is already being processed for this session. Please wait before sending another turn.');
    err.code = 'TURN_IN_PROGRESS';
    err.statusCode = 409;
    throw err;
  }

  const elapsedSec = (nowMs - session.startedAtMs) / 1000;
  if (elapsedSec >= session.maxDurationSec) {
    await endSession(sessionId, { reason: 'MAX_DURATION_REACHED' });
    const err = new Error(`Session reached max duration limit (${session.maxDurationSec}s) and was stopped automatically.`);
    err.code = 'MAX_DURATION_REACHED';
    err.statusCode = 409;
    throw err;
  }

  const isLive = session.provider === 'BROWSER_LIVE';
  if (isLive && session.liveTurnsCompleted >= session.maxTurns) {
    await endSession(sessionId, { reason: 'MAX_TURNS_REACHED' });
    const err = new Error(`Session reached max turn limit (${session.maxTurns} turns) to protect remaining credits.`);
    err.code = 'MAX_TURNS_REACHED';
    err.statusCode = 409;
    throw err;
  }

  let lang = languageCode && SUPPORTED_LANGUAGES.includes(languageCode) ? languageCode : session.languageCode;
  const pool = getPool();

  let userTranscript = textInput ? String(textInput).trim() : '';
  let agentReply = '';
  let audioOutBase64 = null;
  let sttLatencyMs = null;
  let llmLatencyMs = null;
  let ttsLatencyMs = null;
  let totalLatencyMs = null;
  let shouldEnd = false;
  let endReason = 'CONVERSATION_COMPLETED';
  let languageInfo = null;

  session.inFlight = true;
  try {
    if (!isLive) {
      // SIMULATION mode: FROZEN — 0 Sarvam API credits, NULL external latencies (never fabricated)
      const simResult = simulationAgent.evaluateContextualTurn(userTranscript, session.dialogState, lang);
      agentReply = simResult.botReply;
      session.dialogState = {
        ...session.dialogState,
        slots: simResult.slots,
        offTopicCount: simResult.offTopicCount,
        awaitingSiteVisit: simResult.awaitingSiteVisit,
        lastAskedSlot: simResult.lastAskedSlot || null,
        attributes: simResult.slots
      };
      shouldEnd = Boolean(simResult.endCall);
      if (!userTranscript) {
        return {
          sessionId,
          emptySpeech: true,
          provider: session.provider,
          executionMode: session.executionMode,
          userTranscript: '',
          agentReply: simResult.botReply,
          audioBase64: null,
          ended: false,
          latencies: { sttLatencyMs: null, llmLatencyMs: null, ttsLatencyMs: null, totalLatencyMs: null },
          attributes: simResult.slots
        };
      }
    } else {
      const apiKey = getSarvamKeyServerSide();
      if (!apiKey) {
        const err = new Error('SARVAM_API_KEY missing on backend.');
        err.statusCode = 500;
        throw err;
      }
      const totalStart = Date.now();
      let sttDetectedLang = null;
      let sttLangProb = null;
      let usedSttAudio = false;

      if (!userTranscript) {
        if (!audioBase64) {
          const err = new Error('Either audio_base64 or text_input is required.');
          err.code = 'AUDIO_EMPTY';
          err.statusCode = 400;
          throw err;
        }
        const audioBuffer = Buffer.from(audioBase64, 'base64');
        if (audioBuffer.length === 0) {
          const err = new Error('Audio payload is empty.');
          err.code = 'AUDIO_EMPTY';
          err.statusCode = 400;
          throw err;
        }
        const isWavHeader = audioBuffer.length >= 12 && audioBuffer.toString('ascii', 0, 4) === 'RIFF';
        if (isWavHeader && audioBuffer.length <= 44) {
          const err = new Error('WAV audio contains header only (no recorded speech).');
          err.code = 'AUDIO_TOO_SHORT';
          err.statusCode = 400;
          throw err;
        }

        const audioMeta = inspectAudioMetadata(audioBuffer, mimeType);
        logger.info('browser_voice_stt_audio_meta', { sessionId, ...audioMeta, autoDetectLanguage: session.autoDetectLanguage });

        // Send 'unknown' when auto-detect is enabled so Sarvam STT returns language_code + language_probability
        const sttLangParam = session.autoDetectLanguage ? 'unknown' : lang;
        const tStt = Date.now();
        const sttRes = await sarvamClient.stt(apiKey, { audioBuffer, languageCode: sttLangParam, autoDetect: session.autoDetectLanguage, mimeType });
        sttLatencyMs = Date.now() - tStt;
        usedSttAudio = true;
        userTranscript = String(sttRes.transcript || '').trim();
        sttDetectedLang = sttRes.detectedLanguage || null;
        sttLangProb = typeof sttRes.languageProbability === 'number' ? sttRes.languageProbability : null;

        if (!userTranscript) {
          return {
            sessionId,
            emptySpeech: true,
            provider: session.provider,
            executionMode: session.executionMode,
            userTranscript: '',
            agentReply: '',
            audioBase64: null,
            ended: false,
            latencies: { sttLatencyMs, llmLatencyMs: null, ttsLatencyMs: null, totalLatencyMs: Date.now() - totalStart }
          };
        }
      }

      // Automatic + explicit language resolution (zero extra API calls)
      languageInfo = resolveTurnLanguage({
        transcript: userTranscript,
        previousLanguage: session.languageCode,
        detectedLanguage: sttDetectedLang,
        languageProbability: sttLangProb,
        autoDetect: session.autoDetectLanguage,
        inputSource: usedSttAudio ? 'audio' : 'text'
      });
      lang = languageInfo.languageCode;
      session.languageCode = lang;

      // Passive structured attribute extraction (never invents data, never calls legacy dialogManager)
      session.dialogState.attributes = extractLiveAttributes(userTranscript, session.dialogState.attributes);
      session.dialogState.explicitCustomerGender = extractExplicitCustomerGender(
        userTranscript,
        session.dialogState.explicitCustomerGender || null
      );
      const knownAttrs = session.dialogState.attributes;

      // Deterministic STOP / opt-out guard BEFORE calling paid LLM or TTS
      if (LIVE_OPT_OUT_RE.test(userTranscript) || LIVE_OPT_OUT_NATIVE_RE.test(userTranscript)) {
        const optOutReplies = {
          'en-IN': 'Understood. I have noted your request and will not disturb you further. Have a good day.',
          'hi-IN': 'समझ गई। हमने आपका अनुरोध नोट कर लिया है और आगे आपको परेशान नहीं करेंगे। धन्यवाद।',
          'kn-IN': 'ಖಂಡಿತ, ನಿಮ್ಮ ವಿನಂತಿಯನ್ನು ನೋಟ್ ಮಾಡಿದ್ದೇನೆ. ಇನ್ನು ಮುಂದೆ ತೊಂದರೆ ಕೊಡುವುದಿಲ್ಲ. ಧನ್ಯವಾದಗಳು.'
        };
        agentReply = optOutReplies[lang] || optOutReplies['en-IN'];
        totalLatencyMs = Date.now() - totalStart;
        shouldEnd = true;
        endReason = 'OPT_OUT';
      } else {
        // Build grounded LIVE LLM prompt preserving full context (up to 16 messages) + known attributes
        const langInstruction = buildLanguageInstruction(lang, session.dialogState.explicitCustomerGender || null);
        const uncertainNote = languageInfo.uncertain && countWords(userTranscript) > 2
          ? ' Note: language detection was uncertain; if unclear, politely ask whether the customer prefers English, Hindi, or Kannada.'
          : '';
        const knownKeys = Object.keys(knownAttrs);
        const contextBlock = knownKeys.length > 0
          ? `\nKnown customer details (already collected — do NOT ask for these again unless confirming a correction): ${JSON.stringify(knownAttrs)}`
          : '';
        const rulesBlock = [
          'Rules:',
          '- Remember all previously stated customer details (property type, location, budget, purpose, timeline, site visit preference).',
          '- Acknowledge any corrections without discarding unrelated details.',
          '- Do not repeat questions already answered.',
          '- Never assume, state, or quote a customer budget unless the customer explicitly provided one. Ask for their budget if it is missing.',
          '- Never claim property availability, pricing, or inventory unless explicitly provided in verified context. No live inventory lookup is connected.',
          '- Never invent customer information or prices.',
          '- Never confirm a site visit unless the customer explicitly agrees.',
          '- Keep your spoken response concise (under 2 short sentences).'
        ].join('\n');

        const messages = [
          { role: 'system', content: `${session.systemPrompt}\n\n${langInstruction}${uncertainNote}${contextBlock}\n\n${rulesBlock}` },
          ...session.history.slice(-16),
          { role: 'user', content: userTranscript }
        ];

        const tLlm = Date.now();
        agentReply = await sarvamClient.llm(apiKey, { messages });
        llmLatencyMs = Date.now() - tLlm;

        const tTts = Date.now();
        audioOutBase64 = await sarvamClient.tts(apiKey, { text: agentReply, languageCode: lang, speaker: languageInfo.speaker });
        ttsLatencyMs = Date.now() - tTts;
        totalLatencyMs = Date.now() - totalStart;
        session.latencySamplesMs.push(totalLatencyMs);
      }

      session.liveTurnsCompleted += 1;
      session.turnTelemetry.push({
        turn_number: session.liveTurnsCompleted,
        stt_latency_ms: sttLatencyMs,
        llm_latency_ms: llmLatencyMs,
        tts_latency_ms: ttsLatencyMs,
        total_latency_ms: totalLatencyMs,
        active_language: lang,
        detected_language: languageInfo ? languageInfo.detectedLanguage : null,
        language_probability: languageInfo ? languageInfo.languageProbability : null,
        language_switched: languageInfo ? languageInfo.switched : false,
        language_reason: languageInfo ? languageInfo.switchReason : null,
        speaker: languageInfo ? languageInfo.speaker : getSpeakerForLanguage(lang)
      });

      if (!shouldEnd && session.liveTurnsCompleted >= session.maxTurns) {
        shouldEnd = true;
        endReason = 'MAX_TURNS_REACHED';
      }
    }

    // Persist customer + agent transcript turns to PostgreSQL
    const userTurnIdx = session.nextTurnIndex++;
    const agentTurnIdx = session.nextTurnIndex++;
    session.history.push({ role: 'user', content: userTranscript });
    session.history.push({ role: 'assistant', content: agentReply });

    await pool.query(
      `INSERT INTO conversation_transcripts (call_id, turn_index, speaker, text, detected_language, latency_ms, interrupted)
       VALUES ($1,$2,'customer',$3,$4,$5,FALSE), ($1,$6,'agent',$7,$4,$8,FALSE)`,
      [sessionId, userTurnIdx, userTranscript, lang, sttLatencyMs, agentTurnIdx, agentReply, totalLatencyMs]
    );

    const avgLat = session.latencySamplesMs.length
      ? Math.round((session.latencySamplesMs.reduce((a, b) => a + b, 0) / session.latencySamplesMs.length) * 100) / 100
      : null;
    await pool.query(
      `UPDATE calls SET turn_count = $2, avg_response_latency_ms = $3, language_code = $4 WHERE id = $1`,
      [sessionId, session.nextTurnIndex, avgLat, lang]
    );

    // Emit opt_out_stop ONLY when customer actually opted out (never misuse follow_up_initiated for latency)
    if (isLive && shouldEnd && endReason === 'OPT_OUT') {
      await recordEvent({
        lead_id: session.leadId,
        call_id: sessionId,
        event_type: 'opt_out_stop',
        event_source: 'browser_live',
        execution_mode: 'LIVE',
        payload: { turn_number: session.liveTurnsCompleted, active_language: lang }
      }, { dbAvailable: true });
    }

    if (shouldEnd) {
      await endSession(sessionId, { reason: endReason });
    }

    return {
      sessionId,
      provider: session.provider,
      executionMode: session.executionMode,
      userTranscript,
      agentReply,
      audioBase64: audioOutBase64,
      ended: shouldEnd,
      endReason: shouldEnd ? endReason : null,
      language: languageInfo,
      turnProgress: isLive ? { completed: session.liveTurnsCompleted, maxTurns: session.maxTurns } : null,
      latencies: {
        sttLatencyMs,
        llmLatencyMs,
        ttsLatencyMs,
        totalLatencyMs
      },
      attributes: session.dialogState.attributes
    };
  } finally {
    session.inFlight = false;
  }
}

async function endSession(sessionId, { reason = 'USER_ENDED' } = {}) {
  const session = activeSessions.get(sessionId);
  const pool = getPool();
  const endedAt = new Date();

  if (session && session.ended) {
    return { sessionId, alreadyEnded: true };
  }
  let durationSec = null;
  let turnLatencies = [];
  let collectedAttributes = {};
  if (session) {
    session.ended = true;
    durationSec = Math.round(((endedAt.getTime() - session.startedAtMs) / 1000) * 100) / 100;
    turnLatencies = session.turnTelemetry || [];
    collectedAttributes = session.dialogState ? (session.dialogState.attributes || {}) : {};
    activeSessions.delete(sessionId);
  }

  const { rows } = await pool.query(
    `UPDATE calls
     SET status = 'completed',
         ended_at = $2,
         duration_seconds = COALESCE($3, EXTRACT(EPOCH FROM ($2::timestamptz - started_at)))
     WHERE id = $1
     RETURNING *`,
    [sessionId, endedAt.toISOString(), durationSec]
  );
  if (!rows.length) {
    const err = new Error('Voice session not found');
    err.statusCode = 404;
    throw err;
  }
  const c = rows[0];
  await recordEvent({
    lead_id: c.lead_id,
    call_id: c.id,
    event_type: 'call_completed',
    event_source: String(c.provider || 'browser_voice').toLowerCase(),
    execution_mode: c.execution_mode,
    payload: {
      provider: c.provider,
      reason,
      duration_seconds: Number(c.duration_seconds),
      turn_latencies: turnLatencies,
      collected_attributes: collectedAttributes
    }
  }, { dbAvailable: true });

  logger.info('browser_voice_session_ended', { sessionId, provider: c.provider, reason, durationSec: Number(c.duration_seconds) });
  return { sessionId, provider: c.provider, status: 'completed', durationSeconds: Number(c.duration_seconds), reason };
}

async function listSessions({ mode = 'ALL', limit = 30 } = {}) {
  const params = [];
  let modeClause = '';
  const safeMode = String(mode || 'ALL').toUpperCase();
  if (safeMode !== 'ALL') {
    params.push(safeMode === 'BROWSER_LIVE' ? 'LIVE' : safeMode);
    modeClause = `AND c.execution_mode = $${params.length}`;
  }
  params.push(Math.min(Math.max(Number(limit) || 30, 1), 100));
  const { rows } = await getPool().query(
    `SELECT c.id, c.call_ref, c.provider, c.execution_mode, c.language_code, c.status,
            c.duration_seconds, c.avg_response_latency_ms, c.turn_count, c.started_at, c.ended_at,
            pv.version_number AS prompt_version_number, a.name AS agent_name
     FROM calls c
     LEFT JOIN prompt_versions pv ON pv.id = c.prompt_version_id
     LEFT JOIN agent_configurations a ON a.id = c.agent_id
     WHERE c.provider IN ('BROWSER_LIVE', 'BROWSER_SIMULATION') ${modeClause}
     ORDER BY c.started_at DESC
     LIMIT $${params.length}`,
    params
  );
  return rows;
}

async function getSessionDetails(sessionId) {
  if (!isUuid(sessionId)) {
    const err = new Error('Invalid session ID.');
    err.statusCode = 400;
    throw err;
  }
  const pool = getPool();
  const callRes = await pool.query(
    `SELECT c.id, c.call_ref, c.provider, c.execution_mode, c.language_code, c.status,
            c.duration_seconds, c.avg_response_latency_ms, c.turn_count, c.started_at, c.ended_at,
            pv.version_number AS prompt_version_number, a.name AS agent_name
     FROM calls c
     LEFT JOIN prompt_versions pv ON pv.id = c.prompt_version_id
     LEFT JOIN agent_configurations a ON a.id = c.agent_id
     WHERE c.id = $1 AND c.provider IN ('BROWSER_LIVE', 'BROWSER_SIMULATION')`,
    [sessionId]
  );
  if (!callRes.rows.length) {
    const err = new Error('Voice session not found.');
    err.statusCode = 404;
    throw err;
  }
  const trRes = await pool.query(
    `SELECT turn_index, speaker, text, detected_language, latency_ms, created_at
     FROM conversation_transcripts WHERE call_id = $1 ORDER BY turn_index ASC`,
    [sessionId]
  );
  const evRes = await pool.query(
    `SELECT payload FROM call_events
     WHERE call_id = $1 AND event_type = 'call_completed'
     ORDER BY occurred_at DESC LIMIT 1`,
    [sessionId]
  );
  const completedPayload = evRes.rows.length ? (evRes.rows[0].payload || {}) : {};
  return {
    session: callRes.rows[0],
    transcripts: trRes.rows,
    turnLatencies: Array.isArray(completedPayload.turn_latencies) ? completedPayload.turn_latencies : [],
    collectedAttributes: completedPayload.collected_attributes || {}
  };
}

module.exports = {
  SUPPORTED_LANGUAGES,
  DEFAULT_SPEAKERS,
  DEFAULT_LIVE_MAX_TURNS,
  CAPABILITIES,
  getBrowserVoiceStatus,
  getSpeakerForLanguage,
  detectExplicitLanguageRequest,
  resolveTurnLanguage,
  extractLiveAttributes,
  extractExplicitCustomerGender,
  buildLanguageInstruction,
  buildSttMultipartPayload,
  inspectAudioMetadata,
  buildTtsRequestPayload,
  safeParseJson,
  startSession,
  processTurn,
  endSession,
  listSessions,
  getSessionDetails
};
