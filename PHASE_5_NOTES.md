# PHASE_5_NOTES.md — Root Cause Analysis (RCA) Engine

**Completed:** 21 December 2026  
**Cost Impact:** **\$0** (zero new npm packages; deterministic detection & investigation in PostgreSQL)

---

## 1. Files Created & Modified

### Created
| File | Purpose |
| :--- | :--- |
| [db/migrations/002_phase5_rca_upgrade.sql](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/db/migrations/002_phase5_rca_upgrade.sql) | Additive migration upgrading `rca_reports` to exact 9 Phase 5 failure categories, `campaign_id`, `investigation_status` (`OPEN`/`INVESTIGATING`/`RESOLVED`/`CLOSED`), `resolved_at`, `investigation_notes`, and unique `source_fingerprint` index for duplicate prevention |
| [services/rca.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/services/rca.js) | Auto-detection from `calls`, `call_events`, and `evaluation_results`; strict human confirmation gate; state machine transition enforcement; duplicate prevention; RCA dashboard metrics |
| [tests/phase5.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/phase5.test.js) | Automated tests verifying 9 categories, direct-confirm block, auto-detection, dedup, human confirmation, status transitions, `409` invalid transition guard, and `LIVE` isolation |

### Modified
| File | Summary |
| :--- | :--- |
| [frontend/server.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/frontend/server.js) | Added `/api/rca/dashboard`, `/api/rca/incidents`, `/api/rca/detect`, `/api/rca/incidents/:id/confirm`, `/api/rca/incidents/:id/status` |
| [frontend/public/intelligence.html](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/frontend/public/intelligence.html) | Added **6. Root Cause Analysis (RCA)** section, sidebar nav link, 6 KPI cards, category/trend boxes, incidents table, and human investigation/confirmation panel |
| [frontend/public/js/intelligence.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/frontend/public/js/intelligence.js) | Wired RCA dashboard rendering, `Detect Incidents`, human confirmation submission, and status transitions |

---

## 2. Safeguards Enforced

- **9 Exact Failure Categories:** `STT_FAILURE`, `TTS_FAILURE`, `LLM_RESPONSE_FAILURE`, `PROMPT_FAILURE`, `WORKFLOW_FAILURE`, `API_FAILURE`, `CRM_SYNC_FAILURE`, `TELEPHONY_FAILURE`, `DATABASE_FAILURE`.
- **Evaluator Signal vs. Confirmed Root Cause Separation:** Auto-detected incidents from `evaluation_results` are explicitly labeled `[Evaluator Signal]` with `confirmation_status = 'UNCONFIRMED'`. Neither `createIncident` nor `detectAndDraftIncidents` can ever mark an incident `CONFIRMED`.
- **Double Confirmation Guard:** Both API validation and PostgreSQL `CHECK` constraint (`chk_rca_human_confirmation`) require `confirmed_root_cause`, `confirmed_by`, and `confirmed_at` before `confirmation_status` can become `CONFIRMED`.
- **Duplicate Prevention:** Unique partial index `idx_rca_source_fingerprint` prevents re-scanning from duplicating incidents (`call_failed:<id>`, `event:<id>`, `eval:<call_id>:<criterion>`).
- **Status Machine:** `OPEN ↔ INVESTIGATING → RESOLVED → CLOSED` (invalid transitions like `RESOLVED → OPEN` return HTTP `409 Conflict`).

---

## 3. API Endpoints Added

| Method | Endpoint | Purpose | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/rca/dashboard` | Summary KPIs, category distribution, UTC daily trends, repeated groups, incidents list | Public |
| `GET` | `/api/rca/incidents` | Filterable list (`?mode=&campaign_id=&category=&status=&limit=`) | Public |
| `POST` | `/api/rca/detect` | Auto-detect & draft `UNCONFIRMED` incidents with deduplication | Optional `ADMIN_API_KEY` |
| `POST` | `/api/rca/incidents` | Create manual `UNCONFIRMED` incident draft (`CONFIRMED` blocked `400`) | Optional `ADMIN_API_KEY` |
| `POST` | `/api/rca/incidents/:id/confirm` | Human investigator confirms or rejects root cause | Optional `ADMIN_API_KEY` |
| `POST` | `/api/rca/incidents/:id/status` | Transition `investigation_status` and update `retest_status` | Optional `ADMIN_API_KEY` |

---

## 4. Test Results

- **Migration (`npm run db:migrate`):** Applied `002_phase5_rca_upgrade.sql` cleanly (`appliedCount: 1`, `totalFiles: 2`).
- **Syntax checks:** `node --check` passed on `services/rca.js`, `frontend/server.js`, and `frontend/public/js/intelligence.js`.
- **`npm test`:** **`23 passed`, `0 failed`, `0 skipped`** (`698.87 ms`).

---

## 5. Next Step (Awaiting Approval)

**Phase 6 — Prompt Version Management** (create/edit/version prompts, immutable history, side-by-side comparison, rollback, agent association, and real evaluation score tracking per version).
