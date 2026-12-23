# UPGRADE_ROADMAP.md — Phased Upgrade Plan & Proposed Architecture

**Project:** Production-Grade AI Voice Agent Deployment & Performance Intelligence Platform  
**Status:** **Updated for Zero-Cost Local Portfolio Constraints — Awaiting Approval Before Phase 2 Coding**  
**Guiding Principle:** Preserve existing `frontend/`, `voice_studio/`, and `08_N8N_WORKFLOWS/` functionality; build incrementally using **zero-cost, open-source, locally hosted** components on Windows Docker Desktop with strict `SIMULATION` vs. `LIVE` separation.

---

## 0. Budget, Hardware & Execution-Mode Constraints

1. **\$0 Additional Recurring Cost:** No paid SaaS subscriptions, cloud deployments (AWS/Azure/GCP), or paid monitoring stacks (no Prometheus/Grafana). All metrics and logs run inside PostgreSQL + our existing Node.js dashboard.
2. **Windows Docker Desktop Efficiency:** Keep container footprint minimal:
   - **Core container added:** `postgres:16-alpine` (lightweight, capped memory via Compose `deploy`/limits).
   - **Reused existing container:** `businesslens-n8n` (`http://localhost:5678`) — **not duplicated**.
   - **Node.js Platform API & Voice Studio:** Run natively on Node `v22.21.1` locally (or optional lightweight Docker profile).
   - **Redis (`redis:7-alpine`):** Included only as an **optional Compose profile** (`--profile cache`) if queuing/caching is later needed—not started by default to conserve RAM.
3. **Minimal Dependencies & Cost Control:**
   - **Only required npm dependency:** `pg` (MIT, free, open-source) to connect Node.js to PostgreSQL.
   - Use **Node.js built-ins** everywhere else: `http`, `https`, `fs`, `path`, `crypto`, and `node:test` + `node:assert` for automated testing.
   - Zero unnecessary frameworks (no Express/NestJS/Prisma/Jest/Prometheus/Grafana).
4. **Two Strict Execution Modes (`SIMULATION` vs. `LIVE`):**

| Aspect | `SIMULATION` Mode (Default — \$0 API Credits) | `LIVE` Mode (Opt-in Only) |
| :--- | :--- | :--- |
| **Voice Calls & Audio** | Mock calls & synthetic transcripts | Existing `voice_studio/` Sarvam AI API (`SARVAM_API_KEY`) + Exotel (when configured) |
| **Leads & CRM** | Synthetic seeded/generated leads | Existing SmartHeart/GHL CRM integration (when unblocked) |
| **AI Evaluation** | Deterministic evidence-grounded transcript evaluator (zero API cost) | Optional Sarvam LLM evaluator (explicitly enabled via env/flag) |
| **RCA & Testing** | Automated RCA drafting & 14-scenario simulation runner | Real call/event failures & live test runs |
| **Data Separation** | Tagged `execution_mode = 'SIMULATION'` on every call, event, eval, RCA & test row | Tagged `execution_mode = 'LIVE'`; dashboard filterable by `ALL` / `SIMULATION` / `LIVE` |
| **External Credit Guard** | Hard-blocked from calling `api.sarvam.ai` or external paid endpoints | Allowed only when `EXECUTION_MODE=LIVE` and credentials are explicitly configured |

### Dependency & Cost Approval Register

| Proposed Item | Why Needed | Free / Local Alternative | Recurring Cost |
| :--- | :--- | :--- | :--- |
| `pg` (npm package, MIT) | Native PostgreSQL client & connection pool for Node.js | None cleaner in pure Node (avoids shelling out to `psql`) | **\$0** |
| `postgres:16-alpine` (Docker image) | Persistent relational DB for lifecycle events, SQL funnels, RCA, prompts & tests | Reuse any existing local PostgreSQL instance if already running | **\$0** |
| `node:test` + `node:assert` | Built-in Node.js v22 test runner | Already built in | **\$0** |
| `redis:7-alpine` *(optional profile only)* | Optional future cache/queue | In-memory or PostgreSQL until actually needed | **\$0** |
| Prometheus / Grafana / Cloud | Explicitly **excluded** | Custom PostgreSQL metrics + structured JSON logs + existing dashboard UI | **\$0** |

