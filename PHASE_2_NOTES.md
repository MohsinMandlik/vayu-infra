# PHASE_2_NOTES.md — Database, Event Tracking & Core Hardening

**Completed:** 21 December 2026  
**Execution Mode Default:** `SIMULATION` (\$0 paid external API credits)  
**Cost Impact:** **\$0** (only MIT-licensed `pg` npm package added; zero paid SaaS/cloud services)

---

## 1. Existing Infrastructure Inspection

- Checked `docker ps -a`: Docker Desktop Linux engine pipe was **not running** (`open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified`).
- Checked local TCP port `5432`: **not listening**.
- **Result:** No existing PostgreSQL instance was running to reuse. Added a lightweight `docker-compose.yml` targeting `postgres:16-alpine` (reusing existing `businesslens-n8n` — **no duplicate n8n container**; Redis kept disabled under `--profile cache`).

---

## 2. Files Created

| File | Purpose |
| :--- | :--- |
| [package.json](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/package.json) | Root manifest with **`pg`** as sole dependency and `start`, `start:voice`, `db:migrate`, `db:seed`, `db:status`, `test` scripts |
| [package-lock.json](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/package-lock.json) | Locked dependency tree (`14` packages total via `pg`) |
| [docker-compose.yml](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/docker-compose.yml) | Lightweight `postgres:16-alpine` (`mem_limit: 256m`, `cpus: 0.5`), optional `redis:7-alpine` under `--profile cache` (disabled by default) |
| [lib/config.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/lib/config.js) | Zero-dep `.env` loader, `EXECUTION_MODE` (`SIMULATION` default), port separation (`3000`/`3001`), `assertLiveExternalAllowed()` credit guard |
| [lib/logger.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/lib/logger.js) | Structured JSON logger with recursive redaction of secrets/tokens/keys |
| [lib/auth.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/lib/auth.js) | Optional `ADMIN_API_KEY` guard (`x-admin-api-key` or `Authorization: Bearer`) using `crypto.timingSafeEqual` |
| [lib/db.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/lib/db.js) | Shared `pg.Pool` singleton (`max: 8`) and graceful `checkDbHealth()` |
| [db/migrations/001_initial_schema.sql](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/db/migrations/001_initial_schema.sql) | 11 tables, FKs, composite indexes, `execution_mode` separation, 10+ lifecycle event checks, 9 RCA categories, `chk_rca_human_confirmation` guard, 14 test categories |
| [db/migrate.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/db/migrate.js) | Idempotent SQL migration runner with `schema_migrations` tracking and `--status` flag |
| [db/seed.sql](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/db/seed.sql) | Strictly synthetic idempotent seed (`execution_mode = 'SIMULATION'`, zero real PII) |
| [db/seed.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/db/seed.js) | Seed runner printing table counts |
| [services/events.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/services/events.js) | Event schema validator + PostgreSQL writer/reader with `MEMORY_FALLBACK` buffer |
| [tests/phase2.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/phase2.test.js) | 7 tests using built-in `node:test` + `node:assert` |

---

## 3. Files Modified

| File | Summary of Changes |
| :--- | :--- |
| [.env.example](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/.env.example) | Documented `EXECUTION_MODE=SIMULATION`, `PORT=3000`, `VOICE_STUDIO_PORT=3001`, `ADMIN_API_KEY`, PostgreSQL vars, `N8N_HOST`, `SARVAM_API_KEY` |
| [frontend/server.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/frontend/server.js) | Added `/api/health`, `/api/events` (`GET`/`POST`), `/api/campaigns`, `GET /api/leads`; wired lifecycle event emission into `/api/leads`, `/qualify`, `/nurture`, `/book-visit`, `/stop`; replaced random `durationMs` with real elapsed time; fixed invalid JSON returning `400`; added optional `ADMIN_API_KEY` check; zero secrets exposed |
| [voice_studio/server.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/voice_studio/server.js) | Default port moved to **`3001`**; removed duplicate `callSarvamLLM` definition; added `EXECUTION_MODE=SIMULATION` guard preventing paid Sarvam calls on `/api/process-turn`, `/api/tts`, `/api/stt`; protected `/api/save-key` with optional `ADMIN_API_KEY` |

