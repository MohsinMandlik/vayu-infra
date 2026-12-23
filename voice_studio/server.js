const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const dialogManager = require('./dialog_manager');
const { getConfig, assertLiveExternalAllowed, validateSecurityConfig, resolveCorsOrigin } = require('../lib/config');
const { verifyAdminAccess } = require('../lib/auth');
const { logger } = require('../lib/logger');
const { requestWithRetry } = require('../lib/http_retry');

const CONFIG = getConfig();
const PORT = CONFIG.voiceStudioPort;
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_FILE = path.join(ROOT_DIR, '.env');
const RECORDINGS_DIR = path.join(__dirname, 'recordings');

// Ensure recordings folder exists
if (!fs.existsSync(RECORDINGS_DIR)) {
  fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
}

// Helper to get Sarvam API key from process.env or .env file (or .env.sarvam api)
function getSarvamKey() {
  if (process.env.SARVAM_API_KEY && process.env.SARVAM_API_KEY.trim() !== '' && !process.env.SARVAM_API_KEY.includes('your_actual_sarvam_key')) {
    return process.env.SARVAM_API_KEY.trim();
  }
  const candidateFiles = [
    ENV_FILE,
    path.join(ROOT_DIR, '.env.sarvam api'),
    path.join(ROOT_DIR, '.env.local')
  ];
  for (const f of candidateFiles) {
    if (fs.existsSync(f)) {
      const content = fs.readFileSync(f, 'utf8');
      const match = content.match(/SARVAM_API_KEY\s*=\s*(["']?)(.*?)\1(\r?\n|$)/);
      if (match && match[2] && match[2].trim() !== '' && !match[2].includes('your_actual_sarvam_key')) {
        return match[2].trim();
      }
    }
  }
  return '';
}

// Helper to save Sarvam key to .env
function saveSarvamKey(key) {
  const cleanKey = (key || '').trim();
  let content = '';
  if (fs.existsSync(ENV_FILE)) {
    content = fs.readFileSync(ENV_FILE, 'utf8');
    if (content.includes('SARVAM_API_KEY=')) {
      content = content.replace(/SARVAM_API_KEY\s*=.*/g, `SARVAM_API_KEY=${cleanKey}`);
    } else {
      content += `\nSARVAM_API_KEY=${cleanKey}\n`;
    }
  } else {
    content = `SARVAM_API_KEY=${cleanKey}\n`;
  }
  fs.writeFileSync(ENV_FILE, content, 'utf8');
  process.env.SARVAM_API_KEY = cleanKey;
  return cleanKey;
}

// High-Definition Sales & Conversational V4 Speakers
const V4_FLASH_SPEAKERS = [
  'simran_en_sales', 'simran_en_conversation', 'deven_en_conversation', 'amelia_en_conversational', 'sophia_en_conversational',
  'chaitra_kn_conversation', 'chetan_kn_conversation',
  'simran_hi_sales', 'aditya_hi_sales', 'simran_hi_conversation', 'shreya_hi_conversational',
  'kavitha_te_conversation', 'pooja_te_conversation',
  'gokul_ta_narration', 'vijay_ta_narration', 'aravind_ta_ads'
];

function getDefaultSpeakerForLang(lang) {
  if (lang === 'kn-IN') return 'chaitra_kn_conversation';
  if (lang === 'hi-IN') return 'simran_hi_sales';
  if (lang === 'te-IN') return 'kavitha_te_conversation';
  if (lang === 'ta-IN') return 'gokul_ta_narration';
  return 'simran_en_sales';
}

// Sarvam TTS Helper (AUD-02: timeouts, bounded retries, exponential backoff)
async function callSarvamTTS(apiKey, { text, language_code, speaker, pace, pitch }) {
  const lang = language_code || 'en-IN';
  const chosenSpeaker = speaker || getDefaultSpeakerForLang(lang);
  const useV4 = V4_FLASH_SPEAKERS.includes(chosenSpeaker);

  const postData = JSON.stringify({
    inputs: [text],
    target_language_code: lang,
    speaker: chosenSpeaker,
    pitch: pitch !== undefined ? Number(pitch) : 0,
    pace: pace !== undefined ? Number(pace) : 1.0,
    loudness: 1.5,
    speech_sample_rate: 24000,
    enable_preprocessing: true,
    model: useV4 ? 'bulbul:v4-flash' : 'bulbul:v3'
  });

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
  }, { maxRetries: 2, baseDelayMs: 250, timeoutMs: 10000, serviceName: 'sarvam_tts' });

  return JSON.parse(res.body);
}

// Sarvam 105B Conversational Brain Helper (AUD-02: timeouts, bounded retries, exponential backoff)
async function callSarvamLLM(apiKey, { messages }) {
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
  }, { maxRetries: 2, baseDelayMs: 250, timeoutMs: 12000, serviceName: 'sarvam_llm' });

  const parsed = JSON.parse(res.body);
  if (parsed.choices && parsed.choices[0]) {
    return parsed.choices[0].message.content.trim();
  }
  throw new Error('Sarvam LLM returned empty choices');
}

