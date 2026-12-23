# Testing Strategy — Vayu Infra Lead-to-Site-Visit Automation

> **Current Phase Notice**: Phase 1 mock workflows ([`WF-00`–`WF-06`](../03_BUSINESS_LOGIC/WORKFLOW_CATALOG.md)) are built as **inactive drafts (`active: false`)** using synthetic mock Code nodes (`ADR-006`). Phase 1 local synthetic end-to-end webhook tests (`Executions 74–87` pre-downgrade; `Executions 88–101` post-`2.36.7` `typeVersion` fix) have been executed and passed under temporary isolated activation, with all workflows deactivated immediately afterward. **Phase 2 live integrations remain BLOCKED** pending prerequisites in [OPEN_QUESTIONS_AND_DECISIONS.md](../07_DECISIONS/OPEN_QUESTIONS_AND_DECISIONS.md).

---

## 1. Testing Pyramid & Verified n8n MCP Tool Mapping

| Test Layer | Objective | n8n MCP Tooling | Prerequisites / Constraints |
| :--- | :--- | :--- | :--- |
| **1. Node-Level Static Validation** | Validate required parameters, node type versions, and expression syntax per node | `validate_node` (`mode="minimal"` during build, `mode="full"` before save) | Local MCP tool; works offline without live API |
| **2. Workflow Graph & Expression Validation** | Validate full workflow structure, connections (including AI ports), and expressions | `validate_workflow` (local JSON) & `n8n_validate_workflow` (instance workflow by ID; `profile="runtime"` -> `profile="strict"`) | `n8n_validate_workflow` requires live n8n API auth |
| **3. Pinned / Isolated Execution** | Test workflow transformation and branching with deterministic synthetic `pinData` | `n8n_test_workflow` (`method="prepare"` then `method="pinned"`) | Requires `N8N_MCP_ACCESS_TOKEN` + n8n >= `2.34` + user consent for `availableInMCP`. **Warning**: non-pinned nodes (`Code`, `Set`, `If`, credential-free I/O) execute for real |
| **4. Triggered / Sandbox Integration Testing** | Exercise end-to-end trigger flows against non-production / sandbox endpoints | `n8n_test_workflow` (`method="auto"` / `"trigger"` for webhook/form/chat; `method="direct"`, `executionMode="manual"`) | HTTP triggers require workflow active; `direct` requires `N8N_MCP_ACCESS_TOKEN`. **Confirm target is sandbox before running** |
| **5. Execution Inspection & Error Path Verification** | Verify intermediate item payloads, branch coverage, and error triggers | `n8n_executions` (`action="list"`, `action="get"` with `mode="preview"` / `"summary"` / `"error"`) | Requires live n8n API auth |
| **6. AI Evaluation & Regression** *(if AI in scope)* | Validate structured output compliance, refusal guardrails, and prompt stability | `n8n_evaluations` (if n8n >= `2.30`/`2.32`) or fixture-based replay | `PENDING CONFIRMATION` depending on AI scope & n8n version |
| **7. Business UAT Sign-off** | Verify outputs match original Vayu Infra business rules (`BRULE-*`) | Manual & automated fixture scenarios against `09_SOURCE_DOCUMENTS/` | Requires confirmed rules & stakeholder sign-off (`PENDING CONFIRMATION`) |

---

## 2. Mandatory Test Categories

Every workflow must pass test cases covering:
1. **Happy Path**: Valid synthetic lead progressing through intended branch transitions.
2. **Boundary & Normalization Cases**: Missing optional fields, whitespace, phone/email formatting edge cases (`PENDING CONFIRMATION` exact format rules).
3. **Duplicate / Idempotency Cases**: Re-sending the exact same event ID / webhook payload must **not** create duplicate records or duplicate outbound notifications.
4. **Business Rule Edge Cases**: After-hours arrival, holiday handling, opt-out / DND flag set, unqualified lead, reschedule/cancellation cutoff (`PENDING CONFIRMATION` exact rules).
5. **Failure & Recovery Cases**: Simulated `401`, `429`, `5xx`, timeout, or malformed downstream response routing cleanly to `WF-00` Error Handler without silent data loss.
6. **AI Safety Cases** *(if AI enabled)*: Prompt injection attempt inside lead notes/chat message, out-of-scope pricing/availability question, malformed JSON fallback.

---

## 3. Synthetic Test Data & Environment Rules

- **Zero Real PII**: Test payloads and fixtures must contain strictly synthetic placeholder names, fake phone numbers, and dummy domains (e.g., `example.com`). Never copy production customer records into tests or docs.
- **No Production Side Effects**: Never run `executionMode="production"` tests or send messages to real customer numbers or live production CRM pipelines unless explicitly approved in an isolated UAT window.
- **Test Environments (`PENDING CONFIRMATION`)**: Availability of dedicated sandbox CRM, test WhatsApp/messaging numbers, and staging n8n environment is currently `PENDING CONFIRMATION`.

---

## 4. Release Sign-Off Gate

No workflow transitions to active production status until:
- `n8n_validate_workflow` passes with `profile="strict"` and zero unresolved errors.
- All applicable test scenarios pass with recorded execution IDs verified via `n8n_executions`.
- `n8n_audit_instance` reports zero critical security findings on the workflow.
- Business Owner / Sales Lead UAT sign-off is documented (`PENDING CONFIRMATION`).

---

## 5. Phase 1 Synthetic Test Execution Record (Local Isolated Mock Run)