**Unchanged:** All 7 n8n workflow JSONs in `08_N8N_WORKFLOWS/` (`active: false`) remain untouched.

---

## 4. Database Schema (11 Tables)

`campaigns`, `leads`, `agent_configurations`, `prompt_versions`, `calls`, `call_events`, `conversation_transcripts`, `evaluation_results`, `rca_reports`, `test_cases`, `test_executions`.

Key safeguards:
- `execution_mode IN ('SIMULATION', 'LIVE')` separates synthetic and real records.
- `call_events` validates all 10 required lifecycle events (`lead_uploaded`, `lead_validated`, `call_initiated`, `call_connected`, `call_failed`, `call_completed`, `conversation_evaluated`, `lead_qualified`, `site_visit_scheduled`, `follow_up_initiated`) plus `opt_out_stop`, `escalation_triggered`, `nurture_step_sent`, `message_deferred_daily_cap`, `workflow_error`.
- `rca_reports` enforces `chk_rca_human_confirmation`: status cannot be `CONFIRMED` without `confirmed_root_cause`, `confirmed_by`, and `confirmed_at`.

---

## 5. APIs Added

| Method | Endpoint | Purpose | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Service status, `executionMode`, DB health, RSS/heap RAM, uptime (no secrets) | Public |
| `GET` | `/api/events` | List events (`?mode=SIMULATION\|LIVE\|ALL&event_type=&lead_id=&limit=`) | Public |
| `POST` | `/api/events` | Validate & store lifecycle event | Optional `ADMIN_API_KEY` |
| `GET` | `/api/campaigns` | List campaigns (`?mode=`) | Public |
| `GET` | `/api/leads` | List leads (`?mode=`) from PostgreSQL (graceful fallback) | Public |

---

## 6. Tests Performed & Results (Live Docker Verified)

- **Existing Docker container audit (`docker ps -a`):** Found `saas-postgres` (`postgres:16-alpine`, internal `5432/tcp` only, actively used by `saas-api`) — left untouched. Started isolated `vayu-postgres` (`postgres:16-alpine`) on host port `5432`. `n8n-businesslens` (`Exited`) left untouched.
- **Syntax check:** `node --check` passed on `frontend/server.js`, `voice_studio/server.js`, `db/migrate.js`, `db/seed.js`, `services/events.js`.
- **Docker Compose validation:** `docker compose config --quiet` exited `0`.
- **Live Migration (`npm run db:migrate`):** Applied `001_initial_schema.sql` cleanly (`appliedCount: 1`); idempotently skipped on re-run inside `npm test`.
- **Live Seed (`npm run db:seed`):** Seeded `SIMULATION` records (`campaigns: 3`, `leads: 5`, `calls: 3`, `call_events: 7`, `transcripts: 5`, `prompt_versions: 1`).
- **Automated suite (`npm test`):** `7` tests, **`7 passed`, `0 failed`, `0 skipped`** (`181.69ms` total), including live PostgreSQL migration, seed, and `POST /api/events` persistence!

---

## 7. Resource Usage Measured

| Component | RAM | CPU |
| :--- | :--- | :--- |
| `frontend/server.js` (Node.js v22.21.1 startup) | **47.76 MB RSS** (**6.25 MB heapUsed**) | `31 ms` user / `78 ms` sys |
| `vayu-postgres` (`postgres:16-alpine` live) | **27.77 MiB / 256 MiB** (`10.85%` of cap) | **0.01%** |
| `redis:7-alpine` (optional `--profile cache`) | **0 MB** (disabled by default) | **0 CPU** |

---

## 8. Known Issues & Next Step

- **Known issues:** None for Phase 2 (`EXECUTION_MODE=SIMULATION` active, Redis disabled, existing `saas-*` and `n8n-businesslens` containers untouched). Note that test 6 leaves 1 synthetic `call_initiated` event in PostgreSQL (`call_events` went from `7` to `8`).
- **Next step (awaiting your approval):** **Phase 3 — Performance Intelligence Dashboard** (real SQL metric endpoints with `?mode=` filter, `null` vs. `0` handling, date-range & campaign filters, and Intelligence dashboard UI tab).
