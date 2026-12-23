# Workflow Catalog — Vayu Infra Lead-to-Site-Visit Automation

> **Phase 1 Mock Status (Updated 11 Nov 2026)**: **Seven modular `[VI-L2SV]` Phase 1 mock workflows (`WF-00`–`WF-06`) have been created in `businesslens-n8n`, validated (`profile="strict"`, `0` errors), and exported to `08_N8N_WORKFLOWS/`. All 7 workflows are INACTIVE (`active: false`).** The `6` pre-existing non-Vayu workflows remain untouched. Phase 2 external integrations remain **BLOCKED** pending client credentials (`ADR-006`).

---

## 1. Live n8n Instance Inspection Summary (11 Nov 2026)

- **Inspection Method**: Read-only MCP calls (`n8n_list_workflows`, `n8n_list_catalog`, `n8n_manage_credentials`, `n8n_manage_datatable`).
- **Observed Result**: **CONNECTED** (`Personal` project `HGa6viyMy2PZZUbj`, `0` tags, `0` Data Tables, `1` `googlePalmApi` credential only; `13` total workflows: `6` pre-existing unrelated + `7` new `[VI-L2SV]` Phase 1 mocks, all `active: false`).
- **Pre-Existing Unrelated Workflows (`6` inactive — UNTOUCHED)**:
  - `6LytZs8uXYiqrudA` — `Business Lens AI` (`active: false`, 99 nodes)
  - `txAeAujuYr6kUvVk` — `Business Lens AI` (`active: false`, 106 nodes)
  - `SJYOsguwyPZKkJX5` — `My workflow` (`active: false`, 2 nodes)
  - `8hGmpfjbXQDjW0vo` — `My workflow 2` (`active: false`, 2 nodes)
  - `cN9zMQFQMqb1ohcu` — `AI Social Media` (`active: false`, 0 nodes)
  - `gMWoe1ggXcwxbBCl` — `Client Lead Intake & Smart Routing Engine` (`active: false`, 0 nodes)
- **Built Vayu Infra (`[VI-L2SV]`) Phase 1 Mock Workflows**: **7** (listed in Section 3 below; all `active: false`).

---

## 2. Workflow Naming, Tagging & Storage Standards

When Phase 1 mock build is authorized (referencing [.agents/rules/n8n-development.md](../.agents/rules/n8n-development.md)):
- **Naming Convention**: `[VI-L2SV] <WF-ID> <Concise Workflow Name>`
- **Required Tags**: `vayu-infra`, `lead-to-site-visit`, environment/phase tag (`mock` vs. `prod` — `PENDING CONFIRMATION`)
- **Artifact Mirror**: Export sanitized JSON snapshots (zero secrets/PII) to `08_N8N_WORKFLOWS/<WF-ID>_<slug>.json` and update Section 3.

---

## 3. Proposed Modular Workflow Inventory *(Reconciled with `Vayu Infra Workflow.pdf`, pp.1–3 & `OPEN_QUESTIONS_AND_DECISIONS.md` Section 8)*

> *Note (`OPEN_QUESTIONS_AND_DECISIONS.md` §8)*: The 10 logical modules (intake, dedup, WhatsApp qualification, scoring, matching, routing, follow-up, site-visit scheduling, post-visit processing, escalation/error handling) represent logical functional groupings rather than a strict mandate for ten separate graphs. Exact workflow boundaries will be finalized once `N8N_API_KEY` access is restored.

