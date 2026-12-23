// Vayu Infra Multilingual Qualification Dialog Engine
// Compliant with BRULE-QUAL-001 to BRULE-QUAL-007, BRULE-COMP-002, and ADR-007

const RESPONSES = {
  'en-IN': {
    optout: "Understood. I have noted that you are not looking for property at this moment. We will not disturb you further. Thank you and have a wonderful day!",
    wrong_type_apartment: "Our current flagship project is an exclusive gated villa plot development near the International Airport. Are you open to considering a villa plot with 40+ luxury amenities as an investment?",
    wrong_location: "I see! Currently, Vayu Infra's premium Aerotropolis project is located right next to the Bangalore International Airport in the high-growth North corridor. Would you consider an investment plot in this fast-appreciating zone?",
    low_budget: "Understood. Due to the rapid infrastructure growth near the Airport, our approved villa plots start around 50 to 60 Lakhs. Would you be open to reviewing our flexible installment payment plans?",
    visit_declined: "No worries at all! If Sunday 11 AM doesn't suit your schedule, would Saturday or next weekend work better for you and your family?",
    clarify_1: "I didn't quite catch that. Could you please specify if you are looking for an investment or residential use?",
    clarify_2: "I apologize for any audio difficulty. Let me have our senior relationship manager reach out to you directly at your convenience. Thank you for your time!",
    off_topic_1: "I am specifically here to share details regarding Vayu Infra's luxury villa plots near Bangalore Airport. Are you currently exploring a property investment or self-use plot?",
    off_topic_2: "I apologize, as an automated qualification assistant for Vayu Infra, I can only assist with our Bangalore Airport villa plots. Let me create an urgent callback task for our senior relationship manager to speak with you directly. Thank you!",
    budget_confirm: "Great choice! Our gated community plots start around 50 to 60 Lakhs with 40 plus luxury amenities and clear approvals. Does this budget range align with what you have in mind?",
    timeline_ask: "Wonderful! How soon are you planning to finalize your property purchase?",
    visit_offer: "Understood. The best way to experience our Aerotropolis project is to see it in person. Would you be interested in visiting the project site this Sunday around 11:00 AM?",
    visit_confirmed: "Excellent! I have scheduled your site visit for this Sunday at 11:00 AM. Our relationship manager will connect with you and share the location pin and project brochure on WhatsApp. Thank you for choosing Vayu Infra!"
  },
  'kn-IN': {
    optout: "ಖಂಡಿತ, ನಿಮ್ಮ ನಿರ್ಧಾರವನ್ನು ಗೌರವಿಸುತ್ತೇವೆ. ನಿಮ್ಮ ಸಂಖ್ಯೆಯನ್ನು ನಮ್ಮ ಪಟ್ಟಿಯಿಂದ ತೆಗೆದುಹಾಕುತ್ತೇವೆ. ಧನ್ಯವಾದಗಳು!",
    wrong_type_apartment: "ಪ್ರಸ್ತುತ ನಮ್ಮ ಯೋಜನೆ ಬೆಂಗಳೂರು ಅಂತರರಾಷ್ಟ್ರೀಯ ವಿಮಾನ ನಿಲ್ದಾಣದ ಬಳಿಯಿರುವ ಪ್ರೀಮಿಯಂ ವಿಲ್ಲಾ ಪ್ಲಾಟ್‌ಗಳಾಗಿದೆ. ಹೂಡಿಕೆಯ ದೃಷ್ಟಿಯಿಂದ 40ಕ್ಕೂ ಹೆಚ್ಚು ಸೌಲಭ್ಯಗಳಿರುವ ವಿಲ್ಲಾ ಪ್ಲಾಟ್ ನೋಡಲು ನೀವು ಆಸಕ್ತಿ ಹೊಂದಿದ್ದೀರಾ?",
    wrong_location: "ಅರ್ಥವಾಯಿತು. ಆದರೆ ನಮ್ಮ ವಾಯು ಏರೋಟ್ರೋಪೊಲಿಸ್ ಯೋಜನೆ ಬೆಂಗಳೂರು ಅಂತರರಾಷ್ಟ್ರೀಯ ವಿಮಾನ ನಿಲ್ದಾಣದ ಸಮೀಪದ ಅತಿ ಹೆಚ್ಚು ಬೆಳವಣಿಗೆಯಾಗುತ್ತಿರುವ ಉತ್ತರ ಬೆಂಗಳೂರಿನಲ್ಲಿದೆ. ಇಲ್ಲಿ ಹೂಡಿಕೆ ಮಾಡಲು ನೀವು ಪರಿಗಣಿಸುತ್ತೀರಾ?",
    low_budget: "ತಿಳಿಯಿತು. ವಿಮಾನ ನಿಲ್ದಾಣದ ಬಳಿಯ ಉತ್ತಮ ಬೆಳವಣಿಗೆಯಿಂದಾಗಿ ನಮ್ಮ ಅಪ್ರೂವ್ಡ್ ಪ್ಲಾಟ್‌ಗಳು 50 ರಿಂದ 60 ಲಕ್ಷದಿಂದ ಪ್ರಾರಂಭವಾಗುತ್ತವೆ. ನಮ್ಮ ಸುಲಭ ಕಂತುಗಳ ಪಾವತಿ ಯೋಜನೆಯನ್ನು ಪರಿಶೀಲಿಸಲು ನೀವು ಸಿದ್ಧರಿದ್ದೀರಾ?",
    visit_declined: "ತೊಂದರೆಯಿಲ್ಲ! ಭಾನುವಾರ ಬೆಳಗ್ಗೆ 11 ಗಂಟೆ ನಿಮಗೆ ಅನುಕೂಲವಾಗದಿದ್ದರೆ, ಶನಿವಾರ ಅಥವಾ ಮುಂದಿನ ವಾರಾಂತ್ಯದಲ್ಲಿ ನಿಮಗೆ ಮತ್ತು ನಿಮ್ಮ ಕುಟುಂಬಕ್ಕೆ ಸಮಯ ಹೊಂದುತ್ತದೆಯೇ?",
    clarify_1: "ಕ್ಷಮಿಸಿ, ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ನೀವು ಹೂಡಿಕೆಗಾಗಿ ನೋಡುತ್ತಿದ್ದೀರಾ ಅಥವಾ ಮನೆ ನಿರ್ಮಾಣಕ್ಕಾಗಿಯೇ?",
    clarify_2: "ಕ್ಷಮಿಸಿ, ಧ್ವನಿ ಸ್ಪಷ್ಟವಾಗಿಲ್ಲ. ನಮ್ಮ ಹಿರಿಯ ಮ್ಯಾನೇಜರ್ ನಿಮಗೆ ನೇರವಾಗಿ ಕರೆ ಮಾಡಿ ವಿವರ ನೀಡುತ್ತಾರೆ. ನಿಮ್ಮ ಸಮಯಕ್ಕೆ ಧನ್ಯವಾದಗಳು!",
    off_topic_1: "ನಾನು ಬೆಂಗಳೂರು ವಿಮಾನ ನಿಲ್ದಾಣದ ಬಳಿಯ ವಾಯು ಇನ್‌ಫ್ರಾ ವಿಲ್ಲಾ ಪ್ಲಾಟ್‌ಗಳ ಬಗ್ಗೆ ಮಾಹಿತಿ ನೀಡಲು ಕರೆ ಮಾಡಿದ್ದೇನೆ. ನೀವು ಇಲ್ಲಿ ಹೂಡಿಕೆ ಮಾಡಲು ಅಥವಾ ಮನೆ ನಿರ್ಮಿಸಲು ನೋಡುತ್ತಿದ್ದೀರಾ?",
    off_topic_2: "ಕ್ಷಮಿಸಿ, ನಾನು ವಾಯು ಇನ್‌ಫ್ರಾ ಯೋಜನೆಯ ಮಾಹಿತಿಗಾಗಿ ಮಾತ್ರ ಉತ್ತರಿಸಬಲ್ಲೆ. ಹೆಚ್ಚಿನ ವಿವರಗಳಿಗೆ ನಮ್ಮ ಹಿರಿಯ ಮ್ಯಾನೇಜರ್ ನಿಮಗೆ ಕರೆ ಮಾಡಲು ಟಾಸ್ಕ್ ರಚಿಸುತ್ತೇನೆ. ಧನ್ಯವಾದಗಳು!",
    budget_confirm: "ತುಂಬಾ ಸಂತೋಷ! ನಮ್ಮ ಗೇಟೆಡ್ ಕಮ್ಯುನಿಟಿ ಪ್ಲಾಟ್‌ಗಳು 50 ರಿಂದ 60 ಲಕ್ಷದ ಬಜೆಟ್‌ನಲ್ಲಿ ಲಭ್ಯವಿವೆ, ಜೊತೆಗೆ 40ಕ್ಕೂ ಹೆಚ್ಚು ಸೌಲಭ್ಯಗಳಿವೆ. ಈ ಬಜೆಟ್ ನಿಮಗೆ ಸರಿಹೊಂದುತ್ತದೆಯೇ?",
    timeline_ask: "ಉತ್ತಮ. ನೀವು ಯಾವಾಗ ಖರೀದಿಸಲು ಯೋಜಿಸುತ್ತಿದ್ದೀರಿ?",
    visit_offer: "ಖಂಡಿತ. ನಮ್ಮ ಏರೋಟ್ರೋಪೊಲಿಸ್ ಯೋಜನೆಯನ್ನು ನೇರವಾಗಿ ನೋಡಲು, ಈ ಭಾನುವಾರ ಬೆಳಗ್ಗೆ 11 ಗಂಟೆಗೆ ಸೈಟ್ ಭೇಟಿಗೆ ಬರಲು ನಿಮಗೆ ಸಾಧ್ಯವೇ?",
    visit_confirmed: "ಧನ್ಯವಾದಗಳು! ನಿಮ್ಮ ಸೈಟ್ ವಿಸಿಟ್ ಭಾನುವಾರ ಬೆಳಗ್ಗೆ 11 ಗಂಟೆಗೆ ನಿಗದಿಯಾಗಿದೆ. ನಮ್ಮ ಸಿಆರ್‌ಎಂ ಮ್ಯಾನೇಜರ್ ಲೊಕೇಶನ್ ಪಿನ್ ಮತ್ತು ಬ್ರೋಷರ್ ಅನ್ನು ವಾಟ್ಸಾಪ್‌ನಲ್ಲಿ ಕಳುಹಿಸುತ್ತಾರೆ. ವಾಯು ಇನ್‌ಫ್ರಾಗೆ ಧನ್ಯವಾದಗಳು!"
  },
  'hi-IN': {
    optout: "बिल्कुल ठीक है, मैं समझ गया। हम आपका नंबर लिस्ट से हटा देते हैं और आगे आपको परेशान नहीं करेंगे। आपका धन्यवाद!",
    wrong_type_apartment: "वर्तमान में हमारा प्रोजेक्ट बेंगलुरु एयरपोर्ट के पास एक्सक्लूसिव विला प्लॉट्स का है। क्या आप 40+ लग्जरी सुविधाओं वाले विला प्लॉट में इन्वेस्टमेंट के लिए विचार कर सकते हैं?",
    wrong_location: "जी समझ गया। वर्तमान में वायु इंफ्रा का प्रोजेक्ट बेंगलुरु इंटरनेशनल एयरपोर्ट के पास नॉर्थ बेंगलुरु के प्राइम ग्रोथ कॉरिडोर में है। क्या आप इस हाई-एप्रिसिएशन एरिया में इन्वेस्टमेंट के लिए तैयार हैं?",
    low_budget: "समझ गया। एयरपोर्ट के पास तेजी से बढ़ते एरिया के कारण हमारे अप्रूव्ड प्लॉट्स 50 से 60 लाख से शुरू होते हैं। क्या आप हमारे आसान किस्तों वाले पेमेंट प्लान को देखना चाहेंगे?",
    visit_declined: "कोई बात नहीं! अगर इस रविवार सुबह 11 बजे समय नहीं बन पा रहा है, तो क्या शनिवार या अगले वीकेंड का समय आपके और परिवार के लिए ठीक रहेगा?",
    clarify_1: "माफ कीजियेगा, आवाज साफ नहीं आई। क्या आप इन्वेस्टमेंट के लिए देख रहे हैं या रहने के लिए घर बनाने के लिए?",
    clarify_2: "क्षमा करें, नेटवर्क में दिक्कत के कारण ठीक से सुन नहीं पा रही हूँ। मैं हमारे सीनियर मैनेजर से आपको कॉल करवाती हूँ। धन्यवाद!",
    off_topic_1: "मैं बेंगलुरु एयरपोर्ट के पास वायु इंफ्रा के लग्जरी विला प्लॉट्स के बारे में जानकारी देने के लिए कॉल कर रही हूँ। क्या आप यहाँ इन्वेस्टमेंट या रहने के लिए प्लॉट देख रहे हैं?",
    off_topic_2: "माफ कीजियेगा, मैं सिर्फ वायु इंफ्रा प्लॉट्स की जानकारी के लिए अधिकृत हूँ। आपकी विशेष जानकारी के लिए मैं हमारे सीनियर मैनेजर से आपकी बात करवाती हूँ। धन्यवाद!",
    budget_confirm: "बहुत बढ़िया! हमारे गेटेड कम्युनिटी प्लॉट्स 50 से 60 लाख के बजट में 40 से ज्यादा लग्जरी सुविधाओं के साथ उपलब्ध हैं। क्या यह बजट आपके लिए उपयुक्त है?",
    timeline_ask: "शानदार! आप कब तक प्रॉपर्टी फाइनल करने की योजना बना रहे हैं?",
    visit_offer: "समझ गई। हमारे एयरोट्रोपोलिस प्रोजेक्ट को साक्षात देखने के लिए क्या आप इस रविवार सुबह 11:00 बजे साइट विजिट के लिए आ सकते हैं?",
    visit_confirmed: "बहुत खूब! आपकी साइट विजिट इस रविवार सुबह 11 बजे के लिए शेड्यूल कर दी गई है। हमारे रिलेशनशिप मैनेजर आपको लोकेशन पिन और प्रोजेक्ट ब्रोशर व्हाट्सएप पर भेज देंगे। वायु इंफ्रा से जुड़ने के लिए धन्यवाद!"
  },
  'te-IN': {
    optout: "సరేనండి, అర్థమైంది. మీ నంబర్‌ను మేము అప్‌డేట్ చేస్తాము, ఇకపై ఎటువంటి కాల్స్ రావు. ధన్యవాదాలు!",
    wrong_type_apartment: "ప్రస్తుతం మా ప్రాజెక్ట్ బెంగళూరు ఎయిర్‌పోర్ట్ వద్ద లగ్జరీ విల్లా ప్లాట్లు. ఇన్వెస్ట్‌మెంట్ కోసం 40+ లగ్జరీ సదుపాయాలు ఉన్న విల్లా ప్లాట్ పరిశీలించడానికి మీరు ఆసక్తిగా ఉన్నారా?",
    wrong_location: "అర్థమైంది. ప్రస్తుతం వాయు ఇన్‌ఫ్రా ప్రాజెక్ట్ బెంగళూరు విమానాశ్రయం సమీపంలోని నార్త్ బెంగళూరు హై-గ్రోత్ జోన్‌లో ఉంది. ఈ హై-అప్రిసియేషన్ ఏరియాలో ఇన్వెస్ట్‌మెంట్ పరిశీలిస్తారా?",
    low_budget: "అర్థమైంది. ఎయిర్‌పోర్ట్ దగ్గర మంచి డిమాండ్ ఉన్నందున మా అప్రూవ్డ్ ప్లాట్లు 50 నుండి 60 లక్షల నుండి ప్రారంభమవుతాయి. మా సులభ వాయిదాల పద్ధతిని పరిశీలించడానికి మీరు సిద్ధంగా ఉన్నారా?",
    visit_declined: "ఫరవాలేదండి! ఆదివారం ఉదయం 11 గంటలకు కుదరకపోతే, శనివారం లేదా వచ్చే వారాంతం మీకు మరియు మీ కుటుంబానికి వీలవుతుందా?",
    clarify_1: "క్షమించండి, మీ మాట స్పష్టంగా వినిపించలేదు. మీరు ఇన్వెస్ట్‌మెంట్ కోసమా లేక ఇల్లు కట్టుకోవడానికా?",
    clarify_2: "క్షమించండి, ఆడియో సరిగ్గా రాలేదు. మా సీనియర్ రిలేషన్‌షిప్ మేనేజర్‌తో మీకు డైరెక్ట్‌గా కాల్ చేయిస్తాను. ధన్యవాదాలు!",
    off_topic_1: "నేను బెంగళూరు ఎయిర్‌പോర్ట్ వద్ద వాయు ఇన్‌ఫ్రా విల్లా ప్లాట్ల వివరాల కోసం కాల్ చేస్తున్నాను. మీరు ఇక్కడ ఇన్వెస్ట్‌మెంట్ కోసం చూస్తున్నారా లేక ఇల్లు కట్టుకోవడానికా?",
    off_topic_2: "క్షమించండి, నేను వాయు ఇన్‌ఫ్రా ప్రాజెక్ట్ వివరాలు మాత్రమే చెప్పగలను. మీతో మాట్లాడటానికి మా సీనియర్ మేనేజర్‌కు కాల్ బ్యాక్ టాస్క్ పంపిస్తాను. ధన్యవాదాలు!",
    budget_confirm: "చాలా మంచిది! మా గేటెడ్ కమ్యూనిటీ ప్లాట్లు 50 నుండి 60 లక్షల బడ్జెట్‌లో 40కి పైగా లగ్జరీ సదుపాయాలతో అందుబాటులో ఉన్నాయి. ఈ బడ్జెట్ మీకు సరిపోతుందా?",
    timeline_ask: "మంచిది! మీరు ఎప్పుడు ప్రాపర్టీని ఫైనలైజ్ చేయాలనుకుంటున్నారు?",
    visit_offer: "ఖచ్చితంగా. మా ఏరోట్రోపోలిస్ ప్రాజెక్ట్‌ను స్వయంగా చూడటానికి ఈ ఆదివారం ఉదయం 11:00 గంటలకు సైట్ విజిట్‌కి మీరు రాగలరా?",
    visit_confirmed: "చాలా సంతోషం! మీ సైట్ విజిట్ ఆదివారం ఉదయం 11 గంటలకు షెడ్యూల్ చేయబడింది. మా CRM మేనేజర్ లొకేషన్ పిన్ మరియు బ్రోచర్ వాట్సాప్‌లో పంపిస్తారు. వాయు ಇన్‌ఫ్రాని సంప్రదించినందుకు ధన్యవాదాలు!"
  },
  'ta-IN': {
    optout: "நிச்சயமாக, உங்கள் முடிவை மதிக்கிறோம். இனிமேல் உங்களுக்கு அழைப்புகள் வராது. மிக்க நன்றி!",
    wrong_type_apartment: "தற்போது எங்களின் பிரதான திட்டம் பெங்களூரு விமான நிலையம் அருகிலுள்ள சொகுசு வில்லா ப்ளாட்டுகள். முதலீட்டிற்காக 40+ வசதிகள் கொண்ட வில்லா ப்ளாட்டை நீங்கள் பரிசீலிக்க தயாரா?",
    wrong_location: "புரிகிறது. எங்கள் வாயு இன்ஃப்ரா திட்டம் பெங்களூரு விமான நிலையம் அருகிலுள்ள அதிக வளர்ச்சி பெறும் பகுதியில் உள்ளது. இந்த பகுதியில் நிலத்தில் முதலீடு செய்ய விருப்பமா?",
    low_budget: "புரிகிறது. விமான நிலைய வளர்ச்சியின் காரணமாக எங்கள் அப்ரூவ்ட் ப்ளாட்டுகள் 50 முதல் 60 லட்சத்தில் இருந்து தொடங்குகின்றன. எங்களின் தவணை முறை திட்டத்தை நீங்கள் பார்க்க விரும்புகிறீர்களா?",
    visit_declined: "பரவாயில்லை! ஞாயிறு காலை 11 மணி நேரம் அமையாவிட்டால், சனிக்கிழமை அல்லது அடுத்த வார இறுதியில் நீங்கள் வர முடியுமா?",
    clarify_1: "மன்னிக்கவும், சரியாக கேட்கவில்லை. நீங்கள் முதலீட்டிற்காக பார்க்கிறீர்களா அல்லது வீடு கட்டவா?",
    clarify_2: "மன்னிக்கவும், ஆடியோ தெளிவாக இல்லை. எங்கள் மேலாளரை உங்களுக்கு நேரடியாக அழைக்க வைக்கிறேன். நன்றி!",
    off_topic_1: "நான் பெங்களூரு விமான நிலையம் அருகிலுள்ள வாயு இன்ஃப்ரா வில்லா ப்ளாட்டுகள் குறித்த தகவலுக்காக அழைக்கிறேன். நீங்கள் முதலீட்டிற்காக பார்க்கிறீர்களா அல்லது வீடு கட்டவா?",
    off_topic_2: "மன்னிக்கவும், வாயு இன்ஃப்ரா திட்ட தகவல்களை மட்டுமே என்னால் வழங்க முடியும். எங்கள் மேலாளருக்கு உடனடி அழைப்பு தகவலை அனுப்புகிறேன். நன்றி!",
    budget_confirm: "மிகவும் சிறப்பு! எங்கள் கேடட் கம்யூனிட்டி ப்ளாட்டுகள் 50 முதல் 60 லட்சம் பட்ஜெட்டில் 40-க்கும் மேற்பட்ட சொகுசு வசதிகளுடன் உள்ளன. இந்த பட்ஜெட் உங்களுக்குப் பொருத்தமாக இருக்குமா?",
    timeline_ask: "அருமை! நீங்கள் எப்போது இறுதி செய்ய திட்டமிட்டுள்ளீர்கள்?",
    visit_offer: "நிச்சயமாக. எங்கள் ஏரோட்ரோபோலிஸ் திட்டத்தை நேரில் பார்க்க, இந்த ஞாயிற்றுக்கிழமை காலை 11:00 மணிக்கு சைட் விசிட் வர முடியுமா?",
    visit_confirmed: "மிக்க மகிழ்ச்சி! இந்த ஞாயிறு காலை 11 மணிக்கு உங்கள் சைட் விசிட் பதிவு செய்யப்பட்டுள்ளது. எங்கள் மேலாளர் லொகேஷன் மற்றும் பிரசுரத்தை வாட்ஸ்அப்பில் அனுப்புவார். வாயு இன்ஃப்ராவைத் தொடர்பு கொண்டதற்கு நன்றி!"
  }
};