// Sarvam STT Helper (AUD-02: timeouts, bounded retries, exponential backoff)
async function callSarvamSTT(apiKey, { audioBuffer, filename, language_code }) {
  const boundary = '----SarvamFormBoundary' + Math.random().toString(36).substring(2);
  const crlf = '\r\n';

  let headerPart = `--${boundary}${crlf}`;
  headerPart += `Content-Disposition: form-data; name="model"${crlf}${crlf}`;
  headerPart += `saaras:v2${crlf}`;
  headerPart += `--${boundary}${crlf}`;
  headerPart += `Content-Disposition: form-data; name="language_code"${crlf}${crlf}`;
  headerPart += `${language_code || 'unknown'}${crlf}`;
  headerPart += `--${boundary}${crlf}`;
  headerPart += `Content-Disposition: form-data; name="file"; filename="${filename || 'recording.wav'}"${crlf}`;
  headerPart += `Content-Type: audio/wav${crlf}${crlf}`;
  const footerPart = `${crlf}--${boundary}--${crlf}`;

  const postData = Buffer.concat([
    Buffer.from(headerPart, 'utf8'),
    audioBuffer,
    Buffer.from(footerPart, 'utf8')
  ]);

  const res = await requestWithRetry({
    protocol: 'https:',
    hostname: 'api.sarvam.ai',
    port: 443,
    path: '/speech-to-text',
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': postData.length
    },
    body: postData
  }, { maxRetries: 2, baseDelayMs: 250, timeoutMs: 15000, serviceName: 'sarvam_stt' });

  return JSON.parse(res.body);
}

// (Duplicate callSarvamLLM removed in Phase 2 cleanup)

