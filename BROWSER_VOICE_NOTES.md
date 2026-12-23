# BROWSER_VOICE_NOTES.md — Option A: Live Browser Voice Testing

**URL:** `http://localhost:3000/browser-voice.html` (linked from main dashboard sidebar)  
**Architecture:** Backend-proxied **turn-based** `STT → LLM → TTS` using existing `SARVAM_API_KEY` (**zero new npm dependencies**, **no Exotel**, **no phone number**).

---

## 1. Honest Capability Matrix

| Capability | Supported? | Notes |
| :--- | :--- | :--- |
| **Turn-based audio processing** | **Yes** | Click to speak → encodes 16kHz mono PCM WAV in memory → sends to backend → plays synthesized WAV reply |
| **Real-time full-duplex WebSocket streaming** | **No** | Option A uses sequential REST calls (`saaras:v4` → `sarvam-105b-conversations` → `bulbul:v4-flash`); requires Option B (`sarvam-conv-ai-sdk/browser` + `org_id`/`workspace_id`/`app_id`) for true WebSocket streaming |
| **Voice interruption / barge-in** | **No** | Not supported in turn-based REST mode |
| **Real-time partial transcripts** | **No** | Transcript appears once STT completes for the spoken turn |
| **Audio stored on disk** | **No** | Audio stays strictly in RAM for the duration of the turn |
| **Languages** | **Yes (`en-IN`, `hi-IN`, `kn-IN`)** | Selected per session and passed to STT/LLM/TTS |

---

## 2. Verified Sarvam REST Endpoints (Reused Server-Side)

| Step | Endpoint | Header | Payload |
| :--- | :--- | :--- | :--- |
| **STT** | `POST https://api.sarvam.ai/speech-to-text` | `api-subscription-key` | Multipart: `model=saaras:v4`, `mode=transcribe`, `language_code=unknown` (auto-detect) or explicit, `file=turn.wav` |
| **LLM** | `POST https://api.sarvam.ai/v1/chat/completions` | `api-subscription-key` | JSON: `{ model: "sarvam-105b-conversations", messages, temperature: 0.6, max_tokens: 140 }` |
| **TTS** | `POST https://api.sarvam.ai/text-to-speech` | `api-subscription-key` | JSON: `{ inputs: [text], target_language_code, speaker, speech_sample_rate: 24000, model: "bulbul:v4-flash" }` |

## 3. Credit Conservation & Execution Mode Separation

- **`SIMULATION` (`provider = 'BROWSER_SIMULATION'`, `execution_mode = 'SIMULATION'`):** **0 Sarvam credits / ₹0** — uses **Browser Web Speech API** (`SpeechRecognition`) for microphone input + context-aware deterministic agent ([services/simulation_agent.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/services/simulation_agent.js)), stores `NULL` latency (never fabricated).
  - *External browser service disclosure:* In Chrome/Edge, the browser's built-in Web Speech API may route microphone audio to the browser vendor's cloud speech recognition service, while consuming **0 Sarvam API credits**.
- **`BROWSER_LIVE` (`provider = 'BROWSER_LIVE'`, `execution_mode = 'LIVE'`):**
  - Default max session duration: **`120` seconds (2 minutes)**.
  - Maximum concurrent `BROWSER_LIVE` sessions: **`1`** (starting a second returns `409 LIVE_SESSION_ALREADY_ACTIVE`).
  - Automatic retries on Sarvam STT/LLM/TTS calls: **`0`** (`maxRetries: 0`) so transient failures never burn extra credits.
  - Explicit checkbox confirmation required **before every LIVE session** (checkbox resets automatically when a session ends).
  - Remaining Sarvam credit balance is **not** verified programmatically, and this platform **never** assumes `1 credit = ₹1` — check your Sarvam dashboard balance directly before starting a LIVE call.
- **Telephony (`TELEPHONY`):** Unused (Exotel not invoked, ₹0).

## 4. Security & Controls

- `SARVAM_API_KEY` stays strictly on Node.js backend (never sent to browser JS, never logged).
- Configurable session max duration (`30..600s`, default `180s`); server automatically stops processing and rejects further turns (`409 MAX_DURATION_REACHED` / `409 SESSION_ENDED`).
- Zero automatic or background API calls.
- Automated tests ([tests/browser_voice.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/browser_voice.test.js)) use a mocked Sarvam client (**₹0 API spend**).

## 5. How to Run Your First Manual Test

1. Open **`http://localhost:3000/browser-voice.html`**.
2. First try **`SIMULATION Dry-Run (₹0)`** with microphone or text box to verify the flow.
3. When ready for a real voice call, switch to **`BROWSER_LIVE — Sarvam (~₹3.50/min est.)`**, check the cost confirmation box, pick `en-IN` / `hi-IN` / `kn-IN`, click **Start Voice Session**, allow microphone permission, speak, and click **Stop & Send Speech**.