- **Environment**: Local Docker n8n instance (`http://localhost:5678`) — temporary activation approved strictly for `WF-01` through `WF-06` (`active: false` restored after testing; `WF-00` and all 6 pre-existing workflows remained `active: false` and untouched).
- **Safety Verification**: Audited all nodes in `WF-01`–`WF-06` prior to activation — `webhook`, `executeWorkflowTrigger`, `code`, `if`, `switch`, and `executeWorkflow` only; zero external HTTP/messaging/CRM nodes, zero attached credentials, and local-only `/webhook/vayu-infra-mock/*` paths. Strictly synthetic customer payloads (`Test ...`, `+910000000001`..`+910000000011`, `MOCK-*`) were used.
- **Pre- & Post-Test Remediation**:
  1. Restored [`WF-01`](../08_N8N_WORKFLOWS/WF-01_lead-intake-dedup.json) (`bQo55uWNlxM0N19j`) after detecting UI browser state drift prior to testing (and once more after UI auto-save cleared `?` node parameters prior to the UI version downgrade).
  2. Downgraded `If` (`2.4` -> `2.3`), `Switch` (`3.5` -> `3.4`), `Webhook` (`2.2` -> `2.1`), `Execute Sub-workflow` (`1.4` -> `1.2`), `Execute Workflow Trigger` (`1.3` -> `1.1`), `Schedule Trigger` (`1.4` -> `1.3`), and `Set` (`3.5` -> `3.4`) across [`WF-00`–`WF-06`](../08_N8N_WORKFLOWS/) to match the local n8n `2.36.7` instance's supported typeVersions, and temporarily activated dependencies bottom-up during testing (`WF-06 -> WF-05 -> WF-04 -> WF-03 -> WF-02 -> WF-01`).
- **Strict Validation**: `n8n_validate_workflow(profile="strict")` passed (`valid: true`, `errorCount: 0`, `invalidConnections: 0`) for `WF-00` through `WF-06`.
- **Executed Synthetic Test Runs (Latest Post-Downgrade Run `88–101`, plus Initial Run `74–87`; All `status: "success"`, `finished: true`)**:

| Test # | Scenario | Entry Workflow | Latest Exec ID(s) *(Initial)* | Key Verified Output / Status |
| :--- | :--- | :--- | :--- | :--- |
| 1 | New lead intake | `WF-01` | `88` *(`74`)* | `crm_action: "CREATED_NEW_LEAD"`, `welcome_message: "Welcome! Are you looking for a plot or an apartment?"`, `status: "WELCOME_SENT_AWAITING_PREFERENCE_REPLY"` |
| 2 | Duplicate phone detection | `WF-01` | `89` *(`75`)* | `phone_exists_in_crm: true`, `existing_lead_id: "MOCK-CRM-EXISTING-99"`, `crm_action: "MERGED_INTO_EXISTING_LEAD"` |
| 3 | `STOP` opt-out | `WF-02` | `90` *(`76`)* | `opt_out_stop: true`, `status: "OPTED_OUT_STOP"`, `action: "REMOVED_FROM_ALL_SEQUENCES"` |
| 4 | Global 1 msg/day restriction | `WF-04` | `91` *(`77`)* | `nurture_action: "DEFER_DAILY_CAP"`, `status: "DEFERRED_DAILY_CAP_1_PER_DAY"`, `outbound_sent: false` |
| 5 | Hot + Cold routing | `WF-01` -> `WF-02` -> `WF-03` | `92`, `93`, `94` *(`78`, `79`, `80`)* | `route_quadrant: "HOT_COLD"`, `bot_sequence_suppressed: true`, `sales_manager_notified: true`, `status: "HOT_COLD_SALES_MANAGER_PERSONAL_FOLLOWUP_ACTIVE"` |
| 6 | Standard + Cold nurture | `WF-03` -> `WF-04` | `95`, `96` *(`81`, `82`)* | `route_quadrant: "STANDARD_COLD"`, `nurture_action: "SEND_NEXT_STEP"`, `nurture_step: 1`, `status: "NURTURE_STEP_1_SENT"` |
| 7 | `Maybe` post-visit follow-up task | `WF-06` | `97` *(`83`)* | `status: "MAYBE_CRM_MANAGER_TASK_CREATED"`, `task_due_days: "3-5"`, `automated_lead_message_sent: false` |
| 8 | First no-show | `WF-06` | `98` *(`84`)* | `status: "NO_SHOW_RESCHEDULE_PROMPT_SENT"`, `max_attempts: 1`, `next_if_no_response: "long_term_nurture"` |
| 9 | Repeat no-show | `WF-06` | `99` *(`85`)* | `status: "REPEAT_NO_SHOW_HANDED_TO_SALES_MANAGER"`, `human_judgment_required: true` |
| 10 | Human escalation after 2 clarification attempts | `WF-02` | `100` *(`86`)* | `completeness_state: "AI_CONFUSION_OUT_OF_SCOPE"`, `transfer_target: "MOCK_DEDICATED_SUPPORT"`, `urgent_callback_task: true`, `status: "URGENT_CRM_CALLBACK_TASK_CREATED"` |
| Bonus | `WF-05` visit booking smoke test | `WF-05` | `101` *(`87`)* | `visit_id: "MOCK-VISIT-1794344965884"`, `status: "VISIT_BOOKED_PRE_VISIT_CHECK_SCHEDULED"` |