---

## 1. Proposed Upgraded Architecture

```mermaid
flowchart TB
    subgraph CLIENTS["Web UI & External Triggers"]
        DASH["Performance Intelligence Dashboard\n(Extended frontend/public/*)"]
        VSUI["Voice Studio Client\n(Minimal live test UI optional)"]
        N8N["n8n Workflows (WF-00 to WF-06)\nUnchanged; emits events when live"]
    end

    subgraph API["Modular Node.js Platform API (Single Port 3000 + Voice Studio 3001)"]
        AUTH["Validation, Auth/API Key Guard,\nStructured Logger, Error Handler"]
        CORE["Existing CRM Bridge Routes\n(Preserved API Contracts)"]
        EVT["Event Ingestion Service\n(POST /api/events)"]
        METRICS["SQL Analytics & Funnel Service\n(Real DB aggregations, null vs 0)"]
        EVAL["Conversation Evaluation Engine\n(10 criteria, evidence-grounded JSON)"]
        RCA["RCA Incident Engine\n(9 categories, human confirmation gate)"]
        PROMPTS["Prompt Version & Agent Service\n(CRUD, diff, rollback, eval linkage)"]
        TESTS["Agent Testing & Simulation Runner\n(14 scenarios, SIMULATION vs LIVE)"]
        REPORTS["Report Generator\n(Campaign/Quality/Funnel/RCA MD & JSON)"]
    end

    subgraph DB["PostgreSQL 16 (Versioned SQL Migrations)"]
        TABLES["campaigns | leads | calls | call_events\nconversation_transcripts | agent_configurations\nprompt_versions | evaluation_results | rca_reports\ntest_cases | test_executions"]
    end

    subgraph AI["AI & Voice Services"]
        SARVAM["Sarvam AI (TTS / STT / LLM)\nInstrumented latency + timeout"]
        VS["voice_studio/server.js\n(Port 3001, reads active prompt)"]
    end

    DASH <--> AUTH
    VSUI <--> VS
    N8N -.->|"Optional POST /api/events"| EVT
    AUTH --> CORE & EVT & METRICS & EVAL & RCA & PROMPTS & TESTS & REPORTS
    CORE & EVT & METRICS & EVAL & RCA & PROMPTS & TESTS & REPORTS <--> DB
    EVAL & VS <-->|"HTTPS (env key)"| SARVAM
    VS -.->|"Logs call_events & transcripts"| EVT
```

---

## 2. Proposed PostgreSQL Schema & Migrations Summary

All tables use `UUID` or `BIGSERIAL` primary keys, `TIMESTAMPTZ` UTC timestamps, strict foreign keys, check constraints, and reporting indexes.

