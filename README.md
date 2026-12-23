# Vayu Infra — AI Voice Agent Deployment & Performance Intelligence Platform

> **Enterprise-oriented, zero-additional-cost portfolio platform** for building, monitoring, evaluating, diagnosing, and optimizing multilingual AI voice agents — built with **Node.js (sole npm dep: `pg`)**, **PostgreSQL (Docker)**, **Sarvam AI** (`saaras:v4`, `sarvam-105b-conversations`, `bulbul:v4-flash`), and **modular n8n workflows (`WF-00`–`WF-06`)**.

---

## 1. Project Overview & Business Problem

High-volume real estate lead generation struggles with slow callback times, inconsistent qualification across languages, manual CRM updates, and **zero visibility into why deployed AI agents drop leads or misbehave**.

This platform demonstrates how an **AI Deployment Strategist / Voice AI Engineer** takes a multilingual AI voice qualification agent from intake to continuous improvement:

1. **Captures every lead & call lifecycle event** in PostgreSQL (strictly separating `SIMULATION` from `LIVE` data).
2. **Monitors real operational & business KPIs** using SQL aggregations (`NULL` preserved distinctly from `0`).
3. **Evaluates conversation quality**, runs **Root Cause Analysis (RCA)** with strict human confirmation gates, manages **immutable prompt versions**, executes **regression tests**, analyzes **8-stage business funnels**, and generates **printable technical/business reports**.
4. **Tests real microphone voice interactions** directly in the browser via **Option A (backend-proxied Sarvam REST pipeline)** with zero Exotel dependency and strict credit-protection guardrails.

---

## 2. System Architecture

```mermaid
flowchart TD
    UI["Performance Intelligence Dashboard (/)<br/>& Live Browser Voice UI (/browser-voice.html)"]
    API["Node.js Zero-Framework Backend<br/>(frontend/server.js :3000)"]
    DB[("PostgreSQL 16 (Docker)<br/>15 Normalized Tables")]
    SIM["SIMULATION Mode (Default, ₹0)<br/>Web Speech API + Local Contextual Agent"]
    LIVE["BROWSER_LIVE Mode (Explicit Opt-In)<br/>Backend-Proxied Sarvam REST Pipeline"]
    SARVAM["Sarvam AI APIs<br/>STT (saaras:v4) → LLM (105B) → TTS (bulbul:v4-flash)"]
    N8N["Modular n8n Workflows (WF-00 to WF-06)<br/>Phase 1 Exports (active: false)"]

    UI --> API
    API --> DB
    API --> SIM
    API --> LIVE
    LIVE --> SARVAM
    N8N -. "Phase 1 Blueprints" .-> API
```

### Live Voice Pipeline (Option A — Backend-Proxied)

```text
Browser Microphone (16 kHz mono 16-bit PCM WAV)
  → Backend Validation (non-empty, >44-byte WAV, per-session inFlight lock, maxTurns/maxDuration)
  → Sarvam STT (saaras:v4, mode=transcribe, language_code=unknown for auto-detect)
  → Language Resolution & Attribute Extraction (en-IN / hi-IN / kn-IN, explicit-only slots, STOP guard)
  → Sarvam LLM (sarvam-105b-conversations, immutable prompt v3, 16-msg history, no-inventory + Hindi feminine persona guardrails)
  → Sarvam TTS (bulbul:v4-flash, 24 kHz, language-matched speaker)
  → Browser Audio Playback (error-surfaced + manual Replay Last Audio, Client RT & Playback Prep metrics)
```

---

## 3. Technology Stack

| Layer | Technology | Cost / Dependency Note |
| :--- | :--- | :--- |
| **Backend API** | Node.js built-in `http` / `https` | Zero web framework dependencies |
| **Database** | PostgreSQL 16 Alpine (Docker, 256 MB cap, `127.0.0.1` bind) | Sole npm dependency: `pg`; 6 migrations incl. append-only `call_events` trigger |
| **Auth & Security** | HttpOnly `SameSite=Strict` session cookies + CSRF + `ADMIN_API_KEY` | Zero external auth deps (`crypto.timingSafeEqual`, `frontend/public/js/auth-client.js`) |
| **Frontend** | Vanilla HTML / CSS / JS | No React/build step required; fast local load |
| **Voice AI (`BROWSER_LIVE`)** | Sarvam AI REST (`saaras:v4`, `sarvam-105b-conversations`, `bulbul:v4-flash`) | Server-side key only; explicit user opt-in |
| **Voice Simulation (`SIMULATION`)** | Browser Web Speech API + deterministic contextual agent | 0 Sarvam API credits |
| **Workflow Automation** | Self-hosted n8n JSON exports (`WF-00`–`WF-06`) | Inactive blueprints (`active: false`) |
| **Testing** | Node.js built-in `node:test` + `node:assert/strict` | Zero test-framework dependencies |
| **Optional Cache** | Redis 7 Alpine (`--profile cache`) | Disabled by default to save RAM |

