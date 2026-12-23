# PROJECT_AUDIT.md — Existing Project Audit

**Project:** Vayu Infra — Multilingual AI Voice & Lead-to-Site-Visit Automation Platform  
**Audit Date:** 21 December 2026  
**Audit Scope:** Full read-only inspection of repository structure, documentation, `frontend/`, `voice_studio/`, and `08_N8N_WORKFLOWS/` (no existing files modified).  
**Runtime Observed:** Node.js `v22.21.1`, npm `10.9.4` (Windows PowerShell environment).

> **Evidence Boundary Note:** All findings below are strictly derived from files observed in `c:\Users\mohsi\Music\AI Calling agent`. Items claimed in `README.md` or user prompts that are not present in the repo are explicitly flagged as `Not Implemented` or `PENDING CONFIRMATION`. Secret files (`.env`, `.env.sarvam api`) were **not** opened during this audit to enforce credential hygiene.

---

## 1. Repository Inventory

| Path | Contents Observed | Notes |
| :--- | :--- | :--- |
| `AGENTS.md`, `README.md` | Governance rules, Phase 1 status, architecture overview | `README.md` describes Voice Studio UI, Docker, and Sarvam integration; some items differ from actual code on disk |
| `.agents/rules/`, `.agents/skills/` | 3 rule docs, 4 workspace skill docs | Solid engineering & safety guardrails (`ADR-006`, `ADR-007`) |
| `01_PROJECT_CONTEXT/` | `PROJECT_OVERVIEW.md`, `PRD.md`, `BUSINESS_REQUIREMENTS.md` | Well-documented 34 `BR-*` requirements & confirmed vs. pending separation |
| `02_ARCHITECTURE/` | `SYSTEM_ARCHITECTURE.md`, `DATA_FLOW.md`, `DATA_DICTIONARY.md` | Logical architecture & canonical entities documented; no SQL DDL |
| `03_BUSINESS_LOGIC/` | `BUSINESS_RULES.md`, `WORKFLOW_CATALOG.md` | Complete `BRULE-*` rules preserved from `Vayu Infra Workflow.pdf` |
| `04_INTEGRATIONS/` | `INTEGRATION_SPECIFICATIONS.md` | All external integrations marked `BLOCKED` / `NOT READY` for live prod |
| `05_TESTING/` | `TESTING_STRATEGY.md` | Records Phase 1 synthetic n8n execution IDs `74–87` and `88–101` |
| `06_DEPLOYMENT/` | `DEPLOYMENT_AND_OPERATIONS.md` | Documents local Docker container `businesslens-n8n`, draft/publish model |
| `07_DECISIONS/` | `OPEN_QUESTIONS_AND_DECISIONS.md` | `ADR-001`–`007`, `OQ-001`–`034`, `BLK-001`–`010` |
| `08_N8N_WORKFLOWS/` | 7 JSON exports (`WF-00` through `WF-06`) | All `active: false`, zero credentials, zero external HTTP nodes |
| `09_SOURCE_DOCUMENTS/` | 2 PDFs + 4 SmartHeart CRM screenshots | Excluded from git via `.gitignore` |
| `frontend/` | `server.js` (487 lines), `public/index.html`, `public/js/app.js` (651 lines), `public/css/styles.css`, `public/data/initial_data.json` | Zero-dependency Node.js HTTP server + static vanilla HTML/CSS/JS CRM UI |
| `voice_studio/` | `server.js` (747 lines), `dialog_manager.js` (274 lines), `public/index.html` (**0 bytes — empty**) | Zero-dependency Node.js server calling Sarvam AI APIs (`bulbul:v4-flash`/`v3`, `saaras:v2`, `sarvam-105b-conversations`) |
| `Dockerfile` / `docker-compose.yml` | **Not found** | No Compose or container definitions in repository |
| `package.json` / `*.sql` / `*.test.*` | **Not found** | No package manifest, no database migrations, no automated test suites |
| `.env`, `.env.sarvam api`, `.env.example` | Present (not read) | `.gitignore` excludes `.env*` except `.env.example` |

---

## 2. Feature & Component Status Classification

Status labels follow the required taxonomy:
- **Implemented**
- **Partially Implemented**
- **Not Implemented**
- **Requires Improvement**

### 2.1 Core Automation & Voice AI

