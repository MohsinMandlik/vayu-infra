# TESTING_GUIDE.md — Automated & Integration Testing Guide

## Running the Full Suite
```powershell
npm test
```
Uses Node.js built-in `node:test` + `node:assert` (**\$0**, zero external test frameworks).

## Test Suites (`30` Tests — `30 Passed, 0 Failed, 0 Skipped`)
| Test File | Coverage |
| :--- | :--- |
| [tests/phase2.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/phase2.test.js) | Config `SIMULATION` guard, `ADMIN_API_KEY` auth, logger secret redaction, SQL schema checks, event validation, HTTP health/events, live migration/seed |
| [tests/phase3.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/phase3.test.js) | Analytics filter validation, SQL KPI math, `NULL` vs `0`, `LIVE` isolation, empty date range, campaign filter, `/` landing page & removed legacy routes (`404`) |
| [tests/data_integrity.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/data_integrity.test.js) | Regressions: `83/100` missing-attribute issue consistency, monotonic voice funnel, cross-channel reconciliation, pre-/post-connection failure split, zero duplicate `call_ref` |
| [tests/phase4.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/phase4.test.js) | All 9 evaluation scenarios (repeated Q, wrong/STOP, lang mismatch, missing info, interruption, incomplete, clean call, empty transcript, malformed/fabricated quotes) + DB API + `403` LLM guard |
| [tests/phase5.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/phase5.test.js) | 9 RCA categories, direct-`CONFIRMED` block (`400`), auto-detection, dedup, human confirmation gate, status transitions (`409` invalid), `LIVE` isolation |
| [tests/phase6.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/phase6.test.js) | LCS diff, creation, API + DB-trigger immutability, concurrent activation safety (`Promise.all`), active-delete guard (`409`), rollback confirmation gate, audit trail, simulation runner |
| [tests/phase7.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/phase7.test.js) | 15 categories, suite CRUD & safe delete, full suite run, `TEXT_SIMULATION` label, `NULL` external latency, regression comparison, concurrency, `403` live guard |
| [tests/phase8.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/phase8.test.js) | `deltaPct` zero/null guards, 8-stage monotonic funnel, cross-channel reconciliation, drop-offs, sources, correlation disclaimer, period comparison, empty/LIVE isolation |
| [tests/phase9.test.js](file:///c:/Users/mohsi/Music/AI%20Calling%20agent/tests/phase9.test.js) | Technical & Business reports, JSON/Markdown/HTML exports, validation (`400`), `LIVE` `Unavailable` handling, history, reproducibility |

## Important Validation Boundary
All automated tests execute in **`SIMULATION` / `TEXT_SIMULATION`** mode using synthetic data. Passing tests verify **software logic, database constraints, SQL math, and API contracts** — they do **not** validate live microphone audio, STT accuracy, TTS quality, or Exotel carrier telephony.
