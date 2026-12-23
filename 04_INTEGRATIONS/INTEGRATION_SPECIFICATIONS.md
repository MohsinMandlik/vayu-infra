# Integration Specifications — Vayu Infra Lead-to-Site-Visit Automation

> **Strict Readiness Notice (Reconciled 11 Nov 2026)**: Documenting a tool or provider mentioned in `09_SOURCE_DOCUMENTS/` or selected in `OPEN_QUESTIONS_AND_DECISIONS.md` does **NOT** make that integration ready. **Zero external integrations currently have verified API endpoints, credentials, or sandbox access.** Never invent URLs, fields, or tokens.

---

## 1. Observed Control-Plane Integration (n8n MCP)

| Property | Observed Value (Re-verified 11 Nov 2026) | Status / Notes |
| :--- | :--- | :--- |
| **MCP Package** | `n8n-mcp` v`2.96.1` (`latest`: `2.102.0`), `stdio` mode, Node `v22.21.1`, `win32` | Active (local node/template/validation tools operational) |
| **Configured Target URL** | `http://localhost:5678/api/v1` (`N8N_API_URL`) | Docker Desktop container `businesslens-n8n` (`n8nio/n8n:latest`, `5678:5678`) is running and reachable (`connected: true`, `438ms`). Note: `vayu infra cost list.pdf` p.1 budgets `€60/mo` for 10k executions (conflict `OQ-034`) |
| **Public API Key (`N8N_API_KEY`)** | Configured (`***configured***`) | **CONNECTED (Verified 11 Nov 2026)**: `n8n_list_workflows` (`6` unrelated inactive workflows), `n8n_list_catalog` (`1` Personal project `HGa6viyMy2PZZUbj`, `0` tags), `n8n_manage_credentials` (`1` `googlePalmApi` credential only), `n8n_manage_datatable` (`0` tables) |
| **Instance-Level Official MCP** | `N8N_MCP_ACCESS_TOKEN` not configured (`officialMcp.configured: false`) | Tools requiring it (`n8n_manage_agents`, `n8n_explore_node_resources`, Data Table columns, `n8n_test_workflow` `prepare`/`pinned`/`direct`) are unavailable |

---

## 2. External Integration Inventory (`All External APIs Blocked / Pending Access`)

| ID | Category | Source Evidence / Selection | Auth & Credentials | Endpoints & Schema | Readiness Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `INT-01` | **Inbound Lead Sources** | `Workflow PDF p.1` (Walk-in/Referral, FB/IG Ads, Portals, Direct WhatsApp, Website Form); `003932.png` (`99Acres`, `Website Organic`, `Meta/IG`, `WhatsApp Bot`) | `PENDING (`OQ-003`)` | `PENDING (`OQ-003`, `OQ-028`)` | **NOT READY** (Intake path CRM-first vs. direct n8n webhook unconfirmed) |
| `INT-02` | **CRM / System of Record** | Screenshots: `SmartHeart CRM & PORTFOLIO` (`003852`–`003952.png`); Cost PDF p.1: `Ghl wp integration:- $10`; `ADR-003` (Reuse existing CRM) | `BLOCKED (`OQ-005`, `OQ-006`)` | `BLOCKED (`OQ-004`, `OQ-007`)` | **BLOCKED** (True SmartHeart/GHL architecture, API keys & field schema unknown) |
| `INT-03` | **WhatsApp Business Messaging** | `Workflow PDF pp.1,3`; Cost PDF p.1 (Marketing `₹0.8631`, Utility `₹0.1150`, Auth `₹0.1150`, Service `Free till oct`, `Ghl wp integration:- $10`) | `BLOCKED (`OQ-010`)` | `PENDING (`OQ-010`–`012`)` | **BLOCKED** (BSP/provider, approved sender number, & Meta templates unconfirmed) |
| `INT-04` | **Voice AI Agent (`Sarvam AI`)** | **SELECTED (`ADR-004`)**; Cost PDF p.1 (`Sarvam STT+LLM+TTS -> ₹3.50/min`). 5 languages confirmed (16 Nov 2026): English (Primary), Kannada, Hindi, Telugu, Tamil | `BLOCKED (`OQ-015`)` | `BLOCKED (`OQ-015`, `OQ-017`)` | **BLOCKED** (Languages confirmed; no Sarvam account, API key, endpoints, or approved script) |
| `INT-05` | **Cloud Telephony (`Exotel`)** | **SELECTED (`ADR-005`)**; Cost PDF p.2 (`telephony/Exotel -> ₹0.50–1/min`, check `7353` SIM vs. Exotel) | `BLOCKED (`OQ-016`)` | `BLOCKED (`OQ-016`, `OQ-019`)` | **BLOCKED** (`7353` SIM vs. Exotel unconfirmed; no account/SID/token) |
| `INT-06` | **LLM API (`GPT` / OpenAI)** | Cost PDF p.1 (`LLM api: gpt:- $5 (balance)`); `ADR-007` (bounded NLU/NLG) | `PENDING (`OQ-034`)` | `PENDING (`OQ-034`)` | **NOT READY** (OpenAI model, API key ownership, & prompt store unconfirmed) |
| `INT-07` | **Site-Visit Calendar** | `003852.png` (`Google Calendar` header button + `Calendar` module); `Workflow PDF p.3` slot confirmation | `PENDING (`OQ-023`)` | `PENDING (`OQ-023`, `OQ-024`)` | **NOT READY** (Authoritative Google Calendar vs. CRM/GHL calendar API unconfirmed) |
| `INT-08` | **SMS / DLT Notification Channel** | Cost PDF p.2 (`DLT registration under Vayu's business name`); `003952.png` (`Trigger SMS & GPS confirm link`) | `PENDING (`OQ-032`)` | `PENDING (`OQ-032`)` | **CONDITIONAL / UNCONFIRMED** (Absent in `Workflow PDF`; DLT & SMS scope unconfirmed) |
| `INT-09` | **Internal Alerts & Audit/DLQ** | `Workflow PDF pp.1–3` (Manager escalation alerts, manual check flags, urgent callback task) | `PENDING` | `PENDING` | **NOT READY** (Alert transport & DLQ storage unconfirmed) |

---

## 3. Mandatory Integration Onboarding Contract

Before transitioning any `INT-0x` from **Mock (`ADR-006`)** to **Live Phase 2**, complete all items via [.agents/skills/api-integrator/SKILL.md](../.agents/skills/api-integrator/SKILL.md):
1. **Verified Vendor & Account Access**: Confirm live credentials/sandbox availability (`OQ-005`, `OQ-010`, `OQ-015`, `OQ-016`).
2. **n8n Node & Credential Schema**: Verify native node (`search_nodes` + `get_node`) vs. `HTTP Request`, and run `n8n_manage_credentials(action="getSchema")`. Store secrets strictly in n8n Credentials.
3. **Confirmed Endpoints & Schemas**: Document official URLs, HTTP methods, pagination, custom field IDs, and timezone rules (`IST / Asia/Kolkata` assumed vs. confirmed).
4. **Webhook Security**: Document HMAC/header signature verification and challenge-response validation on n8n public HTTPS URL (`OQ-028`).
5. **Rate Limits, Retries & Idempotency**: Document rate caps, `429` retry handling, and deterministic idempotency keys.