// Qualification Flow Scenarios across 5 languages
const SCRIPTS = {
  'en-IN': {
    name: 'English',
    turns: [
      {
        step: 1,
        agentText: "Hello! Namaste, I am calling from Vayu Infra regarding your inquiry for our Aerotropolis luxury villa plots near Bangalore International Airport. Are you looking for investment or self-use?",
        expectedLead: "I am looking for an investment.",
        phoneticLead: "I am looking for an investment or villa plot."
      },
      {
        step: 2,
        agentText: "Great choice! Our gated community plots start around 50 to 60 Lakhs with 40 plus luxury amenities and clear BIAAPA approvals. Does this budget range align with what you have in mind?",
        expectedLead: "Yes, 50 to 60 Lakhs fits my budget.",
        phoneticLead: "Yes, 50 to 60 Lakhs fits my budget perfectly."
      },
      {
        step: 3,
        agentText: "Wonderful! How soon are you planning to finalize your property purchase?",
        expectedLead: "Within the next 1 to 2 months.",
        phoneticLead: "Within the next 1 or 2 months."
      },
      {
        step: 4,
        agentText: "Understood. The best way to experience our Aerotropolis project is to see it in person. Would you be interested in visiting the project site this Sunday around 11:00 AM?",
        expectedLead: "Yes, Sunday 11 AM works for me.",
        phoneticLead: "Yes, Sunday 11 AM works for me and my family."
      },
      {
        step: 5,
        agentText: "Excellent! I have confirmed your site visit for Sunday at 11:00 AM. Our relationship manager will connect with you and share the location pin and master plan on WhatsApp shortly. Thank you for choosing Vayu Infra!",
        expectedLead: "Thank you, see you Sunday.",
        phoneticLead: "Thank you very much."
      }
    ]
  },
  'kn-IN': {
    name: 'Kannada (ಕನ್ನಡ)',
    turns: [
      {
        step: 1,
        agentText: "ನಮಸ್ಕಾರ! ನಾನು ವಾಯು ಇನ್‌ಫ್ರಾ ಕಡೆಯಿಂದ ಕರೆ ಮಾಡುತ್ತಿದ್ದೇನೆ. ಬೆಂಗಳೂರು ಅಂತರರಾಷ್ಟ್ರೀಯ ವಿಮಾನ ನಿಲ್ದಾಣದ ಸಮೀಪವಿರುವ ನಮ್ಮ ಏರೋಟ್ರೋಪೊಲಿಸ್ ವಿಲ್ಲಾ ಪ್ಲಾಟ್‌ಗಳ ಬಗ್ಗೆ ನೀವು ವಿಚಾರಿಸಿದ್ದೀರಿ. ನೀವು ಹೂಡಿಕೆಗಾಗಿ ಅಥವಾ ಸ್ವಂತ ಮನೆ ನಿರ್ಮಾಣಕ್ಕಾಗಿ ಹುಡುಕುತ್ತಿದ್ದೀರಾ?",
        expectedLead: "ನಾನು ಹೂಡಿಕೆಗಾಗಿ ನೋಡ್ತಿದ್ದೀನಿ.",
        phoneticLead: "Naanu hoodikegaagi nodtiddini (I am looking for investment)."
      },
      {
        step: 2,
        agentText: "ತುಂಬಾ ಸಂತೋಷ! ನಮ್ಮ ಗೇಟೆಡ್ ಕಮ್ಯುನಿಟಿ ಪ್ಲಾಟ್‌ಗಳು 50 ರಿಂದ 60 ಲಕ್ಷದ ಬಜೆಟ್‌ನಲ್ಲಿ ಲಭ್ಯವಿವೆ, ಜೊತೆಗೆ 40ಕ್ಕೂ ಹೆಚ್ಚು ಸೌಲಭ್ಯಗಳಿವೆ. ಈ ಬಜೆಟ್ ನಿಮಗೆ ಸರಿಹೊಂದುತ್ತದೆಯೇ?",
        expectedLead: "ಹೌದು, 50 ರಿಂದ 60 ಲಕ್ಷದ ಬಜೆಟ್ ಸರಿಹೊಂದುತ್ತದೆ.",
        phoneticLead: "Haudu, 50 rinda 60 lakshada budget sarihonduttade (Yes, 50-60L fits)."
      },
      {
        step: 3,
        agentText: "ಉತ್ತಮ. ನೀವು ಯಾವಾಗ ಖರೀದಿಸಲು ಯೋಜಿಸುತ್ತಿದ್ದೀರಿ?",
        expectedLead: "ಮುಂದಿನ 1 ರಿಂದ 2 ತಿಂಗಳಲ್ಲಿ.",
        phoneticLead: "Mundina 1 rinda 2 tingalalli (In next 1 to 2 months)."
      },
      {
        step: 4,
        agentText: "ಖಂಡಿತ. ನಮ್ಮ ಏರೋಟ್ರೋಪೊಲಿಸ್ ಯೋಜನೆಯನ್ನು ನೇರವಾಗಿ ನೋಡಲು, ಈ ಭಾನುವಾರ ಬೆಳಗ್ಗೆ 11 ಗಂಟೆಗೆ ಸೈಟ್ ಭೇಟಿಗೆ ಬರಲು ನಿಮಗೆ ಸಾಧ್ಯವೇ?",
        expectedLead: "ಹೌದು, ಭಾನುವಾರ ಬೆಳಗ್ಗೆ 11 ಗಂಟೆ ಸರಿ.",
        phoneticLead: "Haudu, bhaanuvāra belagge 11 gante sari (Yes, Sunday 11 AM works)."
      },
      {
        step: 5,
        agentText: "ಧನ್ಯವಾದಗಳು! ನಿಮ್ಮ ಸೈಟ್ ವಿಸಿಟ್ ಭಾನುವಾರ ಬೆಳಗ್ಗೆ 11 ಗಂಟೆಗೆ ನಿಗದಿಯಾಗಿದೆ. ನಮ್ಮ ಮ್ಯಾನೇಜರ್ ಲೊಕೇಶನ್ ಪಿನ್ ಮತ್ತು ಬ್ರೋಷರ್ ಅನ್ನು ವಾಟ್ಸಾಪ್‌ನಲ್ಲಿ ಕಳುಹಿಸುತ್ತಾರೆ. ವಾಯು ಇನ್‌ಫ್ರಾಗೆ ಧನ್ಯವಾದಗಳು!",
        expectedLead: "ತುಂಬಾ ಧನ್ಯವಾದಗಳು.",
        phoneticLead: "Tumba dhanyavaadagalu (Thank you very much)."
      }
    ]
  },
  'hi-IN': {
    name: 'Hindi (हिंदी)',
    turns: [
      {
        step: 1,
        agentText: "नमस्ते! मैं वायु इंफ्रा से बात कर रही हूँ। बेंगलुरु इंटरनेशनल एयरपोर्ट के पास हमारे एयरोट्रोपोलिस विला प्लॉट्स के बारे में आपकी इन्क्वायरी मिली थी। क्या आप इन्वेस्टमेंट के लिए देख रहे हैं या रहने के लिए?",
        expectedLead: "मैं इन्वेस्टमेंट के लिए प्लॉट देख रहा हूँ।",
        phoneticLead: "Main investment ke liye plot dekh raha hoon."
      },
      {
        step: 2,
        agentText: "बहुत बढ़िया! हमारे गेटेड कम्युनिटी प्लॉट्स 50 से 60 लाख के बजट में 40 से ज्यादा लग्जरी सुविधाओं के साथ उपलब्ध हैं। क्या यह बजट आपके लिए उपयुक्त है?",
        expectedLead: "हाँ, 50 से 60 लाख का बजट ठीक है।",
        phoneticLead: "Haan, 50 se 60 lakh ka budget theek hai."
      },
      {
        step: 3,
        agentText: "शानदार! आप कब तक प्रॉपर्टी फाइनल करने की योजना बना रहे हैं?",
        expectedLead: "अगले एक या दो महीने में।",
        phoneticLead: "Agle ek ya do mahine mein."
      },
      {
        step: 4,
        agentText: "समझ गई। हमारे एयरोट्रोपोलिस प्रोजेक्ट को साक्षात देखने के लिए क्या आप इस रविवार सुबह 11:00 बजे साइट विजिट के लिए आ सकते हैं?",
        expectedLead: "हाँ, रविवार सुबह 11 बजे ठीक रहेगा।",
        phoneticLead: "Haan, ravivaar subah 11 baje theek rahega."
      },
      {
        step: 5,
        agentText: "बहुत खूब! आपकी साइट विजिट इस रविवार सुबह 11 बजे के लिए शेड्यूल कर दी गई है। हमारे रिलेशनशिप मैनेजर आपको लोकेशन पिन और ब्रोशर व्हाट्सएप पर भेज देंगे। वायु इंफ्रा से जुड़ने के लिए धन्यवाद!",
        expectedLead: "धन्यवाद, रविवार को मिलते हैं।",
        phoneticLead: "Dhanyawaad, ravivaar ko milte hain."
      }
    ]
  },
  'te-IN': {
    name: 'Telugu (తెలుగు)',
    turns: [
      {
        step: 1,
        agentText: "నమస్కారం! నేను వాయు ఇన్‌ఫ్రా నుండి మాట్లాడుతున్నాను. బెంగళూరు అంతర్జాతీయ విమానాశ్రయం సమీపంలోని మా ఏరోట్రోపోలిస్ విల్లా ప్లాట్ల గురించి మీరు ఎంక్వైరీ చేశారు. మీరు ఇన్వెస్ట్‌మెంట్ కోసం చూస్తున్నారా లేక స్వంత ఇల్లు కట్టుకోవడానికా?",
        expectedLead: "నేను ఇన్వెస్ట్‌మెంట్ కోసం చూస్తున్నాను.",
        phoneticLead: "Nenu investment kosam choostunnanu."
      },
      {
        step: 2,
        agentText: "చాలా మంచిది! మా గేటెడ్ కమ్యూనిటీ ప్లాట్లు 50 నుండి 60 లక్షల బడ్జెట్‌లో 40కి పైగా లగ్జరీ సదుపాయాలతో అందుబాటులో ఉన్నాయి. ఈ బడ్జెట్ మీకు సరిపోతుందా?",
        expectedLead: "అవును, 50 నుండి 60 లక్షల బడ్జెట్ సరిపోతుంది.",
        phoneticLead: "Avunu, 50 nundi 60 lakshala budget saripotundi."
      },
      {
        step: 3,
        agentText: "మంచిది! మీరు ఎప్పుడు ప్రాపర్టీని ఫైనలైజ్ చేయాలనుకుంటున్నారు?",
        expectedLead: "వచ్చే 1 లేదా 2 నెలల్లో.",
        phoneticLead: "Vacche 1 leda 2 nelallo."
      },
      {
        step: 4,
        agentText: "ఖచ్చితంగా. మా ఏరోట్రోపోలిస్ ప్రాజెక్ట్‌ను స్వయంగా చూడటానికి ఈ ఆదివారం ఉదయం 11:00 గంటలకు సైట్ విజిట్‌కి మీరు రాగలరా?",
        expectedLead: "అవును, ఆదివారం ఉదయం 11 గంటలు బాగుంటుంది.",
        phoneticLead: "Avunu, aadivaaram udayam 11 gantalu baaguntundi."
      },
      {
        step: 5,
        agentText: "చాలా సంతోషం! మీ సైట్ విజిట్ ఆదివారం ఉదయం 11 గంటలకు కన్ఫర్మ్ చేయబడింది. మా CRM మేనేజర్ లొకేషన్ పిన్ మరియు బ్రోచర్ వాట్సాప్‌లో పంపిస్తారు. వాయు ಇన్‌ఫ్రాని సంప్రదించినందుకు ధన్యవాదాలు!",
        expectedLead: "చాలా ధన్యవాదాలు.",
        phoneticLead: "Chala dhanyavaadalu."
      }
    ]
  },
  'ta-IN': {
    name: 'Tamil (தமிழ்)',
    turns: [
      {
        step: 1,
        agentText: "வணக்கம்! நான் வாயு இன்ஃப்ராவிலிருந்து பேசுகிறேன். பெங்களூரு சர்வதேச விமான நிலையம் அருகிலுள்ள எங்கள் ஏரோட்ரோபோலிஸ் வில்லா ப்ளாட்டுகள் குறித்து நீங்கள் விசாரித்திருந்தீர்கள். நீங்கள் முதலீட்டிற்காக பார்க்கிறீர்களா அல்லது சொந்த உபயோகத்திற்கா?",
        expectedLead: "நான் முதலீட்டிற்காக ப்ளாட் பார்க்கிறேன்.",
        phoneticLead: "Naan mudaleettirkaaga plot paarkiren."
      },
      {
        step: 2,
        agentText: "மிகவும் சிறப்பு! எங்கள் கேடட் கம்யூனிட்டி ப்ளாட்டுகள் 50 முதல் 60 லட்சம் பட்ஜெட்டில் 40-க்கும் மேற்பட்ட சொகுசு வசதிகளுடன் உள்ளன. இந்த பட்ஜெட் உங்களுக்குப் பொருத்தமாக இருக்குமா?",
        expectedLead: "ஆம், 50 முதல் 60 லட்சம் சரி.",
        phoneticLead: "Aam, 50 mudhal 60 latcham sari."
      },
      {
        step: 3,
        agentText: "அருமை! நீங்கள் எப்போது இறுதி செய்ய திட்டமிட்டுள்ளீர்கள்?",
        expectedLead: "அடுத்த 1 அல்லது 2 மாதங்களில்.",
        phoneticLead: "Adutha 1 alladhu 2 maadhagalil."
      },
      {
        step: 4,
        agentText: "நிச்சயமாக. எங்கள் ஏரோட்ரோபோலிஸ் திட்டத்தை நேரில் பார்க்க, இந்த ஞாயிற்றுக்கிழமை காலை 11:00 மணிக்கு சைட் விசிட் வர முடியுமா?",
        expectedLead: "ஆம், ஞாயிறு காலை 11 மணி வசதியானது.",
        phoneticLead: "Aam, gnaayiru kaalai 11 mani vasadhiyaanathu."
      },
      {
        step: 5,
        agentText: "மிக்க மகிழ்ச்சி! இந்த ஞாயிறு காலை 11 மணிக்கு உங்கள் சைட் விசிட் பதிவு செய்யப்பட்டுள்ளது. எங்கள் மேலாளர் லொகேஷன் மற்றும் பிரசுரத்தை வாட்ஸ்அப்பில் அனுப்புவார். வாயு இன்ஃப்ராவைத் தொடர்பு கொண்டதற்கு நன்றி!",
        expectedLead: "மிக்க நன்றி.",
        phoneticLead: "Mikka nandri."
      }
    ]
  }
};