| Table | Purpose | Key Columns & Constraints |
| :--- | :--- | :--- |
| `campaigns` | Campaign-level grouping & reporting | `id`, `name`, `source_channel`, `language_default`, `status`, `created_at` |
| `leads` | Canonical lead record (mirrors `DATA_DICTIONARY.md`) | `id`, `campaign_id` FK, `external_lead_ref`, `name`, `phone`, `source`, `property_type`, `location`, `budget_lakhs`, `purpose`, `timeline`, `intent_tier`, `visit_readiness`, `stage`, `assigned_rm`, `preferred_language`, `opted_out`, `created_at`, `updated_at` (unique normalized phone index optional/non-destructive) |
| `agent_configurations` | Voice/chat agent definitions | `id`, `name`, `channel`, `default_language`, `supported_languages` (`TEXT[]`), `llm_model`, `tts_model`, `stt_model`, `active_prompt_version_id`, `created_at`, `updated_at` |
| `prompt_versions` | Immutable prompt version history | `id`, `agent_id` FK, `version_number` (`UNIQUE(agent_id, version_number)`), `label`, `system_prompt`, `change_summary`, `status` (`draft`/`active`/`archived`), `created_by`, `created_at` |
| `calls` | Individual voice/chat call session | `id`, `lead_id` FK, `campaign_id` FK, `agent_id` FK, `prompt_version_id` FK, `channel`, `language_code`, `provider`, `execution_mode` (`SIMULATION`/`LIVE`), `status` (`initiated`/`connected`/`completed`/`failed`/`no_answer`), `duration_seconds`, `avg_response_latency_ms`, `failure_category`, `error_code`, `started_at`, `connected_at`, `ended_at` |
| `call_events` | Append-only lifecycle event log | `id`, `lead_id` FK, `call_id` FK (nullable), `campaign_id` FK, `event_type` (CHECK among 10 required events + opt-out/escalation), `event_source`, `payload` (`JSONB`), `error_category`, `occurred_at`, `correlation_id` |
| `conversation_transcripts` | Structured turn-by-turn transcript | `id`, `call_id` FK, `turn_index` (`UNIQUE(call_id, turn_index)`), `speaker` (`agent`/`customer`/`system`), `text`, `detected_language`, `latency_ms`, `interrupted`, `created_at` |
| `evaluation_results` | 10-criteria conversation evaluation | `id`, `call_id` FK, `prompt_version_id` FK, `evaluator_mode` (`LLM`/`HEURISTIC`), `overall_score` (0–100), `criteria_scores` (`JSONB`), `identified_issues` (`JSONB`), `evidence_quotes` (`JSONB`), `expected_behavior`, `actual_behavior`, `recommended_improvement`, `evaluated_at` |
| `rca_reports` | Failure investigation & approval | `id`, `incident_code` (unique), `call_id` FK (nullable), `event_id` FK (nullable), `failure_category` (CHECK 9 categories), `issue_description`, `expected_behavior`, `actual_behavior`, `supporting_evidence` (`JSONB`), `suspected_root_cause`, `confirmed_root_cause`, `confirmation_status` (`UNCONFIRMED`/`CONFIRMED`/`REJECTED`), `confirmed_by`, `confirmed_at`, `severity` (`LOW`/`MEDIUM`/`HIGH`/`CRITICAL`), `business_impact`, `recommended_action`, `retest_status` (`PENDING`/`PASSED`/`FAILED`), `created_at`, `updated_at` — **DB CHECK prevents `CONFIRMED` without `confirmed_by` & `confirmed_at`** |
| `test_cases` | Reusable multilingual & failure scenarios | `id`, `test_code` (unique), `scenario_name`, `category` (14 required categories), `language_code`, `input_turns` (`JSONB`), `expected_output` (`JSONB`), `expected_failure_category`, `created_at` |
| `test_executions` | Prompt-versioned test runs | `id`, `test_case_id` FK, `agent_id` FK, `prompt_version_id` FK, `execution_mode` (`SIMULATION`/`LIVE`), `actual_output` (`JSONB`), `passed` (`BOOLEAN`), `failure_category`, `notes`, `executed_at` |

**Indexes:** Composite indexes on `(campaign_id, created_at)`, `(lead_id, occurred_at)`, `(event_type, occurred_at)`, `(call_id, turn_index)`, `(prompt_version_id, evaluated_at)`, `(failure_category, confirmation_status)`, and `(test_case_id, prompt_version_id, executed_at)`.

---

## 3. Phased Implementation Plan (Incremental & Tested)