---

## 4. Nine Development Phases

| Phase | Capability | Key Modules / Docs |
| :---: | :--- | :--- |
| **1** | Repository audit, architecture baseline, gap analysis & roadmap | [PROJECT_AUDIT.md](./PROJECT_AUDIT.md), [EXISTING_ARCHITECTURE.md](./EXISTING_ARCHITECTURE.md), [UPGRADE_ROADMAP.md](./UPGRADE_ROADMAP.md) |
| **2** | PostgreSQL schema (15 tables), migrations, event tracking & `SIMULATION`/`LIVE` isolation | `db/migrations/`, [PHASE_2_NOTES.md](./PHASE_2_NOTES.md) |
| **3** | Performance Intelligence Dashboard (`/`): SQL-calculated KPIs, trends, filters & campaign analytics | `services/analytics.js`, [PHASE_3_NOTES.md](./PHASE_3_NOTES.md) |
| **4** | Conversation Evaluation Engine (10 deterministic criteria, exact transcript evidence, EN/HI/KN) | `services/evaluator.js`, [PHASE_4_NOTES.md](./PHASE_4_NOTES.md) |
| **5** | Root Cause Analysis (RCA) Engine (9 failure categories, strict human confirmation gate) | `services/rca.js`, [PHASE_5_NOTES.md](./PHASE_5_NOTES.md) |
| **6** | Prompt Version Management (immutable history, line diff, activation/rollback, audit log) | `services/prompts.js`, [PHASE_6_NOTES.md](./PHASE_6_NOTES.md) |
| **7** | AI Agent Testing Framework (suites, 15 categories, regression comparisons, latency `NULL` handling) | `services/testing.js`, [PHASE_7_NOTES.md](./PHASE_7_NOTES.md) |
| **8** | Business Funnel Analytics & Drop-off Diagnostics (8 monotonic stages, source analysis, correlation) | `services/funnel_analytics.js`, [PHASE_8_NOTES.md](./PHASE_8_NOTES.md) |
| **9** | Professional Report Generation (Technical & Business reports in JSON, Markdown & printable HTML) | `services/reports.js`, [PHASE_9_NOTES.md](./PHASE_9_NOTES.md) |

---

## 5. `SIMULATION` vs. `BROWSER_LIVE` Modes

| Attribute | `SIMULATION` (Default) | `BROWSER_LIVE` (Explicit Opt-In) |
| :--- | :--- | :--- |
| **Sarvam API credits** | **0** (never calls Sarvam) | Consumes Sarvam credits per spoken turn |
| **Speech recognition** | Browser Web Speech API (`SpeechRecognition`) | Sarvam STT (`saaras:v4`, `mode=transcribe`) |
| **Conversation logic** | Deterministic contextual agent (`services/simulation_agent.js`) | Sarvam LLM (`sarvam-105b-conversations`) + grounded prompt v3 |
| **Voice output** | Text transcript (`audioBase64: null`) | Sarvam TTS (`bulbul:v4-flash`, 24 kHz WAV) |
| **External latency** | Stored as `NULL` (never fabricated) | Measured per stage (`STT`, `LLM`, `TTS`, `Backend Total`, plus browser `Client RT` & `Playback Prep`) |
| **Streaming / Barge-in** | N/A | **Turn-based REST** (no WebSocket streaming or partial transcripts) |
| **Inventory lookup** | None (mock qualification only) | **None** — agent captures requirements only |

> **Privacy note:** Chrome/Edge's browser Web Speech API used in `SIMULATION` mode may send microphone audio to the browser vendor's speech service.

---

## 6. Prompt Version Management, Evaluation & RCA

- **Immutable Prompt Versioning:** Historical prompts (`v1` baseline with old default budget assumptions) cannot be overwritten. Grounded **`v2`** removed hardcoded pricing/inventory claims, and active **`v3`** adds Hindi female-agent grammatical consistency without inferring customer gender.
- **Conversation Evaluation:** Scores 10 quality dimensions with exact transcript quotes. Distinguishes confirmed issues from suspected review items; `use_llm: true` in `LIVE` mode explicitly returns `501 LLM_EVALUATOR_NOT_IMPLEMENTED` rather than silently running deterministic logic.
- **Root Cause Analysis (RCA):** Supports 9 failure categories (`STT_FAILURE`, `TTS_FAILURE`, `LLM_RESPONSE_FAILURE`, `PROMPT_FAILURE`, `WORKFLOW_FAILURE`, `API_FAILURE`, `CRM_SYNC_FAILURE`, `TELEPHONY_FAILURE`, `DATABASE_FAILURE`). **Human confirmation is mandatory** — automated detection never self-marks a root cause as `CONFIRMED`.

