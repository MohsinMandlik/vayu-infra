# API_DOCUMENTATION.md — REST API Reference

**Base URL (Platform & Intelligence API):** `http://localhost:3000`  
**Base URL (Voice Studio API):** `http://localhost:3001`  
**Auth Header (when `ADMIN_API_KEY` is configured):** `x-admin-api-key: <key>` or `Authorization: Bearer <key>`

## 1. Health & Runtime
- `GET /api/health` — Returns status, `executionMode`, `db` connectivity, `storageMode`, `memoryMB`, `uptimeSec` (zero secrets).

## 2. Events, Campaigns & Lead Management (Phase 2)
- `GET /api/events?mode=SIMULATION|LIVE|ALL&event_type=&lead_id=&limit=50`
- `POST /api/events` — Ingest validated lifecycle event (`lead_uploaded` .. `follow_up_initiated`, `opt_out_stop`, `workflow_error`, etc.).
- `GET /api/campaigns?mode=SIMULATION|LIVE|ALL`
- `GET /api/leads?mode=SIMULATION|LIVE|ALL`
- `POST /api/leads` — WF-01 phone dedup + lead creation/merge (persisted in PostgreSQL).
- `POST /api/leads/:id/qualify` | `/match` | `/nurture` | `/book-visit` | `/visit-outcome` | `/stop`
- `GET /api/workflows` | `GET /api/workflows/executions` | `POST /api/workflows/trigger/:code`

## 3. Performance Intelligence Analytics (Phase 3)
Common query params: `mode=SIMULATION|LIVE|ALL` (default `SIMULATION`), `campaign_id=<uuid>`, `preset=today|7d|30d|all|custom`, `from=<ISO>`, `to=<ISO>`.
- `GET /api/analytics/dashboard` — Batched overview + calls + funnel + campaigns.
- `GET /api/analytics/overview` — 10 KPIs including `connectionFailures` and `postConnectionFailures`.
- `GET /api/analytics/calls` — UTC daily call volume, status distribution, failure distribution.
- `GET /api/analytics/funnel` — 6-stage sequential voice funnel + `otherChannels`.
- `GET /api/analytics/campaigns` — Per-campaign KPIs & `failuresByCategory`.

## 4. Conversation Evaluation Engine (Phase 4)
- `GET /api/evaluations?mode=&campaign_id=&limit=`
- `GET /api/evaluations/:id` — Full evaluation + ordered transcript turns.
- `POST /api/evaluations/run/:callId` — Evaluates call (`use_llm: true` returns `403` in `SIMULATION`).
- `POST /api/evaluations/run-pending` — Batch evaluates unevaluated calls with transcripts.

## 5. Root Cause Analysis (Phase 5)
- `GET /api/rca/dashboard?mode=&campaign_id=`
- `GET /api/rca/incidents?mode=&campaign_id=&category=&status=&limit=`
- `POST /api/rca/detect` — Auto-detects & drafts `UNCONFIRMED` incidents with deduplication.
- `POST /api/rca/incidents` — Creates manual `UNCONFIRMED` draft (`CONFIRMED` blocked `400`).
- `POST /api/rca/incidents/:id/confirm` — Requires `confirmed_by` & `confirmed_root_cause`.
- `POST /api/rca/incidents/:id/status` — Validated transition (`OPEN ↔ INVESTIGATING → RESOLVED → CLOSED`).

## 6. Prompt Version Management (Phase 6)
- `GET /api/agents`
- `GET /api/prompts?agent_id=&mode=`
- `POST /api/prompts` — Creates immutable version (optional `activate: true`).
- `PUT /api/prompts/:id` — Always returns `409 Conflict` (immutable).
- `DELETE /api/prompts/:id` — Deletes non-active version (`409` for active).
- `POST /api/prompts/:id/activate` — Atomic single-active activation.
- `POST /api/prompts/:id/rollback` — Requires `confirm: true`.
- `GET /api/prompts/compare?version_a=&version_b=&mode=` — Readable line diff + real eval stats.
- `GET /api/prompts/audit?agent_id=&limit=`
- `GET /api/prompts/scenarios` | `POST /api/prompts/test`

## 7. AI Agent Testing Framework (Phase 7)
- `GET /api/testing/dashboard?mode=&agent_id=&prompt_version_id=&campaign_id=&category=&from=&to=`
- `GET /api/testing/regression?suite_id=&version_a=&version_b=&mode=`
- `GET/POST/PUT/DELETE /api/testing/suites` (`/:id`) & `POST /api/testing/suites/:id/run`
- `GET/POST /api/testing/cases` & `POST /api/testing/cases/:id/run`
- `POST /api/testing/run-selected`

## 8. Business Funnel Analytics (Phase 8)
- `GET /api/funnel/analytics?mode=&campaign_id=&preset=&from=&to=` — 8-stage sequential funnel, drop-offs, lead sources, campaign comparison, technical failure correlations, SQL insights, period comparison.

## 9. Report Generation (Phase 9)
- `POST /api/reports/generate` — Body: `{ report_type, format, mode, campaign_id, agent_id, prompt_version_id, preset, from, to, generated_by }`.
- `GET /api/reports?mode=&report_type=&limit=` — Report history.
- `GET /api/reports/:id?format=JSON|MARKDOWN|HTML` — Frozen snapshot export.
- `POST /api/reports/:id/reproduce` — Re-runs original filters against current DB.
