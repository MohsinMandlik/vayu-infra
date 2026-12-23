# KNOWN_LIMITATIONS.md — Honest Limitations & Constraints

1. **External Integrations Blocked (Client Dependencies):**
   - Live GoHighLevel/SmartHeart CRM API access, WhatsApp Business BSP/templates, Sarvam AI production credentials, and Exotel telephony setup remain blocked pending client handover (`07_DECISIONS/OPEN_QUESTIONS_AND_DECISIONS.md`).
   - All 7 n8n workflows (`WF-00`–`WF-06`) remain inactive Phase 1 mock drafts (`active: false`).
2. **Text Simulation vs. Real Voice Validation:**
   - `TEXT_SIMULATION` in Phase 6/7 validates dialog state transitions, language script detection, guardrails, and workflow rules. It does **not** validate real microphone audio, background noise robustness, actual STT WER, TTS prosody, or telephony latency.
   - External LLM/TTS latency timestamps remain strictly `NULL` in simulation mode.
3. **Optional Live LLM Evaluation (`AUD-06` Remediated):**
   - `services/evaluator.js` returns `403 SIMULATION_MODE_GUARD` when `use_llm: true` in `SIMULATION`, and explicit `501 LLM_EVALUATOR_NOT_IMPLEMENTED` in `LIVE` mode (no silent fallback).
4. **Voice Studio Frontend UI (`AUD-03` Remediated):**
   - Empty `voice_studio/public/index.html` placeholder has been removed. Voice Studio operates cleanly as a JSON API service on port `3001`.
5. **Security Scope for Local Portfolio Use (`AUD-01` & `AUD-04` Remediated):**
   - `NODE_ENV=production` or `EXECUTION_MODE=LIVE` fail fast at startup unless `ADMIN_API_KEY` (≥ 16 chars) and explicit `ALLOWED_ORIGINS` (in production) are configured. Local dev (`NODE_ENV=development` + `EXECUTION_MODE=SIMULATION`) permits localhost access conveniently.
6. **PDF Export:**
   - To maintain **\$0** recurring cost and zero heavy Chromium containers, PDF export is handled via browser-native **Print → Save as PDF** from the printable HTML report view.
7. **Small Synthetic Sample Size:**
   - Correlation outputs in Phase 8 use the seeded synthetic dataset (`5` leads, `3` calls) and cannot establish statistical causation.