| Component / Feature | Status | Evidence & Technical Findings |
| :--- | :--- | :--- |
| n8n Modular Workflows (`WF-00`–`WF-06`) | `Partially Implemented` | All 7 workflow JSONs exist in `08_N8N_WORKFLOWS/` (100 total nodes across 7 graphs), strictly validated in Phase 1 docs, and correctly enforce `STOP`, `1 msg/day`, 2-axis scoring, retry caps, and `WF-00` error handling. However, all are `active: false` **mock-only drafts** using `[MOCK]` Code nodes with zero external CRM/WhatsApp/Sarvam/Exotel HTTP nodes. |
| Sarvam AI Integration (TTS, STT, LLM) | `Partially Implemented` | `voice_studio/server.js` implements direct HTTPS calls to `api.sarvam.ai` for TTS (`/text-to-speech`, `bulbul:v4-flash`/`bulbul:v3`), STT (`/speech-to-text`, `saaras:v2`), and LLM (`/v1/chat/completions`, `sarvam-105b-conversations`). No retry/timeout/backoff, no structured latency logging, no persistence of transcripts/evaluations. |
| Multilingual Qualification Dialog Engine | `Partially Implemented` | `voice_studio/dialog_manager.js` implements rule-based turn evaluation across 5 languages (`en-IN`, `kn-IN`, `hi-IN`, `te-IN`, `ta-IN`) with opt-out, off-topic escalation (2 attempts), low-budget pivot, location/type pivot, and Sunday reschedule handling. Uses keyword matching; not integrated with n8n `WF-02` or a database. |
| Voice Call Studio Frontend (`voice_studio/public/index.html`) | `Not Implemented` | File exists on disk but is **0 bytes (empty)**. No client UI exists to actually start/record calls or use Web Audio API VAD despite `README.md` describing it. |
| Exotel Telephony Integration | `Not Implemented` | Referenced in documentation and mock nodes only (`MOCK_SARVAM_AI_EXOTEL`). No Exotel SDK, webhook handler, SID/token config, or real telephony bridge exists in code. |
| GoHighLevel / SmartHeart CRM Live Sync | `Not Implemented` | Explicitly `BLOCKED` in `OPEN_QUESTIONS_AND_DECISIONS.md` (`BLK-003`, `BLK-004`). `frontend/server.js` operates purely on in-memory `initial_data.json`. |
| WhatsApp Business API Integration | `Not Implemented` | Simulated in `WF-01`–`WF-06` and `frontend/server.js`. Blocked on BSP/template approvals (`BLK-005`). |

### 2.2 Backend, Database & Infrastructure

| Component / Feature | Status | Evidence & Technical Findings |
| :--- | :--- | :--- |
| Node.js Backend (`frontend/server.js`) | `Requires Improvement` | Pure Node.js `http` server with 12 API endpoints (`/api/data`, `/api/leads`, `/qualify`, `/match`, `/nurture`, `/book-visit`, `/visit-outcome`, `/stop`, `/actions/*`, `/dispatcher/toggle`, `/workflows/trigger/*`, `/workflows/executions`). State is **non-persistent in-memory** (resets on restart), uses `Math.random()` for execution duration, lacks input validation schemas, authentication, rate limiting, and structured logging. |
| PostgreSQL Database & Schema | `Not Implemented` | Zero PostgreSQL drivers (`pg`), connection pooling, `.sql` schemas, or migration files exist in the repository. |
| Event Lifecycle Tracking | `Not Implemented` | `executionLogs` in `frontend/server.js` is a capped in-memory array (max 50 items) of workflow bridge calls. Does not persist structured lead/call lifecycle events (`lead_uploaded` through `follow_up_initiated`). |
| Docker Infrastructure | `Not Implemented` | No `Dockerfile` or `docker-compose.yml` exists in the repo. Docs reference a separate local container `businesslens-n8n`. |
| Environment & Secret Management | `Requires Improvement` | `.env.example` only lists `SARVAM_API_KEY`. `voice_studio/server.js` exposes `/api/save-key` which writes directly to `.env` with no authentication, and allows CORS `*` with `x-sarvam-key` header. |
| Authentication & Authorization | `Not Implemented` | Zero auth/RBAC middleware on either `frontend/server.js` or `voice_studio/server.js`. |
| API Documentation (OpenAPI/Swagger) | `Not Implemented` | No OpenAPI spec or API contract doc exists for either Node server. |
| Automated Test Suite | `Not Implemented` | No `*.test.js` / `*.spec.js` files or npm test scripts exist. Only manual/n8n synthetic run logs documented in `05_TESTING/TESTING_STRATEGY.md`. |