---

## 7. Security, Authentication & API Cost Controls

- **Server-side secret hygiene:** `SARVAM_API_KEY` stays strictly in backend `.env` — never returned to or embedded in frontend JavaScript.
- **Session & CSRF authentication (`lib/auth.js`, `frontend/public/js/auth-client.js`):**
  - Centralized `requireAdmin` guard protects all `/api/*` endpoints except `/api/health` and `/api/auth/*`.
  - Dual auth: `x-admin-api-key` / `Authorization: Bearer <token>` (for scripts/tests) **or** server-side opaque session cookie via `POST /api/auth/login` (`HttpOnly; SameSite=Strict`, plus `Secure` in production/HTTPS).
  - State-changing cookie-authenticated requests (`POST`/`PUT`/`DELETE`/`PATCH`) require a matching `x-csrf-token` header (`403 Forbidden` otherwise).
  - Frontend holds CSRF tokens in memory only — never `localStorage` and never hardcoded keys.
  - Endpoints: `GET /api/auth/session`, `POST /api/auth/login`, `POST /api/auth/logout`.
- **Database immutability (`db/migrations/006_call_events_immutability.sql`):**
  - PostgreSQL trigger `trg_call_events_immutable` unconditionally blocks `UPDATE` on `call_events`.
  - Direct `DELETE` on `call_events` is blocked unless executed in an explicit maintenance transaction with `SET LOCAL vayu.allow_event_cleanup = 'true'` (parent FK cascades remain permitted for consistency).
- **Container & legacy prototype hardening:**
  - `docker-compose.yml` binds PostgreSQL and Redis ports to `127.0.0.1` only.
  - Legacy `voice_studio/server.js` is disabled by default (`ENABLE_LEGACY_VOICE_STUDIO=true` required), binds to `127.0.0.1`, enforces admin auth, rejects client-supplied Sarvam key overrides, allowlists `x-language`, caps uploads at `10 MB`, and blocks path traversal on `/api/save-recording` and `/recordings/*`.
- **Production guards (`lib/config.js`):** Requires strong `ADMIN_API_KEY` (≥16 chars) and explicit `ALLOWED_ORIGINS` allowlist when `NODE_ENV=production` or `EXECUTION_MODE=LIVE` (no wildcard `*` CORS in production).
- **Sanitized error logging (`lib/http_retry.js`):** Redacts obvious token/key patterns and truncates external API error bodies to 500 chars. Shared `https.Agent` (`keepAlive: true, maxSockets: 4`) enforces `rejectUnauthorized: true`.
- **Credit protection on `BROWSER_LIVE`:**
  - `maxRetries: 0` on all Sarvam REST calls (no retry loops).
  - Explicit `allow_live_cost: true` confirmation required before every session.
  - Max **1** concurrent `BROWSER_LIVE` session.
  - Default caps: **120 seconds** (`maxDurationSec`) and **6 turns** (`maxTurns`).
  - Per-session `inFlight` lock (`409 TURN_IN_PROGRESS`) prevents duplicate concurrent requests.
  - Empty / header-only 44-byte WAV rejected before calling STT.
  - Deterministic `STOP` / opt-out ends immediately before calling paid LLM or TTS.
  - Remaining Sarvam credit balance is **not** queried or guessed — check your Sarvam dashboard before authorizing a live session.

> **Pricing note:** Actual Sarvam credit consumption depends on your active billing plan and usage tier. Always check the Sarvam dashboard rather than assuming a fixed per-call rupee cost.

---

## 8. Quick Start (Local Docker Desktop)

1. **Start PostgreSQL (lightweight, 256 MB memory cap):**
   ```powershell
   docker compose up -d postgres
   ```
2. **Configure environment:**
   Copy `.env.example` to `.env` (keep `EXECUTION_MODE=SIMULATION` as default). Add `SARVAM_API_KEY` only if you intend to manually authorize `BROWSER_LIVE` tests.
3. **Install the sole npm dependency (`pg`):**
   ```powershell
   npm install
   ```
4. **Apply migrations and start the server:**
   ```powershell
   npm run db:migrate
   node frontend/server.js
   ```
5. **Open the application:**
   - **Performance Intelligence Dashboard:** `http://localhost:3000/`
   - **Live Browser Voice Testing:** `http://localhost:3000/browser-voice.html`

