-- seed_phase4.sql
-- Adds synthetic multilingual transcripts (Kannada & Hindi) with realistic defects
-- Strictly SIMULATION mode, zero real PII, idempotent.

INSERT INTO conversation_transcripts (call_id, turn_index, speaker, text, detected_language, latency_ms, interrupted)
SELECT c.id, v.turn_index, v.speaker, v.text, v.detected_language, v.latency_ms, v.interrupted
FROM calls c
JOIN (VALUES
  (0, 'agent', 'ನಮಸ್ಕಾರ! ನಾನು ವಾಯು ಇನ್‌ಫ್ರಾ ಕಡೆಯಿಂದ ಕರೆ ಮಾಡುತ್ತಿದ್ದೇನೆ. ನೀವು ಹೂಡಿಕೆಗಾಗಿ ಅಥವಾ ಸ್ವಂತ ಮನೆಗಾಗಿ ನೋಡುತ್ತಿದ್ದೀರಾ?', 'kn-IN', 710, FALSE),
  (1, 'customer', 'ನಾನು ಹೂಡಿಕೆಗಾಗಿ ಪ್ಲಾಟ್ ನೋಡ್ತಿದ್ದೀನಿ.', 'kn-IN', NULL, TRUE),
  (2, 'agent', 'ನೀವು ಹೂಡಿಕೆಗಾಗಿ ಅಥವಾ ಸ್ವಂತ ಮನೆಗಾಗಿ ನೋಡುತ್ತಿದ್ದೀರಾ?', 'kn-IN', 820, FALSE),
  (3, 'agent', 'ತುಂಬಾ ಸಂತೋಷ! ಈ ಭಾನುವಾರ ಬೆಳಗ್ಗೆ 11 ಗಂಟೆಗೆ ಸೈಟ್ ಭೇಟಿಗೆ ಬರಲು ಸಾಧ್ಯವೇ? ಧನ್ಯವಾದಗಳು!', 'kn-IN', 790, FALSE)
) AS v(turn_index, speaker, text, detected_language, latency_ms, interrupted) ON TRUE
WHERE c.call_ref = 'SIM-CALL-002'
ON CONFLICT (call_id, turn_index) DO NOTHING;

INSERT INTO conversation_transcripts (call_id, turn_index, speaker, text, detected_language, latency_ms, interrupted)
SELECT c.id, v.turn_index, v.speaker, v.text, v.detected_language, v.latency_ms, v.interrupted
FROM calls c
JOIN (VALUES
  (0, 'agent', 'Hello, calling from Vayu Infra about plots near Bangalore Airport.', 'en-IN', 650, FALSE),
  (1, 'customer', 'मुझे हिंदी में बात करनी है।', 'hi-IN', NULL, FALSE)
) AS v(turn_index, speaker, text, detected_language, latency_ms, interrupted) ON TRUE
WHERE c.call_ref = 'SIM-CALL-003'
ON CONFLICT (call_id, turn_index) DO NOTHING;
