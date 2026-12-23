// Context-Aware Deterministic Simulation Agent (0 Sarvam API credits)
// - Tracks 6 qualification slots across turns: propertyType, location, budget, purpose, timeline, siteVisit
// - Responds naturally to greetings, audio checks, general questions, unrelated questions, and opt-outs
// - Never invents customer information and never repeats already-answered questions
// - Supports English (en-IN), Hindi (hi-IN), and Kannada (kn-IN)

const TEMPLATES = {
  'en-IN': {
    empty: "I didn't catch that. Could you please say that again?",
    greeting_audio: 'Yes, I can hear you. How can I help you today?',
    greeting: 'Hello! I am the Vayu Infra assistant. How can I help you today?',
    greeting_ongoing: 'Hi there! Still with you.',
    clarify_start: "I didn't quite catch that. Are you looking for a plot, villa, or apartment in Bengaluru?",
    clarify_ongoing: "Sorry, I didn't quite catch that.",
    general_who: 'I am the Vayu Infra virtual assistant for real estate inquiries in Bengaluru. Are you looking for a plot, villa, or apartment?',
    general_project: 'Vayu Infra offers residential villa plots near Bangalore Airport (Devanahalli) starting around 50 to 60 Lakhs. Would you like details for investment or personal use?',
    off_topic: 'I can only help with Vayu Infra property inquiries. Are you currently looking to buy a plot, villa, or apartment?',
    off_topic_handoff: 'I can only assist with Vayu Infra property questions. I will note this for a relationship manager callback. Have a good day!',
    opt_out: 'Understood. I will end our conversation now and will not disturb you further. Have a wonderful day!',
    goodbye: 'Thank you for speaking with Vayu Infra. Have a great day!',
    ask_propertyType: 'Are you looking for a residential plot, villa, or apartment?',
    ask_location: 'Which location are you considering?',
    ask_budget: 'What is your approximate budget?',
    ask_purpose: 'Is this for personal use or investment?',
    ask_timeline: 'What is your preferred timeline for purchasing?',
    ask_siteVisit: 'Would you like to schedule a site visit this weekend?',
    visit_confirmed: 'Wonderful! I have noted your site visit preference. Our relationship manager will follow up with the location details. Thank you for speaking with Vayu Infra!',
    visit_later: 'No problem at all. I have noted your preference and our team can follow up when it is convenient. Thank you for your time!',
    ack_prefix: {
      budget: 'Understood.',
      location: 'Noted.',
      purpose: 'Great.',
      timeline: 'Got it.',
      propertyType: 'Certainly.'
    }
  },
  'hi-IN': {
    empty: 'माफ कीजियेगा, मुझे साफ सुनाई नहीं दिया। क्या आप फिर से बोल सकते हैं?',
    greeting_audio: 'जी हाँ, मैं आपको सुन पा रही हूँ। आज मैं आपकी कैसे मदद कर सकती हूँ?',
    greeting: 'नमस्ते! मैं वायु इंफ्रा असिस्टेंट हूँ। मैं आपकी क्या मदद कर सकती हूँ?',
    greeting_ongoing: 'जी हाँ, मैं यहीं हूँ।',
    clarify_start: 'माफ कीजियेगा, मैं समझ नहीं पाई। क्या आप बेंगलुरु में प्लॉट, विला या अपार्टमेंट देख रहे हैं?',
    clarify_ongoing: 'माफ कीजियेगा, मैं ठीक से समझ नहीं पाई।',
    general_who: 'मैं बेंगलुरु प्रॉपर्टी इन्क्वायरी के लिए वायु इंफ्रा असिस्टेंट हूँ। क्या आप प्लॉट, विला या अपार्टमेंट देख रहे हैं?',
    general_project: 'वायु इंफ्रा बेंगलुरु एयरपोर्ट के पास रेजिडेंशियल विला प्लॉट्स (50–60 लाख) ऑफर करता है। क्या आप इन्वेस्टमेंट या रहने के लिए देख रहे हैं?',
    off_topic: 'मैं केवल वायु इंफ्रा प्रॉपर्टी से जुड़ी जानकारी में मदद कर सकती हूँ। क्या आप कोई प्रॉपर्टी देख रहे हैं?',
    off_topic_handoff: 'मैं केवल प्रॉपर्टी प्रश्नों में मदद कर सकती हूँ। मैं हमारे मैनेजर को कॉलबैक के लिए नोट कर लूँगी। धन्यवाद!',
    opt_out: 'समझ गई। हम आपका नंबर हटा देंगे और आगे परेशान नहीं करेंगे। धन्यवाद!',
    goodbye: 'वायु इंफ्रा से बात करने के लिए धन्यवाद। आपका दिन शुभ हो!',
    ask_propertyType: 'जी, आप प्लॉट, विला या अपार्टमेंट में से क्या देख रहे हैं?',
    ask_location: 'आप किस लोकेशन के बारे में सोच रहे हैं?',
    ask_budget: 'आपका अनुमानित बजट कितना है?',
    ask_purpose: 'आप यह प्रॉपर्टी इन्वेस्टमेंट के लिए देख रहे हैं या अपने रहने के लिए?',
    ask_timeline: 'आप कब तक प्रॉपर्टी खरीदने की योजना बना रहे हैं?',
    ask_siteVisit: 'क्या आप इस सप्ताहांत साइट विजिट करना चाहेंगे?',
    visit_confirmed: 'शानदार! मैंने आपकी साइट विजिट की पसंद नोट कर ली है। हमारे मैनेजर लोकेशन भेज देंगे। धन्यवाद!',
    visit_later: 'कोई बात नहीं। मैंने आपकी पसंद नोट कर ली है। आपके समय के लिए धन्यवाद!',
    ack_prefix: { budget: 'समझ गई।', location: 'नोट कर लिया।', purpose: 'बढ़िया।', timeline: 'ठीक है।', propertyType: 'जी।' }
  },
  'kn-IN': {
    empty: 'ಕ್ಷಮಿಸಿ, ನನಗೆ ಸ್ಪಷ್ಟವಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?',
    greeting_audio: 'ಹೌದು, ನನಗೆ ನಿಮ್ಮ ಧ್ವನಿ ಕೇಳಿಸುತ್ತಿದೆ. ನಾನು ಇಂದು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?',
    greeting: 'ನಮಸ್ಕಾರ! ನಾನು ವಾಯು ಇನ್‌ಫ್ರಾ ಅಸಿಸ್ಟೆಂಟ್. ನಾನು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?',
    greeting_ongoing: 'ಹೌದು, ನಾನು ಇಲ್ಲೇ ಇದ್ದೇನೆ.',
    clarify_start: 'ಕ್ಷಮಿಸಿ, ನನಗೆ ಸರಿಯಾಗಿ ಅರ್ಥವಾಗಲಿಲ್ಲ. ನೀವು ಬೆಂಗಳೂರಿನಲ್ಲಿ ಪ್ಲಾಟ್, ವಿಲ್ಲಾ ಅಥವಾ ಅಪಾರ್ಟ್‌ಮೆಂಟ್ ಹುಡುಕುತ್ತಿದ್ದೀರಾ?',
    clarify_ongoing: 'ಕ್ಷಮಿಸಿ, ನನಗೆ ಸರಿಯಾಗಿ ಅರ್ಥವಾಗಲಿಲ್ಲ.',
    general_who: 'ನಾನು ಬೆಂಗಳೂರಿನ ವಾಯು ಇನ್‌ಫ್ರಾ ಪ್ರಾಪರ್ಟಿ ಮಾಹಿತಿಗಾಗಿ ಇರುವ ಅಸಿಸ್ಟೆಂಟ್. ನೀವು ಪ್ಲಾಟ್, ವಿಲ್ಲಾ ಅಥವಾ ಅಪಾರ್ಟ್‌ಮೆಂಟ್ ಹುಡುಕುತ್ತಿದ್ದೀರಾ?',
    general_project: 'ಬೆಂಗಳೂರು ವಿಮಾನ ನಿಲ್ದಾಣದ ಬಳಿ 50-60 ಲಕ್ಷದ ವಿಲ್ಲಾ ಪ್ಲಾಟ್‌ಗಳು ಲಭ್ಯವಿವೆ. ನೀವು ಹೂಡಿಕೆಗಾಗಿ ಅಥವಾ ಸ್ವಂತ ಬಳಕೆಗಾಗಿ ನೋಡುತ್ತಿದ್ದೀರಾ?',
    off_topic: 'ನಾನು ವಾಯು ಇನ್‌ಫ್ರಾ ಪ್ರಾಪರ್ಟಿ ವಿಚಾರಗಳಿಗೆ ಮಾತ್ರ ಸಹಾಯ ಮಾಡಬಲ್ಲೆ. ನೀವು ಯಾವುದೇ ಪ್ರಾಪರ್ಟಿ ನೋಡುತ್ತಿದ್ದೀರಾ?',
    off_topic_handoff: 'ನಾನು ಪ್ರಾಪರ್ಟಿ ಪ್ರಶ್ನೆಗಳಿಗೆ ಮಾತ್ರ ಸಹಾಯ ಮಾಡಬಲ್ಲೆ. ನಮ್ಮ ಮ್ಯಾನೇಜರ್ ನಿಮಗೆ ಕರೆ ಮಾಡುವಂತೆ ನೋಟ್ ಮಾಡುತ್ತೇನೆ. ಧನ್ಯವಾದಗಳು!',
    opt_out: 'ಖಂಡಿತ, ನಿಮ್ಮ ನಿರ್ಧಾರವನ್ನು ಗೌರವಿಸುತ್ತೇವೆ. ಇನ್ನು ಮುಂದೆ ತೊಂದರೆ ಕೊಡುವುದಿಲ್ಲ. ಧನ್ಯವಾದಗಳು!',
    goodbye: 'ವಾಯು ಇನ್‌ಫ್ರಾ ಜೊತೆ ಮಾತನಾಡಿದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ಶುಭ ದಿನ!',
    ask_propertyType: 'ನೀವು ಪ್ಲಾಟ್, ವಿಲ್ಲಾ ಅಥವಾ ಅಪಾರ್ಟ್‌ಮೆಂಟ್ ಹುಡುಕುತ್ತಿದ್ದೀರಾ?',
    ask_location: 'ನೀವು ಯಾವ ಪ್ರದೇಶವನ್ನು ಪರಿಗಣಿಸುತ್ತಿದ್ದೀರಾ?',
    ask_budget: 'ನಿಮ್ಮ ಬಜೆಟ್ ಎಷ್ಟು?',
    ask_purpose: 'ನೀವು ಹೂಡಿಕೆಗಾಗಿ ನೋಡುತ್ತಿದ್ದೀರಾ ಅಥವಾ ಸ್ವಂತ ಬಳಕೆಗಾಗಿ?',
    ask_timeline: 'ನೀವು ಯಾವಾಗ ಖರೀದಿಸಲು ಯೋಜಿಸುತ್ತಿದ್ದೀರಿ?',
    ask_siteVisit: 'ಈ ವಾರಾಂತ್ಯದಲ್ಲಿ ಸೈಟ್ ವಿಸಿಟ್ ಮಾಡಲು ನಿಮಗೆ ಇಷ್ಟವೇ?',
    visit_confirmed: 'ಉತ್ತಮ! ನಿಮ್ಮ ಸೈಟ್ ವಿಸಿಟ್ ಆಸಕ್ತಿಯನ್ನು ನೋಟ್ ಮಾಡಿದ್ದೇನೆ. ನಮ್ಮ ಮ್ಯಾನೇಜರ್ ಲೊಕೇಶನ್ ಕಳುಹಿಸುತ್ತಾರೆ. ಧನ್ಯವಾದಗಳು!',
    visit_later: 'ತೊಂದರೆಯಿಲ್ಲ. ನಿಮಗೆ ಅನುಕೂಲವಾದಾಗ ನಮ್ಮ ತಂಡ ಸಂಪರ್ಕಿಸುತ್ತದೆ. ಧನ್ಯವಾದಗಳು!',
    ack_prefix: { budget: 'ತಿಳಿಯಿತು.', location: 'ನೋಟ್ ಮಾಡಿದ್ದೇನೆ.', purpose: 'ಉತ್ತಮ.', timeline: 'ಸರಿ.', propertyType: 'ಖಂಡಿತ.' }
  }
};