const ALLOWED_RECORDING_LANGUAGES = new Set(['en-IN', 'hi-IN', 'kn-IN', 'te-IN', 'ta-IN', 'call']);
const MAX_RECORDING_BYTES = 10 * 1024 * 1024; // 10 MB upload cap

function resolveSafeRecordingPath(fileName) {
  const baseDir = path.resolve(RECORDINGS_DIR);
  const baseName = path.basename(String(fileName || ''));
  if (!baseName || baseName !== fileName || !/^[A-Za-z0-9._-]+\.wav$/.test(baseName)) {
    return null;
  }
  const resolved = path.resolve(baseDir, baseName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function requireStudioAdmin(req, res) {
  const authCheck = verifyAdminAccess(req);
  if (!authCheck.allowed) {
    res.writeHead(authCheck.statusCode || 401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: authCheck.reason || 'Unauthorized' }));
    return false;
  }
  return true;
}

// HTTP Request Handler
const server = http.createServer((req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = parsedUrl.pathname;

  // CORS headers (AUD-04: configurable allowlist, no wildcard *)
  const corsCheck = resolveCorsOrigin(req.headers.origin, getConfig());
  if (!corsCheck.allowed) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Cross-origin request denied by ALLOWED_ORIGINS policy.' }));
    return;
  }
  if (corsCheck.allowOrigin) {
    res.setHeader('Access-Control-Allow-Origin', corsCheck.allowOrigin);
  }
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-api-key, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // API Routes
  if (pathname === '/api/status' && req.method === 'GET') {
    const key = getSarvamKey();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      configured: Boolean(key && key.length > 5),
      keyMasked: key ? key.substring(0, 4) + '...' + key.substring(key.length - 4) : '',
      executionMode: CONFIG.executionMode,
      authEnabled: Boolean(CONFIG.adminApiKey),
      languages: Object.keys(SCRIPTS).map(k => ({ code: k, name: SCRIPTS[k].name }))
    }));
    return;
  }

  if (pathname === '/api/save-key' && req.method === 'POST') {
    const authCheck = verifyAdminAccess(req);
    if (!authCheck.allowed) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: authCheck.reason || 'Unauthorized' }));
      return;
    }
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const { apiKey } = JSON.parse(body);
        if (!apiKey || apiKey.trim().length < 8) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Please provide a valid Sarvam AI API Key' }));
          return;
        }
        const saved = saveSarvamKey(apiKey);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, masked: saved.substring(0, 4) + '...' + saved.substring(saved.length - 4) }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  if (pathname === '/api/scripts' && req.method === 'GET') {
    const lang = parsedUrl.searchParams.get('lang') || 'en-IN';
    const script = SCRIPTS[lang] || SCRIPTS['en-IN'];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(script));
    return;
  }