> **TLS note:** If your shell inherits `NODE_TLS_REJECT_UNAUTHORIZED=0`, clear it before starting the server so normal TLS certificate verification is enforced:
> ```powershell
> Remove-Item Env:NODE_TLS_REJECT_UNAUTHORIZED -ErrorAction SilentlyContinue
> node frontend/server.js
> ```

---

## 9. Automated Test Results

Run the full suite (uses mocked Sarvam clients — **0 Sarvam API credits consumed**):

```powershell
npm test
```

Latest verified run against live local PostgreSQL (`vayu-postgres`):
- **`65 discovered`, `65 passed`, `0 failed`, `0 skipped`** (`~3.4s`)
- Covers: schema migrations (incl. `006_call_events_immutability.sql`), Phase 2–9 services/APIs, monotonic funnel math, evaluation accuracy, human-gated RCA, immutable prompt versioning (`v1`/`v2`/`v3`), 15-category agent testing, report exports (JSON/Markdown/HTML), security/CORS/auth/CSRF/recording-upload remediation (`tests/security_remediation.test.js` & `tests/remediation.test.js`), `SIMULATION` regression suite, `BROWSER_LIVE` reliability guards, `saaras:v4` payload, HTTPS keep-alive agent, attribute negation/correction, and sanitized error logging.

> **Honest testing boundary:** Automated tests validate backend logic, SQL queries, state retention, and mocked Sarvam contracts. Real microphone speech accuracy, noisy-room `language_probability` calibration, and live TTS voice naturalness require manual `BROWSER_LIVE` testing.

---

## 10. Demo Walkthrough & Screenshots

1. **Dashboard Overview (`/`):** Switch between `SIMULATION` and `LIVE` modes; filter by campaign and date range.
2. **Conversation Evaluation & RCA:** Inspect 10-dimension scores with exact transcript quotes and review suspected vs. human-confirmed RCA incidents.
3. **Prompt Version Management:** Compare immutable `v1` vs. grounded `v2` side-by-side (`line diff`).
4. **Agent Testing & Reports:** Run deterministic 15-case regression suites and export printable Technical/Business HTML reports.
5. **Browser Voice Testing (`/browser-voice.html`):** Run a zero-cost `SIMULATION` session or use the **Local Microphone Diagnostic** waveform monitor, then inspect any completed session's transcript, extracted attributes, and per-turn `STT / LLM / TTS / Total` latencies in the **Session Detail** drawer.

*(Screenshots not committed yet — add captures of `/`, Prompt Comparison, Funnel Analytics, and `/browser-voice.html` before publishing publicly.)*

---

## 11. Modular n8n Workflow Exports (`08_N8N_WORKFLOWS/`)

Sanitized Phase 1 blueprints (`active: false`):
- `WF-00` Global Error & Escalation Handler
- `WF-01` Lead Intake, Normalization & Phone Dedup
- `WF-02` Qualification Orchestrator
- `WF-03` Project Matching, 2-Axis Scoring & Routing
- `WF-04` Standard+Cold Nurture & Revisit Scheduler
- `WF-05` Site Visit Booking, Confirmations & No-Show Loop
- `WF-06` Post-Visit Outcome Watcher & Closing Handoff

> **Legacy Prototype:** `voice_studio/` is retained solely as the original Phase 1 standalone Voice Studio prototype (superseded by `/browser-voice.html` and `services/browser_voice.js`).

---

## 12. Known Limitations & Future Improvements

- **Turn-based REST audio** (no full-duplex WebSocket streaming, partial transcripts, or mid-sentence barge-in).
- **In-memory session store:** Server-side sessions reset on restart and do not share state across multiple workers (use Redis/PostgreSQL sessions before multi-instance production).
- **No login rate limiting** on `POST /api/auth/login` yet (add before exposing publicly).
- **Not production-deployed:** No live CRM, Exotel telephony, or WhatsApp API credentials bound; all 7 n8n workflows remain inactive Phase 1 blueprints (`active: false`).
- **Prompt v3 Hindi naturalness** requires manual `BROWSER_LIVE` validation beyond mocked tests.
- **Host TLS environment:** Always ensure `NODE_TLS_REJECT_UNAUTHORIZED` is unset in deployment shells.
- **Frontend DOM/audio handlers** are verified by static contract checks rather than headless browser automation.
- See [KNOWN_LIMITATIONS.md](./KNOWN_LIMITATIONS.md), [API_DOCUMENTATION.md](./API_DOCUMENTATION.md), [DATABASE_DOCUMENTATION.md](./DATABASE_DOCUMENTATION.md), and [SYSTEM_ARCHITECTURE.md](./SYSTEM_ARCHITECTURE.md) for deeper technical references.