function t(lang, key) {
  const table = TEMPLATES[lang] || TEMPLATES['en-IN'];
  return table[key] !== undefined ? table[key] : TEMPLATES['en-IN'][key];
}

const KNOWN_LOCALITIES_RE = /\b(btm\s*layout|btm|koramangala|indiranagar|indira\s*nagar|jayanagar|jp\s*nagar|hsr\s*layout|hsr|marathahalli|bellandur|bannerghatta|rajajinagar|malleshwaram|banashankari|manyata|hennur|thanisandra|kengeri|kr\s*puram|hoodi|brookefield|varthur|bommanahalli|rr\s*nagar|vijayanagar|basavanagudi|sadashivanagar|frazer\s*town|ulsoor|mg\s*road|cunningham\s*road|domlur|ejipura|devanahalli|airport|north\s*bangalore|north\s*bengaluru|whitefield|sarjapur|hebbal|electronic\s*city|yelahanka|east\s*bangalore|east\s*bengaluru|south\s*bangalore|south\s*bengaluru|west\s*bangalore|west\s*bengaluru|bengaluru|bangalore)\b/i;

const LOCATION_ACRONYMS = new Set(['btm', 'hsr', 'jp', 'kr', 'rr', 'mg', 'cbd', 'ec']);

const INVALID_LOCATION_TOKENS = new Set([
  'mind', 'investing', 'investment', 'personal', 'personal use', 'self use', 'own use',
  'a hurry', 'hurry', 'total', 'cash', 'lakhs', 'lakh', 'lac', 'lacs', 'crore', 'crores',
  'the', 'this', 'that', 'it', 'me', 'you', 'us', 'them', 'general', 'vayu', 'vayu infra',
  'yes', 'no', 'okay', 'ok', 'sure', 'hello', 'hi', 'hey', 'namaste', 'namaskara',
  'maybe', 'probably', 'nothing', 'none', 'anywhere', 'not sure', 'later', 'today', 'tomorrow',
  'this month', 'next month', 'this year', 'next year', 'budget', 'timeline', 'purpose',
  'apartment', 'apartments', 'plot', 'plots', 'villa', 'villas', 'villa plot', 'residential plot',
  'flat', 'flats', 'site', 'property', 'properties', 'home', 'house', 'real estate', 'residential',
  'investing', 'buy', 'buying', 'rent', 'renting', 'sale', 'details', 'info', 'information'
]);