const LANG_NAMES = {
  'en-IN': 'English',
  'kn-IN': 'Kannada (ಕನ್ನಡ)',
  'hi-IN': 'Hindi (हिंदी)',
  'te-IN': 'Telugu (తెలుగు)',
  'ta-IN': 'Tamil (தமிழ்)'
};

  if (pathname === '/api/process-turn' && req.method === 'POST') {
    if (!requireStudioAdmin(req, res)) return;
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      try {
        const { transcript, currentStage, state, language_code, speaker, pace, pitch, history } = JSON.parse(body);
        const lang = language_code || 'en-IN';
        const langName = LANG_NAMES[lang] || 'English';

        // 1. Structured rule evaluation for CRM attributes
        const evalResult = dialogManager.evaluateTurn(transcript, currentStage, state || {}, lang);

        // SIMULATION mode guard: never consume paid Sarvam API credits
        if (CONFIG.isSimulation) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            executionMode: 'SIMULATION',
            valid: evalResult.valid,
            reason: evalResult.reason,
            botReply: evalResult.botReply,
            nextStage: evalResult.nextStage,
            attributes: evalResult.attributes,
            endCall: evalResult.endCall,
            clarifyAttempts: evalResult.clarifyAttempts,
            audioBase64: null
          }));
          return;
        }

        const apiKey = getSarvamKey();
        if (!apiKey) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Sarvam API Key missing' }));
          return;
        }

        // 2. Build multi-turn conversational messages for Sarvam 105B LLM
        const systemPrompt = `You are a real, warm, and highly persuasive real estate sales consultant for Vayu Infra's Aerotropolis project.
PROJECT FACTS:
- Gated community luxury villa plots in North Bangalore near Bangalore International Airport (Devanahalli).
- Price starts from 50 to 60 Lakhs with BIAAPA approvals and 40+ luxury amenities.
- Site visits are arranged for this Sunday around 11:00 AM.
- Location pin and brochure are sent on WhatsApp.
- Flexible bank installment plans are available.

INSTRUCTIONS:
1. Speak exclusively in ${langName}. If the customer speaks in Kannada, respond in natural fluent spoken Kannada. If in Hindi, in Hindi. If in Telugu, in Telugu. If in Tamil, in Tamil. If in English, in English.
2. Directly answer and address whatever the customer asks or says in 1 natural sentence.
3. Keep your response under 2 short conversational sentences (under 30 words) so it sounds like an authentic phone call.
4. If they give an objection (e.g. low budget, other area, or busy on Sunday), acknowledge gracefully and pivot back:
   - Low budget: Mention flexible bank installments.
   - Other area (e.g. Whitefield): Highlight Airport corridor's 2x higher capital appreciation.
   - Busy Sunday: Ask if Saturday or next weekend works better.
5. If they say "STOP" or "Not interested": Politely apologize and wish them a great day.
6. If they ask off-topic questions: Politely remind them you are calling about Vayu Infra plots.
7. Steer towards confirming if they can visit the site this Sunday around 11:00 AM.`;

        let messages = [{ role: 'system', content: systemPrompt }];
        if (Array.isArray(history) && history.length > 0) {
          history.slice(-4).forEach(h => {
            messages.push({
              role: h.role === 'agent' ? 'assistant' : 'user',
              content: h.text
            });
          });
        }
        messages.push({ role: 'user', content: transcript });

        let botReply = '';
        try {
          botReply = await callSarvamLLM(apiKey, { messages });
        } catch (llmErr) {
          console.warn('Sarvam LLM fallback to deterministic rules:', llmErr.message);
          botReply = evalResult.botReply;
        }

        if (!botReply || botReply.trim().length === 0) {
          botReply = evalResult.botReply;
        }

        // Clean quotes if any
        botReply = botReply.replace(/^["']|["']$/g, '').trim();

        // Generate TTS audio with Sarvam Bulbul v4-flash
        const ttsRes = await callSarvamTTS(apiKey, {
          text: botReply,
          language_code: lang,
          speaker: speaker || getDefaultSpeakerForLang(lang),
          pace: pace || 1.0,
          pitch: pitch || 0
        });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          valid: evalResult.valid,
          reason: evalResult.reason,
          botReply: botReply,
          nextStage: evalResult.nextStage,
          attributes: evalResult.attributes,
          endCall: evalResult.endCall,
          clarifyAttempts: evalResult.clarifyAttempts,
          audioBase64: ttsRes.audios && ttsRes.audios[0] ? ttsRes.audios[0] : null
        }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  if (pathname === '/api/tts' && req.method === 'POST') {
    if (!requireStudioAdmin(req, res)) return;
    try {
      assertLiveExternalAllowed('Sarvam TTS');
    } catch (guardErr) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: guardErr.message, code: guardErr.code }));
      return;
    }
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      try {
        const { text, language_code, speaker, pace, pitch, apiKey: clientKey } = JSON.parse(body);
        if (clientKey) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Client-supplied API keys are not permitted. Configure SARVAM_API_KEY on the server.' }));
          return;
        }
        const apiKey = getSarvamKey();
        if (!apiKey) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Sarvam API Key missing on server configuration.' }));
          return;
        }

        const result = await callSarvamTTS(apiKey, { text, language_code, speaker, pace, pitch });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'TTS request failed' }));
      }
    });
    return;
  }

  if (pathname === '/api/stt' && req.method === 'POST') {
    if (!requireStudioAdmin(req, res)) return;
    try {
      assertLiveExternalAllowed('Sarvam STT');
    } catch (guardErr) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: guardErr.message, code: guardErr.code }));
      return;
    }
    if (req.headers['x-sarvam-key']) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Client-supplied API keys are not permitted. Configure SARVAM_API_KEY on the server.' }));
      return;
    }
    let chunks = [];
    let totalBytes = 0;
    let aborted = false;
    req.on('data', chunk => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_RECORDING_BYTES) {
        aborted = true;
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Audio payload too large (max 10 MB).' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', async () => {
      if (aborted) return;
      try {
        const rawBuffer = Buffer.concat(chunks);
        const lang = req.headers['x-language-code'] || 'unknown';
        const apiKey = getSarvamKey();

        if (!apiKey) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Sarvam API Key missing on server configuration.' }));
          return;
        }

        const result = await callSarvamSTT(apiKey, {
          audioBuffer: rawBuffer,
          filename: 'user_mic.wav',
          language_code: lang
        });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'STT request failed' }));
      }
    });
    return;
  }

  if (pathname === '/api/save-recording' && req.method === 'POST') {
    if (!requireStudioAdmin(req, res)) return;
    const rawLang = String(req.headers['x-language'] || 'call').trim();
    if (!ALLOWED_RECORDING_LANGUAGES.has(rawLang)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        error: 'Invalid x-language header. Allowed values: en-IN, hi-IN, kn-IN, te-IN, ta-IN, call.'
      }));
      return;
    }

    const declaredLen = Number(req.headers['content-length'] || 0);
    if (Number.isFinite(declaredLen) && declaredLen > MAX_RECORDING_BYTES) {
      res.writeHead(413, { 'Content-Type': 'application/json', 'Connection': 'close' });
      res.end(JSON.stringify({ error: 'Recording exceeds maximum allowed size of 10 MB.' }));
      req.resume();
      return;
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const randSuffix = require('crypto').randomBytes(6).toString('hex');
    const filename = `Vayu_Infra_Call_${rawLang}_${timestamp}_${randSuffix}.wav`;
    const targetPath = resolveSafeRecordingPath(filename);
    if (!targetPath) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid recording target path.' }));
      return;
    }

    const fileStream = fs.createWriteStream(targetPath, { flags: 'wx' });
    let bytesWritten = 0;
    let failed = false;

    const abortUpload = (statusCode, msg) => {
      if (failed) return;
      failed = true;
      fileStream.destroy();
      fs.unlink(targetPath, () => {});
      if (!res.headersSent) {
        res.writeHead(statusCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: msg }));
      }
    };

    req.on('data', (chunk) => {
      if (failed) return;
      bytesWritten += chunk.length;
      if (bytesWritten > MAX_RECORDING_BYTES) {
        abortUpload(413, 'Recording exceeds maximum allowed size of 10 MB.');
        req.destroy();
        return;
      }
      fileStream.write(chunk);
    });

    req.on('end', () => {
      if (failed) return;
      if (bytesWritten === 0) {
        abortUpload(400, 'Empty recording payload.');
        return;
      }
      fileStream.end();
    });

    req.on('error', () => abortUpload(400, 'Upload stream interrupted.'));
    fileStream.on('error', () => abortUpload(500, 'Failed to store recording.'));

    fileStream.on('finish', () => {
      if (failed) return;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        filename,
        sizeBytes: bytesWritten,
        downloadUrl: `/recordings/${encodeURIComponent(filename)}`
      }));
    });
    return;
  }

  // Serve static recordings (authenticated, path-traversal hardened)
  if (pathname.startsWith('/recordings/')) {
    if (!requireStudioAdmin(req, res)) return;
    let decoded;
    try {
      decoded = decodeURIComponent(pathname.replace('/recordings/', ''));
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid recording filename.' }));
      return;
    }
    const filePath = resolveSafeRecordingPath(decoded);
    if (!filePath) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid recording filename.' }));
      return;
    }
    if (fs.existsSync(filePath)) {
      res.writeHead(200, {
        'Content-Type': 'audio/wav',
        'Content-Disposition': `attachment; filename="${path.basename(filePath)}"`
      });
      fs.createReadStream(filePath).pipe(res);
      return;
    }
  }

  // AUD-03: Empty HTML placeholder removed; root returns clean API service metadata
  if (pathname === '/' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      service: 'Vayu Infra Voice Studio API',
      executionMode: CONFIG.executionMode,
      endpoints: ['/api/status', '/api/scripts', '/api/process-turn', '/api/tts', '/api/stt', '/api/save-key']
    }));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not Found');
});

if (require.main === module) {
  if (String(process.env.ENABLE_LEGACY_VOICE_STUDIO || '').toLowerCase() !== 'true') {
    logger.info('voice_studio_disabled', {
      reason: 'Legacy Voice Studio is disabled by default. Set ENABLE_LEGACY_VOICE_STUDIO=true to run it on 127.0.0.1.'
    });
    process.exit(0);
  }
  const secCheck = validateSecurityConfig(CONFIG);
  if (!secCheck.valid) {
    logger.error('security_config_invalid', { errors: secCheck.errors, service: 'voice_studio' });
    process.exit(1);
  }
  server.listen(PORT, '127.0.0.1', () => {
    logger.info('voice_studio_started', {
      url: `http://127.0.0.1:${PORT}`,
      executionMode: CONFIG.executionMode,
      sarvamKeyConfigured: Boolean(getSarvamKey()),
      authEnabled: Boolean(CONFIG.adminApiKey)
    });
  });
}

module.exports = {
  server,
  ALLOWED_RECORDING_LANGUAGES,
  MAX_RECORDING_BYTES,
  resolveSafeRecordingPath
};
