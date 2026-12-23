# PHASE_6_NOTES.md — Prompt Version Management

**Completed:** 21 December 2026  
**Cost Impact:** **\$0** (zero new npm packages; zero external API calls in `SIMULATION` mode)

---

## 1. Files Created & Modified

### Created
| File | Purpose |
| :--- | :--- |
| [db/migrations/003_phase6_prompt_audit.sql](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/db/migrations/003_phase6_prompt_audit.sql) | Enforces single active prompt per agent (`idx_prompt_one_active_per_agent`), immutable prompt trigger (`trg_prompt_immutability`), active-delete guard (`trg_prevent_active_prompt_delete`), and `prompt_version_audit` history table |
| [services/prompts.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/services/prompts.js) | Prompt CRUD, atomic `FOR UPDATE` version numbering & activation, rollback confirmation gate, zero-dep LCS line-by-line diff, real eval metric linkage, comparability warnings, and deterministic local simulation runner |
| [tests/phase6.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/phase6.test.js) | Tests covering diff logic, creation, API + DB-trigger immutability, concurrent activation safety, active-delete guard, rollback confirmation, audit trail, local simulation runner, and `LIVE` isolation |

### Modified
| File | Summary |
| :--- | :--- |
| [frontend/server.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/frontend/server.js) | Added `/api/agents`, `/api/prompts`, `/api/prompts/compare`, `/api/prompts/audit`, `/api/prompts/scenarios`, `/api/prompts/test`, `/api/prompts/:id/activate`, `/api/prompts/:id/rollback`, `PUT` (`409`), and `DELETE` |
| [frontend/public/intelligence.html](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/frontend/public/intelligence.html) | Added **7. Prompt Version Management** section, sidebar link, creation form, comparison panel, version history table, and simulation results panel |
| [frontend/public/js/intelligence.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/frontend/public/js/intelligence.js) | Wired agent/prompt loading, creation, side-by-side diff rendering, confirm-guarded rollback, activation, and zero-cost simulation test runner |

---

## 2. API Endpoints Added

| Method | Endpoint | Purpose | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/agents` | List agents with active prompt version metadata | Public |
| `GET` | `/api/prompts` | List versions with linked `evaluation_results` metrics (`?agent_id=&mode=`) | Public |
| `POST` | `/api/prompts` | Create new immutable version (optional `activate: true`) | Optional `ADMIN_API_KEY` |
| `PUT` | `/api/prompts/:id` | Always returns `409 Conflict` (immutable history) | — |
| `DELETE` | `/api/prompts/:id` | Deletes non-active version; active returns `409 Conflict` | Optional `ADMIN_API_KEY` |
| `POST` | `/api/prompts/:id/activate` | Atomic single-active-per-agent activation | Optional `ADMIN_API_KEY` |
| `POST` | `/api/prompts/:id/rollback` | Requires `confirm: true`; records `ROLLED_BACK` audit entry | Optional `ADMIN_API_KEY` |
| `GET` | `/api/prompts/compare` | Readable line-by-line diff + real eval metrics + comparability note | Public |
| `GET` | `/api/prompts/audit` | Complete creation/activation/rollback/deletion audit log | Public |
| `GET` | `/api/prompts/scenarios` | Lists local deterministic simulation scenarios | Public |
| `POST` | `/api/prompts/test` | Runs deterministic local prompt test (`SIMULATION`, \$0) | Public |

---

## 3. Test Results

- **Migration (`npm run db:migrate`):** Applied `003_phase6_prompt_audit.sql` cleanly (`appliedCount: 1`, `totalFiles: 3`).
- **Syntax checks:** `node --check` passed on `services/prompts.js`, `frontend/server.js`, and `frontend/public/js/intelligence.js`.
- **`npm test`:** **`25 passed`, `0 failed`, `0 skipped`** (`911.70 ms`), verifying:
  - Line-by-line LCS diff accuracy
  - Immutability enforced at **both** API (`409`) and PostgreSQL trigger levels
  - Concurrent activation safety (`Promise.all` → exactly `1` active row)
  - Active version deletion blocked (`409`)
  - Rollback requires `confirm: true` (`400` otherwise)
  - Audit log records `CREATED`, `ACTIVATED`, `ROLLED_BACK`
  - Zero-cost deterministic simulation runs cleanly (`en-IN`, `kn-IN`, `hi-IN`)
  - `SIMULATION` vs. `LIVE` eval metrics strictly isolated

---

## 4. Next Step (Awaiting Approval)

**Phase 7 — Agent Testing Framework** (14 required test scenarios including en/hi/kn, interruptions, background noise, incorrect info, unclear responses, budget, property type, objections, escalation, opt-out, API/telephony failures, persistent `test_cases` & `test_executions`, and prompt-version comparison matrix).