function getTemplate(lang, key) {
  const table = RESPONSES[lang] || RESPONSES['en-IN'];
  return table[key] || RESPONSES['en-IN'][key];
}

// Evaluate user speech input at current stage
function evaluateTurn(input, currentStage, state, lang) {
  const text = (input || '').toLowerCase().trim();
  const res = {
    valid: false,
    reason: '',
    botReply: '',
    nextStage: currentStage,
    attributes: { ...state.attributes },
    endCall: false,
    clarifyAttempts: state.clarifyAttempts || 0
  };

  // 1. Check for Opt-Out / Not Interested / Stop
  const optOutKeywords = [
    'not interested', 'dont want', "don't want", 'stop', 'wrong number', 'cut the call', 'call later', 'busy now',
    'ಬೇಡ', 'ಆಸಕ್ತಿ ಇಲ್ಲ', 'ಕಾಲ್ ಮಾಡಬೇಡಿ', 'beda', 'aasakthi illa',
    'रुचि नहीं', 'नहीं चाहिए', 'कॉल मत', 'mat karo', 'nahi chahiye', 'nahi lena',
    'ఆసక్తి లేదు', 'వద్దు', 'కాల్ చేయవద్దు', 'vaddu', 'aasakthi ledu',
    'விருப்பமில்லை', 'வேண்டாம்', 'கால் பண்ணாதீங்க', 'vendaam'
  ];
  if (optOutKeywords.some(k => text.includes(k))) {
    res.botReply = getTemplate(lang, 'optout');
    res.endCall = true;
    res.reason = 'OPT_OUT';
    res.attributes.visitReadiness = 'Opt-out / Not Interested';
    return res;
  }

  // 2. Check for Off-Topic / Out of Scope questions (BRULE-QUAL-006)
  const offTopicTriggers = [
    'weather', 'bitcoin', 'crypto', 'stock', 'president', 'prime minister', 'joke', 'movie', 'cricket',
    'who are you', 'are you human', 'are you ai', 'who made you', 'car', 'bike', 'gold rate', 'recipe',
    'हवामान', 'मौसम', 'हवा', 'जोक', 'వాతావరణం', 'வானிலை'
  ];
  if (offTopicTriggers.some(t => text.includes(t))) {
    res.clarifyAttempts++;
    if (res.clarifyAttempts >= 2) {
      res.botReply = getTemplate(lang, 'off_topic_2');
      res.endCall = true;
      res.reason = 'AI_CONFUSION_HANDOFF';
      res.attributes.escalation = 'Urgent CRM Callback Task Created (BRULE-QUAL-006)';
      return res;
    }
    res.botReply = getTemplate(lang, 'off_topic_1');
    return res;
  }

  // Stage 0 or 'GREETING': Asking for Investment vs Self-Use / Plot vs Villa
  if (currentStage === 0 || currentStage === 'GREETING') {
    const isApartment = text.includes('flat') || text.includes('apartment') || text.includes('अपार्टमेंट') || text.includes('ಅಪಾರ್ಟ್‌ಮೆಂಟ್');
    const isOtherLocation = text.includes('whitefield') || text.includes('sarjapur') || text.includes('electronic city') || text.includes('south bangalore') || text.includes('mysore');

    if (isApartment) {
      res.botReply = getTemplate(lang, 'wrong_type_apartment');
      res.nextStage = 'CONFIRM_TYPE';
      res.attributes.propertyType = 'Prefers Apartment (Pivoting to Villa Plot)';
      return res;
    }

    if (isOtherLocation) {
      res.botReply = getTemplate(lang, 'wrong_location');
      res.nextStage = 'CONFIRM_LOCATION';
      res.attributes.locationPreference = 'Other area (Pivoting to North BLR Airport)';
      return res;
    }

    // Normal positive responses: investment, residential, plot, villa, yes, looking
    const isPositive = text.includes('invest') || text.includes('plot') || text.includes('villa') || text.includes('self') || text.includes('residential') || text.includes('yes') || text.includes('ಹೌದು') || text.includes('ಹೂಡಿಕೆ') || text.includes('हाँ') || text.includes('ఇన్వెస్ట్') || text.includes('முதலீடு') || text.length > 5;
    if (isPositive) {
      res.valid = true;
      res.attributes.propertyType = 'Villa Plot';
      res.attributes.purpose = text.includes('invest') || text.includes('ಹೂಡಿಕೆ') || text.includes('इन्वेस्ट') ? 'Investment' : 'Residential / Self-use';
      res.botReply = getTemplate(lang, 'budget_confirm');
      res.nextStage = 'BUDGET';
      res.clarifyAttempts = 0;
      return res;
    }

    // Unclear
    res.clarifyAttempts++;
    if (res.clarifyAttempts >= 2) {
      res.botReply = getTemplate(lang, 'clarify_2');
      res.endCall = true;
      res.reason = 'CLARIFY_LIMIT_REACHED';
      return res;
    }
    res.botReply = getTemplate(lang, 'clarify_1');
    return res;
  }

  // CONFIRM_TYPE or CONFIRM_LOCATION pivots
  if (currentStage === 'CONFIRM_TYPE' || currentStage === 'CONFIRM_LOCATION') {
    const agrees = text.includes('yes') || text.includes('ok') || text.includes('sure') || text.includes('fine') || text.includes('ಹೌದು') || text.includes('சரி') || text.includes('हाँ') || text.includes('అవును');
    if (agrees) {
      res.valid = true;
      res.attributes.propertyType = 'Villa Plot';
      res.botReply = getTemplate(lang, 'budget_confirm');
      res.nextStage = 'BUDGET';
      return res;
    } else {
      res.botReply = getTemplate(lang, 'optout');
      res.endCall = true;
      return res;
    }
  }

  // Stage: 'BUDGET'
  if (currentStage === 1 || currentStage === 'BUDGET') {
    // Check low budget objection
    const isLowBudget = text.includes('10') || text.includes('15') || text.includes('20') || text.includes('25') || text.includes('30') || text.includes('cheap') || text.includes('expensive') || text.includes('too much') || text.includes('कम') || text.includes('ಕಡಿಮೆ');
    if (isLowBudget && !text.includes('50') && !text.includes('60')) {
      res.botReply = getTemplate(lang, 'low_budget');
      res.nextStage = 'BUDGET_FLEXIBLE';
      res.attributes.budget = 'Below 40L (Installment Offer)';
      return res;
    }

    // Positive / In-range budget
    res.valid = true;
    res.attributes.budget = '50 - 60 Lakhs';
    res.botReply = getTemplate(lang, 'timeline_ask');
    res.nextStage = 'TIMELINE';
    res.clarifyAttempts = 0;
    return res;
  }

  if (currentStage === 'BUDGET_FLEXIBLE') {
    const isOk = text.includes('yes') || text.includes('ok') || text.includes('sure') || text.includes('ಹೌದು') || text.includes('हाँ') || text.includes('சரி') || text.includes('అవును');
    if (isOk) {
      res.valid = true;
      res.attributes.budget = '50-60L (Flexible Installment)';
      res.botReply = getTemplate(lang, 'timeline_ask');
      res.nextStage = 'TIMELINE';
      return res;
    } else {
      res.botReply = getTemplate(lang, 'optout');
      res.endCall = true;
      return res;
    }
  }

  // Stage: 'TIMELINE'
  if (currentStage === 2 || currentStage === 'TIMELINE') {
    res.valid = true;
    res.attributes.timeline = text.includes('year') || text.includes('later') ? '6+ Months' : '1 - 2 Months';
    res.botReply = getTemplate(lang, 'visit_offer');
    res.nextStage = 'SITE_VISIT';
    return res;
  }

  // Stage: 'SITE_VISIT'
  if (currentStage === 3 || currentStage === 'SITE_VISIT') {
    const declined = text.includes('no') || text.includes('busy') || text.includes('cannot') || text.includes("can't") || text.includes('ಇಲ್ಲ') || text.includes('नहीं') || text.includes('లేదు') || text.includes('இல்லை');
    if (declined) {
      res.botReply = getTemplate(lang, 'visit_declined');
      res.nextStage = 'VISIT_RESCHEDULE';
      res.attributes.visitReadiness = 'Reschedule Requested';
      return res;
    }

    res.valid = true;
    res.attributes.visitReadiness = 'Confirmed (Sunday 11:00 AM Site Visit)';
    res.botReply = getTemplate(lang, 'visit_confirmed');
    res.nextStage = 'COMPLETED';
    res.endCall = true;
    return res;
  }

  if (currentStage === 'VISIT_RESCHEDULE') {
    res.valid = true;
    res.attributes.visitReadiness = 'Saturday / Next Weekend Follow-up';
    res.botReply = getTemplate(lang, 'visit_confirmed');
    res.nextStage = 'COMPLETED';
    res.endCall = true;
    return res;
  }

  // Default fallback
  res.botReply = getTemplate(lang, 'visit_confirmed');
  res.endCall = true;
  return res;
}

module.exports = {
  evaluateTurn,
  RESPONSES
};
