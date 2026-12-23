# Project Overview — Vayu Infra Lead-to-Site-Visit Automation

## 1. Purpose

This project establishes an automated **Lead-to-Site-Visit** pipeline for **Vayu Infra** orchestrated on a **self-hosted n8n instance** and developed/managed through the **n8n Model Context Protocol (MCP)** integration.

Before any n8n workflow nodes are constructed, this knowledge base defines the verified project context, architectural boundaries, data contracts, integration checklists, testing gates, operational controls, and unresolved source gaps.

---

## 2. Project Scope Boundary

### Confirmed Scope
- **Domain**: Automating the lifecycle from initial **Lead** acquisition through **Site Visit** coordination for **Vayu Infra**.
- **Orchestration Engine**: Self-hosted **n8n**.
- **Authoring / Management Interface**: Connected **n8n MCP** server (`n8n-mcp`) within the Antigravity workspace.
- **Current Deliverable Gate**: Complete knowledge base setup prior to workflow implementation.

### Scope Details Confirmed vs. Pending
- **Business Vertical & Projects (Partially Confirmed)**: Real-estate / property portfolio (`plot` / `apartment` in `Vayu Infra Workflow.pdf` p.1; `Villa`, `Apartment`, `Plot` inventory in `Screenshot 2026-11-11 003952.png`; authoritative live project catalog `PENDING CONFIRMATION`).
- **Entry & Exit Boundaries (`Vayu Infra Workflow.pdf` pp.1, 3)**: Entry via 5 inbound lead channels (`Walk-in / Referral`, `Facebook / Instagram Ads`, `Property Portals`, `Direct WhatsApp Inbound`, `Website Enquiry Form`); scope explicitly ends at **handoff to Sales Manager for closing/booking** (`Vayu Infra Workflow.pdf` p.3).

---

## 3. Confirmed Baseline vs. Assumptions & Unknowns

| Area | Confirmed / Evidenced Fact | Unconfirmed / Selected / Pending | Status |
| :--- | :--- | :--- | :--- |
| **Organization & Agency** | Client: **Vayu Infra**; Workflow prepared by **Xatream Hub AI Tech** (`Vayu Infra Workflow.pdf` pp.1–3) | Exact legal entity, DLT registration status (`vayu infra cost list.pdf` p.2), and final project catalog | `PARTIALLY CONFIRMED` |
| **Business Process** | 3-page Lead-to-Site-Visit workflow documented in `09_SOURCE_DOCUMENTS/Vayu Infra Workflow.pdf` (pp.1–3) | Exact scoring thresholds (`Hot/Standard`, `Warm/Cold`), retry spacing, SLA alignment (`24-48h` vs. `2h`), and approved templates | `PARTIALLY CONFIRMED` |
| **Orchestration Platform** | Self-hosted n8n selected (`http://localhost:5678/api/v1` configured in MCP) | `vayu infra cost list.pdf` p.1 prices a `10k exec / 20 concurrent` plan (€60/mo); hosting topology `PENDING CONFIRMATION` | `SELECTED / PENDING` |
| **MCP Control Plane** | `n8n-mcp` v`2.96.1` (`stdio`, Node `v22.21.1`, `win32`); Public API authenticated (`6` non-Vayu workflows, `1` Gemini credential, `0` tags, `0` tables) | `N8N_MCP_ACCESS_TOKEN` not configured (`officialMcp.configured: false`) | **API CONNECTED / READY FOR MOCKS** |
| **CRM / System of Record** | Screenshots show **SmartHeart CRM & PORTFOLIO** UI (`003852`–`003952.png`); cost PDF notes `Ghl wp integration:- $10` | Whether backend is GoHighLevel, custom frontend, or mockup; API access & schema unavailable | `PENDING VALIDATION` |
| **Messaging / Voice / AI** | WhatsApp + `Sarvam AI` (voice ₹3.50/min) + `Exotel` (telephony ₹0.50–1/min) + `GPT` ($5 balance) cited in sources | `Sarvam`/`Exotel` selected in planning (`OPEN_QUESTIONS_AND_DECISIONS.md`); `7353` SIM vs. Exotel, WhatsApp BSP, and credentials `BLOCKED` | `SELECTED / BLOCKED` |

---

## 4. Observed Environment & MCP Baseline