| Workflow ID | Name | Logical Source Scope (`BR-*` / PDF Page) | Trigger Type | n8n Workflow ID | Export Path (`08_N8N_WORKFLOWS/`) | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `WF-00` | `[VI-L2SV] WF-00 Global Error, Send-Fail & Escalation Handler` | Global Error Trigger, `24-48h` untouched check (`BR-017`, p.2; `OQ-031` Phase 1 baseline) | `Error Trigger` + `Schedule Trigger` (4h) | `NhuuQOq8IbTMBH3r` | [WF-00_global-error-escalation-handler.json](../08_N8N_WORKFLOWS/WF-00_global-error-escalation-handler.json) | `PHASE 1 MOCK BUILT & VALIDATED (INACTIVE)` |
| `WF-01` | `[VI-L2SV] WF-01 Lead Intake, Normalization & Phone Dedup` | 5 lead sources, phone dedup, create/merge CRM, instant WhatsApp plot/apartment opener (`BR-001`–`005`, `BR-028`, `BR-034`, p.1) | `Webhook` (`/vayu-infra-mock/lead-intake`) | `bQo55uWNlxM0N19j` | [WF-01_lead-intake-dedup.json](../08_N8N_WORKFLOWS/WF-01_lead-intake-dedup.json) | `PHASE 1 MOCK BUILT & VALIDATED (INACTIVE)` |
| `WF-02` | `[VI-L2SV] WF-02 Qualification Orchestrator (WhatsApp + Voice + STOP)` | Chat vs. Call, mock multilingual Sarvam+Exotel (English primary, Kannada, Hindi, Telugu, Tamil), 2x `9am-9pm` retry + WA fallback, 6 fields, None/Partial/Full, 2-clarify handoff, global `STOP` (`BR-006`–`011`, `BR-028`–`029`, `BRULE-QUAL-007`, pp.1, 3) | `Webhook` (`/vayu-infra-mock/qualification-reply`) + `Execute Workflow Trigger` | `1R17IHue9eDWsP3U` | [WF-02_qualification-orchestrator.json](../08_N8N_WORKFLOWS/WF-02_qualification-orchestrator.json) | `PHASE 1 MOCK BUILT & VALIDATED (INACTIVE)` |
| `WF-03` | `[VI-L2SV] WF-03 Project Matching, 2-Axis Scoring & Routing` | Match budget+location+type + `"nearby area"` tags, Hot/Standard x Warm/Cold matrix, `Hot+Cold` no-bot SM call, regional assign (`BR-002`, `BR-012`–`016`, `BR-019`, `BR-033`, pp.1–3) | `Webhook` (`/vayu-infra-mock/match-and-route`) + `Execute Workflow Trigger` | `1UUbMdyAQfpIpJ9A` | [WF-03_project-matching-routing.json](../08_N8N_WORKFLOWS/WF-03_project-matching-routing.json) | `PHASE 1 MOCK BUILT & VALIDATED (INACTIVE)` |
| `WF-04` | `[VI-L2SV] WF-04 Standard+Cold Nurture & Revisit Scheduler` | 5-step `max 1 msg/day` WhatsApp sequence, Warm takeover (`WF-05`), `3-6 month` soft revisit (`BR-018`, `BR-028`–`029`, `BR-031`, p.3) | `Webhook` (`/vayu-infra-mock/nurture-step`) + `Execute Workflow Trigger` | `1rIcDz65n7u6an1I` | [WF-04_standard-cold-nurture-revisit.json](../08_N8N_WORKFLOWS/WF-04_standard-cold-nurture-revisit.json) | `PHASE 1 MOCK BUILT & VALIDATED (INACTIVE)` |
| `WF-05` | `[VI-L2SV] WF-05 Site Visit Booking, Confirmations & No-Show Loop` | CRM Manager pre-visit prep, confirmation + send-fail flag, day-before `Yes/No` + 1 nudge + escalation call, reschedule/attendance routing (`BR-020`–`023`, `BR-028`, p.3) | `Webhook` (`/vayu-infra-mock/site-visit-event`) + `Execute Workflow Trigger` | `w2eMWTd3rEASLCee` | [WF-05_site-visit-booking-noshow.json](../08_N8N_WORKFLOWS/WF-05_site-visit-booking-noshow.json) | `PHASE 1 MOCK BUILT & VALIDATED (INACTIVE)` |
| `WF-06` | `[VI-L2SV] WF-06 Post-Visit Outcome Watcher & Closing Handoff` | 1st vs. repeat no-show, CRM `Outcome status` watcher (`Yes` brochure kit + SM closing handoff; `Maybe` 3–5d CRM Manager task no auto msg; `No` nurture) (`BR-023`–`028`, `BR-030`–`032`, p.3) | `Webhook` (`/vayu-infra-mock/post-visit-outcome`) + `Execute Workflow Trigger` | `gybFJKTPrbAyTAgA` | [WF-06_post-visit-outcome-handoff.json](../08_N8N_WORKFLOWS/WF-06_post-visit-outcome-handoff.json) | `PHASE 1 MOCK BUILT & VALIDATED (INACTIVE)` |

---

## 4. Workflow Contract Template (Required Before Building Each Workflow)

Before creating any `WF-xx` in n8n (even with mock data in Phase 1):
- **Upstream Callers / Trigger**: Exact trigger node & auth mechanism (`INTEGRATION_SPECIFICATIONS.md`).
- **Business Rules Enforced**: Exact `BRULE-*` & `BR-*` IDs (`BUSINESS_RULES.md`).
- **Input / Output Schema**: Canonical entity attributes (`DATA_DICTIONARY.md`).
- **Credentials Referenced (Names Only)**: Mock stub or verified n8n credential name; zero secrets in code/docs.
- **Error Handling & Idempotency**: Error Workflow (`WF-00`), `idempotency_key`, `1 msg/day` guard, and `STOP` pre-check.
- **Validation & Test Sign-off**: Synthetic test execution records (`TESTING_STRATEGY.md`).
