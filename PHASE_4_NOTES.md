# PHASE_4_NOTES.md — AI Conversation Evaluation Engine

**Completed:** 21 December 2026  
**Cost Impact:** **\$0** (zero new npm packages; deterministic evaluator in `SIMULATION` mode; optional Sarvam LLM gated behind `EXECUTION_MODE=LIVE`)

---

## 1. SmartHeart CRM Removal Verification

Verified `frontend/public/` contains **only**:
- `intelligence.html`
- `css/intelligence.css`
- `js/intelligence.js`

Zero legacy SmartHeart CRM files (`index.html`, `initial_data.json`, `styles.css`, `app.js`) remain.

---

## 2. Files Created & Modified

### Created
| File | Purpose |
| :--- | :--- |
| [services/evaluator.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/services/evaluator.js) | 10-criteria evidence-grounded evaluator supporting `en-IN`, `hi-IN`, `kn-IN` (plus `te-IN`/`ta-IN`), `CONFIRMED` vs. `SUSPECTED` issue status, empty-transcript rejection, malformed payload validator, exact substring quote verification, and PostgreSQL persistence |
| [db/seed_phase4.sql](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/db/seed_phase4.sql) | Idempotent synthetic Kannada (`SIM-CALL-002`) and Hindi/English (`SIM-CALL-003`) transcripts with realistic defects (`SIMULATION` only, zero PII) |
| [tests/phase4.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/phase4.test.js) | 10 automated tests covering all 9 required scenarios + live PostgreSQL API round-trip & `SIMULATION` LLM guard |
| [tests/data_integrity.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/data_integrity.test.js) | Regression suite verifying `SIM-CALL-001` missing-attribute issue consistency, monotonic voice funnel, cross-channel separation, pre/post-connection failure decomposition, and zero duplicate `call_ref` rows |

### Modified
| File | Summary |
| :--- | :--- |
| [frontend/server.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/frontend/server.js) | Added `/api/evaluations`, `/api/evaluations/:id`, `/api/evaluations/run/:callId`, and `/api/evaluations/run-pending` |
| [frontend/public/intelligence.html](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/frontend/public/intelligence.html) | Added **5. Conversation Intelligence & Quality Evaluation** section + sidebar link + `Evaluate Pending Calls` button |
| [frontend/public/js/intelligence.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/frontend/public/js/intelligence.js) | Wired evaluation table, detail inspector (10 criterion bars, transcript viewer, grounded quotes), cross-channel funnel note, and failure sub-type label |

---

## 3. Data Integrity Audit Remediation (Post-Review)

- **Root Cause Found (`SIM-CALL-001` `83/100` with `0` issues):** Previously, `services/evaluator.js` only emitted a `lead_qualification_accuracy` issue when `missingAttrs.length >= 3`. Because `SIM-CALL-001` captured `5/6` attributes (missing **`timeline`**), its score dropped to `83/100` without emitting an issue.
- **Fix Applied:** Lowered the threshold to `missingAttrs.length >= 1` (`severity: 'LOW'` for 1–2 missing attributes, `'MEDIUM'` for 3+). Re-evaluated `SIM-CALL-001` so the stored evaluation explicitly reports `Missing 1/6 qualification attribute(s) in transcript: timeline.` with exact transcript evidence.
- **All 3 Synthetic Calls Verified:**
  - `SIM-CALL-001` (English): `95.3` overall, `83` qualification → `1` issue (`CONFIRMED`, `LOW`: missing `timeline`).
  - `SIM-CALL-002` (Kannada): `80.5` overall → `4` issues (`repeated_questions`, `lead_qualification_accuracy`, `conversation_flow`, `interruption_handling`).
  - `SIM-CALL-003` (Hindi/English mismatch + drop): `67.8` overall → `3` issues (`language_detection_accuracy`, `lead_qualification_accuracy`, `conversation_completion`).
- **Full Test Suite (`npm test`):** **`21 passed`, `0 failed`, `0 skipped`** (`589.58 ms`).

---

## 4. Known Limitations & Next Step

- **Known limitation:** `use_llm: true` in `LIVE` mode passes the guard check and uses the deterministic evaluator until live Sarvam LLM prompting is explicitly enabled.
- **Next step (awaiting approval):** **Phase 5 — Root Cause Analysis (RCA) Engine**.