Observed directly via read-only n8n MCP inspection at project initialization:

- **MCP Server**: `n8n-mcp` version `2.96.1` (upstream update notice: `2.102.0`), running in `stdio` mode on Windows (`win32`, Node `v22.21.1`).
- **Configured API Target**: `N8N_API_URL=http://localhost:5678/api/v1` with `N8N_API_KEY` present (`***configured***`).
- **Health Check (`mode="status"` & `mode="diagnostic"`)**: Confirmed reachable on `http://localhost:5678/api/v1` (`connected: true`, `438ms`), hosted locally via Docker Desktop container `businesslens-n8n` (`n8nio/n8n:latest`, port `5678:5678`).
- **Authenticated Public API Probes (`11 Nov 2026` — CONNECTED)**:
  - `n8n_list_workflows`: **6** existing inactive workflows (none Vayu Infra `[VI-L2SV]`): `Business Lens AI` (`6LytZs8uXYiqrudA`, 99 nodes), `Business Lens AI` (`txAeAujuYr6kUvVk`, 106 nodes), `My workflow` (`SJYOsguwyPZKkJX5`, 2 nodes), `My workflow 2` (`8hGmpfjbXQDjW0vo`, 2 nodes), `AI Social Media` (`cN9zMQFQMqb1ohcu`, 0 nodes), and `Client Lead Intake & Smart Routing Engine` (`gMWoe1ggXcwxbBCl`, 0 nodes). All unrelated workflows must remain untouched.
  - `n8n_list_catalog`: Personal project `Personal` (`HGa6viyMy2PZZUbj`, `teamProjectsEnabled: false`), `0` tags.
  - `n8n_manage_credentials`: `1` existing credential (`KHRbigPamucJiPJR` — `Google Gemini(PaLM) Api account`, type `googlePalmApi`); zero credentials exist for CRM, WhatsApp, Sarvam, Exotel, OpenAI/GPT, or Google Calendar.
  - `n8n_manage_datatable`: `0` Data Tables.
- **Official Instance-Level MCP**: `officialMcp.configured: false` (`N8N_MCP_ACCESS_TOKEN` is not set). Features requiring it (`n8n_manage_agents`, `n8n_explore_node_resources`, Data Table column edits, and `n8n_test_workflow` `prepare`/`pinned`/`direct` modes) are currently unavailable.

---

## 5. Stakeholders & Ownership (`PENDING CONFIRMATION`)

| Role | Responsibility | Assigned Person / Team | Status |
| :--- | :--- | :--- | :--- |
| Business Owner / Sponsor | Approves business rules, SLAs, messaging copy, and UAT sign-off | `PENDING CONFIRMATION` | `PENDING CONFIRMATION` |
| Sales / Presales Lead | Confirms lead qualification, routing, and site-visit SOPs | `PENDING CONFIRMATION` | `PENDING CONFIRMATION` |
| Lead AI Automation Architect | Owns architecture, n8n workflow design, rules, and documentation | Assigned AI Architect (current session) | Confirmed (Design Phase) |
| Infrastructure / DevOps Owner | Owns self-hosted n8n hosting, API keys, backups, TLS, and uptime | `PENDING CONFIRMATION` | `PENDING CONFIRMATION` |
| Security / Compliance Owner | Reviews PII handling, opt-out compliance, and credential governance | `PENDING CONFIRMATION` | `PENDING CONFIRMATION` |

---

## 6. Next Prerequisites Before Development

1. Audit and reconcile `09_SOURCE_DOCUMENTS/` (2 PDFs, 4 CRM screenshots) — **Audited 11 Nov 2026**; see remaining gaps in [OPEN_QUESTIONS_AND_DECISIONS.md](../07_DECISIONS/OPEN_QUESTIONS_AND_DECISIONS.md).
2. Verify `N8N_API_KEY` authentication and audit existing n8n instance state (`OQ-027` / `BLK-002`) — **Resolved 11 Nov 2026** (`6` unrelated inactive workflows, `0` Vayu Infra workflows).
3. Obtain explicit go-ahead for **Phase 1 mock-data workflow creation** (`ADR-006`), and resolve external CRM/telephony/WhatsApp/Sarvam blockers (`BLK-003`–`BLK-010`) before Phase 2 live integrations.