| Phase | Scope | Verification Gate |
| :--- | :--- | :--- |
| **Phase 2 — Database & Event Tracking** | Add root `package.json` (**`pg` only**; Node `v22` built-in env/http/test), lightweight `docker-compose.yml` (`postgres:16-alpine` default, `redis:7-alpine` optional `--profile cache`, **reuses** existing `businesslens-n8n`), `db/migrations/001_initial_schema.sql`, idempotent migration runner, `db/seed.sql` (explicitly tagged `SIMULATION`), `EXECUTION_MODE` guard, `POST /api/events`, and DB-backed existing CRM routes | Migration runs idempotently; `SIMULATION` vs `LIVE` separation, event ingestion & FK checks pass `node:test` |
| **Phase 3 — Performance Intelligence Dashboard** | SQL metrics API (`/api/analytics/overview`, `/campaigns`, `/timeseries`, `/failures`) with `?mode=SIMULATION|LIVE|ALL` filter returning `null` vs `0`; extend `frontend/public/` with Performance Intelligence tab/section, date-range & campaign filters | Every displayed metric matches SQL output; empty range shows `No data` (`—`), never fabricated `0` |
| **Phase 4 — Conversation Evaluation Engine** | 10-criteria evaluator (`services/evaluator.js`) running **deterministic evidence-grounded heuristic in `SIMULATION` mode (\$0)** and optional Sarvam LLM in `LIVE` mode; exact substring validator prevents invented quotes | `node:test` verifies zero invented quotes, structured JSON schema, and DB persistence |
| **Phase 5 — Root Cause Analysis (RCA) Engine** | 9-category RCA service + auto-draft from failed calls/events + human approval endpoint (`POST /api/rca/:id/confirm`) | Tests verify suspected cause cannot auto-promote to confirmed without human reviewer metadata |
| **Phase 6 — Prompt Version Management** | `agent_configurations` & `prompt_versions` CRUD, diff view, rollback, real eval score aggregation per version; wire `voice_studio/server.js` to read active prompt when running | Tests verify immutable versioning, rollback, and real score linkage |
| **Phase 7 — Agent Testing Framework** | Seed 14 required test scenarios (en/hi/kn, interruptions, noise, objections, escalation, opt-out, API/telephony failures); zero-cost simulation runner reusing `dialog_manager.js` + prompt-version comparison matrix | All 14 scenarios execute with zero paid API calls, clearly labeled `SIMULATION` |
| **Phase 8 — Business Funnel Analytics** | 7-stage SQL CTE funnel endpoint (`?mode=`) + UI visualization + automated drop-off ranker with evidence-based observations (explicit correlation caveat) | Funnel rates & largest drop-off math verified against known DB rows |
| **Phase 9 — Report Generation** | Technical + executive reports (JSON & Markdown download + printable HTML view) pulling live DB stats tagged by `SIMULATION` / `LIVE` | Report totals match live dashboard & RCA counts |
| **Phase 10 — Voice Studio Hardening & Docs** | Fix duplicate `callSarvamLLM`, add Sarvam timeouts/latency logging, port separation (`3000`/`3001`), secure `/api/save-key`, OpenAPI summary, full `node:test` run, update `README.md` | All automated tests pass; `docker compose config` validates |

---

## 4. Approval Checklist Before Starting Phase 2

1. **Dependencies (\$0):** Approve adding **`pg`** as the sole npm dependency (no Express, no Jest, no dotenv, no Prometheus/Grafana)?
2. **Infrastructure (\$0):** Approve adding a minimal `docker-compose.yml` running **`postgres:16-alpine`** (with `redis:7-alpine` kept optional under `--profile cache`) and reusing your existing **`businesslens-n8n`** container?
3. **Execution Modes:** Confirm defaulting to **`EXECUTION_MODE=SIMULATION`** (hard-blocking paid external API calls unless explicitly switched to `LIVE`)?
4. **Ports & Security:** Confirm moving `voice_studio/server.js` default port to **`3001`** (dashboard/API on **`3000`**) and protecting admin/key-save endpoints with an optional env-configured `ADMIN_API_KEY`?