### 2.3 Intelligence, Analytics, Evaluation & Prompt Operations

| Component / Feature | Status | Evidence & Technical Findings |
| :--- | :--- | :--- |
| Performance Intelligence Dashboard | `Partially Implemented` | `frontend/public/index.html` + `app.js` render a polished SmartHeart CRM dashboard (12 KPI cards, AI insights, journey funnel, site visit overview, projects, source share, leads table, inventory, alerts, workflow drawer). **Critical gap:** All KPIs, funnels, conversion rates, and insights are **hardcoded** in `initial_data.json` (dated May 2024) rather than computed from real database records, and core voice metrics (connection rate, completion rate, avg call duration, avg response latency, failure rate) are missing. |
| AI Conversation Evaluation Engine | `Not Implemented` | No transcript evaluator, quality rubric, evidence-grounded JSON scorer, or repetition/interruption analyzer exists. |
| Root Cause Analysis (RCA) Engine | `Not Implemented` | No incident table, failure categorization taxonomy (STT/TTS/LLM/Prompt/Workflow/API/CRM/Telephony/DB), suspected-vs-confirmed workflow, or human review gate exists. |
| Prompt Version Management | `Not Implemented` | System prompt is hardcoded inline inside `voice_studio/server.js` (lines 483–505). No versioning, CRUD, diff/comparison, rollback, or metric association exists. |
| Agent Testing & Simulation Framework | `Not Implemented` | No structured test case/execution store or scenario runner covering 5 languages, interruptions, noise, objections, opt-out, escalation, or API/telephony failures. |
| Business Funnel Analytics (SQL) | `Not Implemented` | `customerJourney` and `siteVisitOverview.funnel` in `initial_data.json` are static numbers with manual `+1` increments in memory. No SQL funnel queries or drop-off analysis. |
| Executive & Technical Report Generation | `Not Implemented` | No report generator (JSON/Markdown/HTML/CSV export) combining campaign performance, agent quality, funnel drop-offs, RCA, and recommendations. |

---

## 3. Concrete Technical Debt & Bugs Identified

1. **Duplicate Function Definition in `voice_studio/server.js`**: `callSarvamLLM` is defined identically twice (lines 129 and 229). The second silently shadows the first.
2. **Missing Timeout & Retry on Sarvam HTTPS Requests**: `callSarvamTTS`, `callSarvamSTT`, and `callSarvamLLM` in `voice_studio/server.js` have no request timeout, no retry/backoff, and no latency (`ms`) measurement.
3. **Empty Frontend File**: `voice_studio/public/index.html` is 0 bytes.
4. **Port Collision**: Both `frontend/server.js` and `voice_studio/server.js` default to `PORT = 3000`. They cannot run concurrently without manual env overrides.
5. **Unauthenticated Key-Write Endpoint**: `POST /api/save-key` in `voice_studio/server.js` overwrites `.env` on disk without auth, and `CORS: Access-Control-Allow-Origin: *` is set globally.
6. **Hardcoded / Mocked Metrics**: `frontend/server.js` fabricates `durationMs: Math.floor(25 + Math.random() * 90)` and mutates static `initial_data.json` KPIs in RAM.
7. **Potential PII / Path Safety Gaps**: `voice_studio/server.js` `/recordings/` route does not strictly normalize/jail `fileName` with `path.basename` against traversal (though `decodeURIComponent` is used).
8. **Silent `catch {}` in Body Parsing**: `frontend/server.js` `parseBody` silently turns invalid JSON into `{}` instead of returning HTTP `400 Bad Request`.
9. **No Shared `package.json`**: Zero dependency management or scripts (`start`, `test`, `migrate`, `seed`).
10. **Source Conflict in Business Docs**: Existing `OPEN_QUESTIONS_AND_DECISIONS.md` documents unresolved client conflicts (`OQ-031` SLA `24–48h` vs. `2h`/`24h`, `OQ-032` SMS vs. WhatsApp-only, `OQ-033` Plot/Apartment vs. Villa/Commercial).