function formatLocationName(raw) {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map(word => {
      const lw = word.toLowerCase();
      if (LOCATION_ACRONYMS.has(lw)) return lw.toUpperCase();
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

function cleanLocationCandidate(raw) {
  let s = String(raw || '').trim();
  // Strip leading conversational prefixes / prepositions
  s = s.replace(/^(?:it'?s|its|maybe|probably|prefer|preferably|looking|looking\s+in|looking\s+at|change(?:\s+(?:my|the))?\s+(?:location|area)\s+to|update(?:\s+(?:my|the))?\s+(?:location|area)\s+to|move(?:\s+it)?\s+to|switch\s+to|actually|location\s*(?:is|to|:)?|area\s*(?:is|to|:)?)\s+/i, '');
  s = s.replace(/^(?:in|near|at|around|from|to)\s+/i, '');
  // Trim trailing punctuation / filler
  s = s.replace(/[.,!?;:"']+$/g, '').trim();
  s = s.replace(/\s+(?:area|side|please|only|thanks|thank you)$/i, '').trim();
  if (!s || s.length < 2 || s.length > 42) return null;
  // Reject pure numbers or currency strings
  if (/^[\d.,₹\s-]+(?:lakh|lakhs|lac|lacs|cr|crore|crores|k)?$/i.test(s)) return null;
  if (INVALID_LOCATION_TOKENS.has(s.toLowerCase())) return null;
  // Reject questions or long sentences (> 4 words without known locality match)
  if (s.includes('?') || s.split(/\s+/).length > 4) return null;
  if (/^(what|who|where|when|why|how|can|do|does|is|are|will|would|tell|give)\b/i.test(s)) return null;
  return formatLocationName(s);
}

function isConversationalMetaInput(rawText) {
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();
  const isAudioCheck = /\b(can you hear me|hear me|am i audible|you hear me|mic test|audio check|testing)\b/i.test(lower) ||
    /(सुन पा रहे|आवाज आ रही|ಕೇಳಿಸುತ್ತಿದೆಯಾ|ಕೇಳಿಸ್ತಿದೆಯಾ)/.test(text);
  const isGreetingOnly = /^(hi|hello|hey|namaste|namaskara|good morning|good afternoon|good evening|नमस्ते|ನಮಸ್ಕಾರ)[!.,?\s]*$/i.test(text);
  const isGeneralWho = /\b(who are you|what is this|which company|what do you do|are you ai|are you human)\b/i.test(lower);
  const isProjectInfo = /\b(price|cost|details|project|amenities|about vayu|what properties)\b/i.test(lower);
  const isOffTopic = /\b(weather|rain|temperature|joke|cricket|football|movie|song|recipe|bitcoin|crypto|stock|president|prime minister|news|score|time is it)\b/i.test(lower) ||
    /(मौसम|जोक|क्रिकेट|ಹವಾಮಾನ|ಜೋಕ್)/.test(text);
  const isUnclear = /^(uh+|um+|hmm+|huh|what|sorry|pardon|repeat|come again|\?+)[!.,?\s]*$/i.test(lower) ||
    /\b(not\s+sure|don'?t\s+know|no\s+idea|unsure|not\s+decided|haven'?t\s+decided|undecided|anything|anywhere|whatever|skip)\b/i.test(lower);
  return { isAudioCheck, isGreetingOnly, isGeneralWho, isProjectInfo, isOffTopic, isUnclear };
}

function extractSlots(rawText, options = {}) {
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();
  const lastAskedSlot = options.lastAskedSlot || null;
  const found = {};

  // Property type
  if (/\b(villa\s*plot|residential\s*plot|plot|plots|site)\b/i.test(lower) || /(ಪ್ಲಾಟ್|प्लॉट)/.test(text)) {
    found.propertyType = /villa\s*plot/i.test(lower) ? 'Villa Plot' : 'Residential Plot';
  } else if (/\b(villa|villas)\b/i.test(lower) || /(ವಿಲ್ಲಾ|विला)/.test(text)) {
    found.propertyType = 'Villa';
  } else if (/\b(apartment|apartments|flat|flats|2\s*bhk|3\s*bhk)\b/i.test(lower) || /(ಅಪಾರ್ಟ್‌ಮೆಂಟ್|अपार्टमेंट|फ्लैट)/.test(text)) {
    found.propertyType = 'Apartment';
  }

  // Location: 1) known locality list, 2) native script, 3) preposition phrase (supports multi-slot sentences with ANY locality), 4) free-text when answering location question
  const locMatch = lower.match(KNOWN_LOCALITIES_RE);
  if (locMatch) {
    found.location = formatLocationName(locMatch[1]);
  } else if (/(ದೇವನಹಳ್ಳಿ|ಬೆಂಗಳೂರು|ವೈಟ್‌ಫೀಲ್ಡ್|ವಿಮಾನ\s*ನಿಲ್ದಾಣ)/.test(text)) {
    found.location = text.match(/(ದೇವನಹಳ್ಳಿ|ಬೆಂಗಳೂರು|ವೈಟ್‌ಫೀಲ್ಡ್|ವಿಮಾನ\s*ನಿಲ್ದಾಣ)/)[1];
  } else if (/(देवनहल्ली|बेंगलुरु|एयरपोर्ट|व्हाइटफील्ड)/.test(text)) {
    found.location = text.match(/(देवनहल्ली|बेंगलुरु|एयरपोर्ट|व्हाइटफील्ड)/)[1];
  } else {
    const prepMatch = text.match(/(?:(?:change|update|move|switch)(?:\s+(?:my|the|it))?\s+(?:location|area)?\s*to|(?:location|area)\s*(?:is|to|:)|\b(?:in|near|at|around))\s+([A-Za-z][A-Za-z0-9\s.'-]{1,40}?)(?=\s*(?:[,.;?!]|\b(?:with|for|budget|around|about|under|upto|up\s*to|max|within|my|and|purpose|timeline|please|looking)\b|$))/i);
    if (prepMatch) {
      const candidate = cleanLocationCandidate(prepMatch[1]);
      if (candidate) found.location = candidate;
    } else if (lastAskedSlot === 'location') {
      const meta = isConversationalMetaInput(text);
      const hasOtherSlotHint = Boolean(found.propertyType) || /\b(lakh|lakhs|lac|lacs|crore|crores|cr|invest|investing|investment|personal\s*use|self[\s-]*use|month|months|week|weeks|year|years|immediately|asap)\b/i.test(lower);
      if (!meta.isAudioCheck && !meta.isGreetingOnly && !meta.isGeneralWho && !meta.isProjectInfo && !meta.isOffTopic && !meta.isUnclear && !hasOtherSlotHint) {
        const candidate = cleanLocationCandidate(text);
        if (candidate) found.location = candidate;
      }
    }
  }

  // Budget (only extract explicit number/range with currency unit — never invent!)
  const rangeMatch = lower.match(/(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?)\s*(?:to|-|ರಿಂದ|से)\s*(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?)\s*(lakh|lakhs|lac|lacs|crore|crores|cr|ಲಕ್ಷ|लाख)?/i);
  const singleMatch = lower.match(/(?:budget(?:\s*(?:is|of|around|to))?|around|about|approx|upto|up\s*to|under|max|बजट|ಬಜೆಟ್)?\s*(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?)\s*(lakh|lakhs|lac|lacs|crore|crores|cr|ಲಕ್ಷ|लाख)\b/i);
  if (rangeMatch && (rangeMatch[3] || /budget|ಬಜೆಟ್|बजट/i.test(lower))) {
    const unit = /cr|crore/i.test(rangeMatch[3] || '') ? 'Cr' : 'Lakhs';
    found.budget = `${rangeMatch[1]}-${rangeMatch[2]} ${unit}`;
  } else if (singleMatch) {
    const unit = /cr|crore/i.test(singleMatch[2] || '') ? 'Cr' : 'Lakhs';
    found.budget = `${singleMatch[1]} ${unit}`;
  }

  // Purpose
  if (/\b(invest|investing|investment|resale|appreciation)\b/i.test(lower) || /(ಹೂಡಿಕೆ|इन्वेस्ट|निवेश)/.test(text)) {
    found.purpose = 'Investment';
  } else if (/\b(personal\s*use|self[\s-]*use|own\s*use|living|stay|build\s*a?\s*home|family|end[\s-]*use)\b/i.test(lower) || /(ಸ್ವಂತ|ಮನೆ|रहने|खुद)/.test(text)) {
    found.purpose = 'Personal Use';
  }

  // Purchase timeline (never invent or assume a date; skip on off-topic/meta questions like "weather today?")
  const metaForTl = isConversationalMetaInput(text);
  if (!metaForTl.isOffTopic && !metaForTl.isGeneralWho && !metaForTl.isProjectInfo && !metaForTl.isAudioCheck) {
    const tlMatch = lower.match(/(?:(?:after|in|within)\s+)?(\d+)\s*(?:to|-)\s*(\d+)\s*(day|days|week|weeks|month|months|year|years)\b/i);
    const tlSingle = lower.match(/\b((?:after|in|within)\s+\d+\s*(?:day|days|week|weeks|month|months|year|years)|\d+\s*(?:day|days|week|weeks|month|months|year|years)|immediately|immediate|asap|right\s*now|today|tomorrow|this\s*week|next\s*week|this\s*month|next\s*month|this\s*year|next\s*year|next\s*quarter|later\s*this\s*year|couple\s*of\s*months|few\s*months|q[1-4])\b/i);
    const hiTlMatch = text.match(/((?:अगले|इस|एक|दो|तीन|चार|पाँच|पांच|\d+)\s+(?:दिनों|दिन|हफ्ते|हफ्ता|सप्ताह|महीनों|महीने|साल)(?:\s+(?:बाद|में|के\s*अंदर))?|\bकल\b|कल(?=[\s।,.?!]|$)|आज(?=[\s।,.?!]|$)|तुरंत|तत्काल|अभी)/);
    const knTlMatch = text.match(/((?:ಮುಂದಿನ|ಈ|ಒಂದು|ಎರಡು|ಮೂರು|ನಾಲ್ಕು|ಐದು|\d+)\s+(?:ದಿನಗಳಲ್ಲಿ|ದಿನಗಳ|ದಿನ|ವಾರದಲ್ಲಿ|ವಾರ|ತಿಂಗಳಲ್ಲಿ|ತಿಂಗಳು|ವರ್ಷ)(?:\s+(?:ನಂತರ|ಒಳಗೆ))?|ನಾಳೆ|ಇಂದು|ತಕ್ಷಣ)/);

    if (tlMatch) {
      found.timeline = `${tlMatch[1]}-${tlMatch[2]} ${tlMatch[3]}`;
    } else if (tlSingle) {
      found.timeline = tlSingle[1].replace(/\s+/g, ' ').trim();
    } else if (hiTlMatch) {
      found.timeline = hiTlMatch[1].trim();
    } else if (knTlMatch) {
      found.timeline = knTlMatch[1].trim();
    } else if (lastAskedSlot === 'timeline') {
      const isUndecided = /\b(haven'?t\s*decided|not\s*decided|undecided|not\s*sure|don'?t\s*know|no\s*idea|not\s*fixed|still\s*thinking)\b/i.test(lower) ||
        /(तय\s*नहीं|पता\s*नहीं|ನಿರ್ಧರಿಸಿಲ್ಲ|ಗೊತ್ತಿಲ್ಲ)/.test(text);
      if (isUndecided) {
        found.timeline = 'Not decided';
      }
    }
  }

  return found;
}

const SLOT_ORDER = ['propertyType', 'location', 'budget', 'purpose', 'timeline', 'siteVisit'];

const SLOT_LABELS = {
  propertyType: 'property type',
  location: 'location',
  budget: 'budget',
  purpose: 'purpose',
  timeline: 'timeline'
};

function buildContextualAck(lang, extractedNow, updatedKeys, allSlots) {
  const keys = Object.keys(extractedNow);
  if (keys.length === 0) return '';

  if (lang === 'hi-IN') {
    if (updatedKeys.length > 0) {
      const parts = updatedKeys.map(k => `${SLOT_LABELS[k] || k}: ${extractedNow[k]}`);
      return `समझ गई, मैंने आपका ${parts.join(', ')} अपडेट कर दिया है।`;
    }
    const parts = [];
    if (extractedNow.propertyType) parts.push(extractedNow.propertyType);
    if (extractedNow.location) parts.push(`${extractedNow.location} में`);
    if (extractedNow.budget) parts.push(`${extractedNow.budget} बजट`);
    if (extractedNow.purpose) parts.push(extractedNow.purpose);
    if (extractedNow.timeline) parts.push(extractedNow.timeline);
    return parts.length ? `बढ़िया! मैंने नोट किया: ${parts.join(', ')}.` : '';
  }

  if (lang === 'kn-IN') {
    if (updatedKeys.length > 0) {
      const parts = updatedKeys.map(k => `${SLOT_LABELS[k] || k}: ${extractedNow[k]}`);
      return `ಸರಿ, ನಾನು ನಿಮ್ಮ ${parts.join(', ')} ಅಪ್‌ಡೇಟ್ ಮಾಡಿದ್ದೇನೆ.`;
    }
    const parts = [];
    if (extractedNow.propertyType) parts.push(extractedNow.propertyType);
    if (extractedNow.location) parts.push(`${extractedNow.location} ನಲ್ಲಿ`);
    if (extractedNow.budget) parts.push(`${extractedNow.budget} ಬಜೆಟ್`);
    if (extractedNow.purpose) parts.push(extractedNow.purpose);
    if (extractedNow.timeline) parts.push(extractedNow.timeline);
    return parts.length ? `ಉತ್ತಮ! ನಾನು ನೋಟ್ ಮಾಡಿದ್ದೇನೆ: ${parts.join(', ')}.` : '';
  }

  // English (en-IN)
  if (updatedKeys.length > 0) {
    const k = updatedKeys[0];
    if (updatedKeys.length === 1) {
      return `Got it, I've updated your ${SLOT_LABELS[k] || k} to ${extractedNow[k]}.`;
    }
    const summary = updatedKeys.map(key => `${SLOT_LABELS[key] || key} to ${extractedNow[key]}`).join(', ');
    return `Got it, I've updated your ${summary}.`;
  }

  // Natural summary when propertyType + location (and optionally budget/purpose) are known
  if (extractedNow.location && allSlots.propertyType && !extractedNow.timeline) {
    const article = /^[aeiou]/i.test(allSlots.propertyType) ? 'an' : 'a';
    let sentence = `Great! You're looking for ${article} ${allSlots.propertyType} in ${allSlots.location}`;
    if (extractedNow.budget) sentence += ` with a budget of ${extractedNow.budget}`;
    if (extractedNow.purpose) sentence += ` for ${extractedNow.purpose}`;
    return `${sentence}.`;
  }

  if (keys.length === 1) {
    const k = keys[0];
    if (k === 'propertyType') return 'Certainly.';
    if (k === 'location') return `Noted, ${extractedNow.location}.`;
    if (k === 'budget') return 'Understood.';
    if (k === 'purpose') return 'Great.';
    if (k === 'timeline') return extractedNow.timeline === 'Not decided' ? 'No problem, we can figure out the timeline later.' : `Got it, noted your timeline as ${extractedNow.timeline}.`;
  }

  const parts = [];
  if (extractedNow.propertyType) parts.push(extractedNow.propertyType);
  if (extractedNow.location) parts.push(`in ${extractedNow.location}`);
  if (extractedNow.budget) parts.push(`budget ${extractedNow.budget}`);
  if (extractedNow.purpose) parts.push(`for ${extractedNow.purpose}`);
  if (extractedNow.timeline) parts.push(`timeline ${extractedNow.timeline}`);
  return parts.length ? `Great! I've noted: ${parts.join(', ')}.` : '';
}

function evaluateContextualTurn(rawText, state = {}, lang = 'en-IN') {
  const safeLang = TEMPLATES[lang] ? lang : 'en-IN';
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();

  const prevSlots = { ...(state.slots || {}) };
  const slots = { ...prevSlots };
  let offTopicCount = Number(state.offTopicCount || 0);
  const awaitingSiteVisit = Boolean(state.awaitingSiteVisit);
  const lastAskedSlot = state.lastAskedSlot || null;
  const hasActiveContext = Object.keys(prevSlots).length > 0 || Boolean(lastAskedSlot) || awaitingSiteVisit;

  // 0. Empty / silent input
  if (!text) {
    return {
      intent: 'EMPTY',
      botReply: t(safeLang, 'empty'),
      endCall: false,
      slots,
      offTopicCount,
      awaitingSiteVisit,
      lastAskedSlot,
      extractedNow: {}
    };
  }

  // 1. Explicit opt-out / STOP
  if (/\b(stop|not interested|don't call|do not call|remove my number|unsubscribe)\b/i.test(lower) ||
      /(ಬೇಡ|ಆಸಕ್ತಿ ಇಲ್ಲ|ಕಾಲ್ ಮಾಡಬೇಡಿ|रुचि नहीं|नहीं चाहिए|कॉल मत)/.test(text)) {
    return {
      intent: 'OPT_OUT',
      botReply: t(safeLang, 'opt_out'),
      endCall: true,
      slots,
      offTopicCount: 0,
      awaitingSiteVisit: false,
      lastAskedSlot: null,
      extractedNow: {}
    };
  }

  // 2. Polite end / goodbye
  if (/^(bye|goodbye|see you|that's all|nothing else|no thanks|thank you[,!\s]*bye)\b/i.test(lower) ||
      /(अलविदा|धन्यवाद.*बाय|ಧನ್ಯವಾದ.*ಬೈ)/.test(text)) {
    return {
      intent: 'GOODBYE',
      botReply: t(safeLang, 'goodbye'),
      endCall: true,
      slots,
      offTopicCount: 0,
      awaitingSiteVisit: false,
      lastAskedSlot: null,
      extractedNow: {}
    };
  }

  // 3. Site visit answer when waiting for it
  if (awaitingSiteVisit) {
    if (/\b(yes|sure|ok|okay|works|confirm|sunday|saturday|weekend|tomorrow)\b/i.test(lower) ||
        /(ಹೌದು|ಸರಿ|हाँ|ठीक|रविवार|शनिवार)/.test(text)) {
      slots.siteVisit = 'Requested / Confirmed';
      return {
        intent: 'SITE_VISIT_CONFIRMED',
        botReply: t(safeLang, 'visit_confirmed'),
        endCall: true,
        slots,
        offTopicCount: 0,
        awaitingSiteVisit: false,
        lastAskedSlot: null,
        extractedNow: { siteVisit: slots.siteVisit }
      };
    }
    if (/\b(no|later|busy|not now|next week|maybe)\b/i.test(lower) || /(ಇಲ್ಲ|ನಂತರ|नहीं|बाद में)/.test(text)) {
      slots.siteVisit = 'Later / Follow-up';
      return {
        intent: 'SITE_VISIT_LATER',
        botReply: t(safeLang, 'visit_later'),
        endCall: true,
        slots,
        offTopicCount: 0,
        awaitingSiteVisit: false,
        lastAskedSlot: null,
        extractedNow: { siteVisit: slots.siteVisit }
      };
    }
  }

  // 4. Extract all slots present in the message (multi-slot + context-aware)
  const extractedNow = extractSlots(text, { lastAskedSlot });
  const extractedKeys = Object.keys(extractedNow);
  const updatedKeys = [];
  for (const [k, v] of Object.entries(extractedNow)) {
    if (prevSlots[k] !== undefined && prevSlots[k] !== v) {
      updatedKeys.push(k);
    }
    slots[k] = v;
  }

  const meta = isConversationalMetaInput(text);

  // 5. Audio check / greeting
  if (extractedKeys.length === 0 && meta.isAudioCheck) {
    const resumeSlot = lastAskedSlot || (hasActiveContext ? SLOT_ORDER.find(k => !slots[k]) : null);
    const reply = hasActiveContext && resumeSlot
      ? `${t(safeLang, 'greeting_ongoing')} ${t(safeLang, `ask_${resumeSlot}`)}`
      : t(safeLang, 'greeting_audio');
    return {
      intent: 'AUDIO_CHECK',
      botReply: reply,
      endCall: false,
      slots,
      offTopicCount: 0,
      awaitingSiteVisit,
      lastAskedSlot: resumeSlot || lastAskedSlot,
      extractedNow: {}
    };
  }
  if (extractedKeys.length === 0 && meta.isGreetingOnly) {
    const resumeSlot = lastAskedSlot || (hasActiveContext ? SLOT_ORDER.find(k => !slots[k]) : null);
    if (hasActiveContext && resumeSlot) {
      return {
        intent: 'GREETING_MID_CONVERSATION',
        botReply: `${t(safeLang, 'greeting_ongoing')} ${t(safeLang, `ask_${resumeSlot}`)}`,
        endCall: false,
        slots,
        offTopicCount: 0,
        awaitingSiteVisit,
        lastAskedSlot: resumeSlot,
        extractedNow: {}
      };
    }
    return {
      intent: 'GREETING',
      botReply: t(safeLang, 'greeting'),
      endCall: false,
      slots,
      offTopicCount: 0,
      awaitingSiteVisit,
      lastAskedSlot: null,
      extractedNow: {}
    };
  }

  // 6. General assistant / company / project questions
  if (extractedKeys.length === 0 && meta.isGeneralWho) {
    return {
      intent: 'GENERAL_INFO',
      botReply: t(safeLang, 'general_who'),
      endCall: false,
      slots,
      offTopicCount: 0,
      awaitingSiteVisit,
      lastAskedSlot: hasActiveContext ? lastAskedSlot : 'propertyType',
      extractedNow: {}
    };
  }
  if (extractedKeys.length === 0 && meta.isProjectInfo) {
    return {
      intent: 'PROJECT_INFO',
      botReply: t(safeLang, 'general_project'),
      endCall: false,
      slots,
      offTopicCount: 0,
      awaitingSiteVisit,
      lastAskedSlot: hasActiveContext ? lastAskedSlot : 'purpose',
      extractedNow: {}
    };
  }

  // 7. Off-topic / unrelated questions
  if (extractedKeys.length === 0 && meta.isOffTopic) {
    offTopicCount++;
    if (offTopicCount >= 2) {
      return {
        intent: 'OFF_TOPIC_HANDOFF',
        botReply: t(safeLang, 'off_topic_handoff'),
        endCall: true,
        slots,
        offTopicCount,
        awaitingSiteVisit: false,
        lastAskedSlot: null,
        extractedNow: {}
      };
    }
    return {
      intent: 'OFF_TOPIC',
      botReply: t(safeLang, 'off_topic'),
      endCall: false,
      slots,
      offTopicCount,
      awaitingSiteVisit,
      lastAskedSlot: hasActiveContext ? lastAskedSlot : 'propertyType',
      extractedNow: {}
    };
  }

  // 8. If any slot was captured/updated, acknowledge contextually and ask ONLY the next missing slot
  const nextMissing = SLOT_ORDER.find(k => !slots[k]);
  if (extractedKeys.length > 0 && nextMissing === 'siteVisit') {
    const ack = buildContextualAck(safeLang, extractedNow, updatedKeys, slots);
    return {
      intent: updatedKeys.length > 0 ? 'SLOT_UPDATED' : 'QUALIFICATION_FOLLOWUP',
      botReply: `${ack} ${t(safeLang, 'ask_siteVisit')}`.trim(),
      endCall: false,
      slots,
      offTopicCount: 0,
      awaitingSiteVisit: true,
      lastAskedSlot: 'siteVisit',
      extractedNow
    };
  }
  if (extractedKeys.length > 0 && nextMissing) {
    const ack = buildContextualAck(safeLang, extractedNow, updatedKeys, slots);
    return {
      intent: updatedKeys.length > 0 ? 'SLOT_UPDATED' : 'SLOT_CAPTURED',
      botReply: `${ack} ${t(safeLang, `ask_${nextMissing}`)}`.trim(),
      endCall: false,
      slots,
      offTopicCount: 0,
      awaitingSiteVisit: false,
      lastAskedSlot: nextMissing,
      extractedNow
    };
  }

  // Unrecognized conversational input without slots -> contextual clarify (NEVER restart with greeting!)
  if (hasActiveContext && nextMissing) {
    const resumeSlot = lastAskedSlot && !slots[lastAskedSlot] ? lastAskedSlot : nextMissing;
    return {
      intent: 'CLARIFY',
      botReply: `${t(safeLang, 'clarify_ongoing')} ${t(safeLang, `ask_${resumeSlot}`)}`,
      endCall: false,
      slots,
      offTopicCount,
      awaitingSiteVisit: resumeSlot === 'siteVisit',
      lastAskedSlot: resumeSlot,
      extractedNow: {}
    };
  }

  return {
    intent: 'CLARIFY',
    botReply: t(safeLang, 'clarify_start'),
    endCall: false,
    slots,
    offTopicCount,
    awaitingSiteVisit,
    lastAskedSlot: 'propertyType',
    extractedNow: {}
  };
}

module.exports = {
  evaluateContextualTurn,
  extractSlots,
  SLOT_ORDER,
  TEMPLATES
};
