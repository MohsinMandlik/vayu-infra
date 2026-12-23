# Vayu Infra — Open Questions and Decisions

**Project:** Vayu Infra Lead-to-Site-Visit Automation  
**Prepared by:** Xatream Hub AI Tech  
**Last Updated:** 11 November 2026  
**Document Status:** Working Draft — Pending Client Validation

---

# 1. Purpose

This document tracks:

1. Confirmed technical decisions.
2. Business requirements documented in the original Vayu Infra workflow.
3. Questions requiring clarification from Xatream Hub or Vayu Infra.
4. Technical blockers preventing implementation.
5. Decisions that must not be made without client approval.

The purpose is to prevent developers and AI agents from inventing requirements, making unauthorized architecture changes, or implementing incorrect business logic.

## 1.1 Status Definitions

| Status | Meaning |
|---|---|
| CONFIRMED | Explicitly established by the user or supported by an approved source. |
| SELECTED | A technical option selected for implementation, pending access or validation. |
| PENDING | Requires clarification or approval. |
| BLOCKED | Cannot proceed because a dependency is unavailable. |
| IN PROGRESS | Currently being investigated or implemented. |
| IMPLEMENTED | Completed and verified. |
| REJECTED | Explicitly ruled out. |

---

# 2. Confirmed Project Context

The following information has been established during project planning.

| ID | Item | Current Understanding | Source / Provenance | Status |
|---|---|---|---|---|
| CTX-001 | Client | Vayu Infra | `Vayu Infra Workflow.pdf` pp.1–3; `vayu infra cost list.pdf` p.2 | CONFIRMED (Source-Evidenced) |
| CTX-002 | Development Agency | Xatream Hub AI Tech | `Vayu Infra Workflow.pdf` pp.1–3 header | CONFIRMED (Source-Evidenced) |
| CTX-003 | Automation Platform | Self-hosted n8n (`http://localhost:5678/api/v1`) vs. Cost PDF `10k exec / 20 concurrent (€60/mo)` | Selected in planning (`ADR-001`); cost plan in `vayu infra cost list.pdf` p.1 | SELECTED (Hosting Tier Conflict — `OQ-034`) |
| CTX-004 | Development Environment | Google Antigravity IDE | Planning session constraint | CONFIRMED (User/Dev Environment) |
| CTX-005 | n8n Integration | Antigravity connected through `n8n-mcp` v`2.96.1` | Observed MCP diagnostics (`N8N_API_KEY` authenticated 11 Nov 2026) | CONFIRMED (Public API Connected; `N8N_MCP_ACCESS_TOKEN` unset) |
| CTX-006 | Intended CRM | Screenshots show `SmartHeart CRM & PORTFOLIO`; Cost PDF notes `Ghl wp integration:- $10`; Workflow PDF cites `CRM` | `003852`–`003952.png`; `vayu infra cost list.pdf` p.1; `Vayu Infra Workflow.pdf` pp.1–3 | PENDING VALIDATION (`OQ-004`) |
| CTX-007 | Voice AI Provider | Sarvam AI (STT+LLM+TTS, `₹3.50/min`) | Costed option in `vayu infra cost list.pdf` p.1; technical selection (`ADR-004`) | SELECTED (Tech Selection — Client Approval & API Blocked) |
| CTX-008 | Telephony Provider | Exotel (`₹0.50–1/min`) | Proposed option in `vayu infra cost list.pdf` p.2 (explicitly asks to check `7353` SIM vs. Exotel); `ADR-005` | SELECTED (Pending Client Confirmation on `7353` & Setup) |
| CTX-009 | Workflow Development | Use mock data until client credentials are available | Planning session constraint (`ADR-006`) | CONFIRMED (Planning Policy) |
| CTX-010 | Project Deadline | One-week implementation target | Planning session target (not in `09_SOURCE_DOCUMENTS/`) | CONFIRMED (Planning Target) |
| CTX-011 | Existing CRM | Reuse existing CRM rather than rebuilding it | Planning direction (`ADR-003`) aligned with `Vayu Infra Workflow.pdf` CRM assumptions | CONFIRMED AS PROJECT DIRECTION (API Unknown) |
| CTX-012 | Workflow Activation | Production activation requires explicit approval | Planning governance rule | CONFIRMED (Governance Rule) |

**Important:** A selected provider is not the same as a completed integration. API access, account configuration, pricing and technical compatibility still need verification.

---

# 3. Confirmed Business Requirements from the Original Workflow

The following requirements are stated in the original Vayu Infra Lead-to-Site-Visit Automation Workflow document.

They should be preserved during implementation.

| ID | Requirement | Description | Source Reference |
|---|---|---|---|
| BR-001 | Multiple Lead Sources | Leads originate from Walk-in / Referral, Facebook / Instagram Ads, Property Portals, Direct WhatsApp Inbound, and Website Enquiry Form. | `Vayu Infra Workflow.pdf`, p.1 |
| BR-002 | Location Capture | Offer broad-zone quick-reply options first; match free-text area/landmark entries against per-project `"nearby area"` tags in CRM; unresolved cases enter AI-confusion handoff. | `Vayu Infra Workflow.pdf`, p.1 |
| BR-003 | Lead Deduplication | Check CRM by phone number; merge/update existing lead or create new lead with `Name`, `Phone`, `Source`, and `Campaign/Ad`. | `Vayu Infra Workflow.pdf`, p.1 |
| BR-004 | Missing Name Collection | Ask for the customer's name during the welcome exchange when unavailable (e.g., direct WhatsApp inbound). | `Vayu Infra Workflow.pdf`, p.1 |
| BR-005 | WhatsApp Welcome | Send instant WhatsApp welcome + opener immediately regardless of time of day (`"Welcome! Are you looking for a plot or an apartment?"`) offering chat vs. speak with us. | `Vayu Infra Workflow.pdf`, p.1 |
| BR-006 | Customer-Requested Calls | Initiate AI voice qualification immediately when the customer selects `Call`. | `Vayu Infra Workflow.pdf`, p.1 |
| BR-007 | Call Retry | If unanswered, retry `2x` queued to next business-hour slots (`9am-9pm`), then fall back to WhatsApp text qualification if still unanswered. | `Vayu Infra Workflow.pdf`, p.1 |
| BR-008 | WhatsApp Qualification | Capture `property type`, `location`, `budget`, `purpose`, `timeline`, and `visit-readiness`. | `Vayu Infra Workflow.pdf`, p.1 |
| BR-009 | Qualification Completeness | `None` -> 2 gentle nudges (`1/day max`) -> Unqualified nurture list (generic updates only, no personalization); `Partial` -> if `budget + location` both captured, tag `best-effort match` and proceed, else re-ask missing fields; `Full` -> save to CRM. | `Vayu Infra Workflow.pdf`, p.1 |
| BR-010 | Clarification Limit | Escalate when lead asks outside AI scope OR AI cannot understand after `2 clarify attempts`. | `Vayu Infra Workflow.pdf`, p.1 |
| BR-011 | Human Handoff | Attempt live transfer to dedicated support person; if unanswered, send graceful holding reply and create urgent CRM callback task (with target response time set). | `Vayu Infra Workflow.pdf`, p.1 |
| BR-012 | Project Matching | Match `budget + location + type` against live project list in CRM and share matched project(s) with lead. | `Vayu Infra Workflow.pdf`, p.2 |
| BR-013 | No-Match Handling | Flag unmatched leads to Sales / CRM Manager for manual review (waitlist, alternatives, or drop) and give graceful holding reply (no overpromising). | `Vayu Infra Workflow.pdf`, p.2 |
| BR-014 | Lead Scoring | Score qualified leads on `Intent (Hot / Standard)` x `Visit-readiness (Warm / Cold)`. | `Vayu Infra Workflow.pdf`, p.2 |
| BR-015 | Lead Routing | Route quadrants: `Hot+Warm` (Priority track), `Hot+Cold` (Sales Manager personal follow-up, **no bot sequence**), `Standard+Warm` (Normal visit scheduling), `Standard+Cold` (Automated nurture sequence). | `Vayu Infra Workflow.pdf`, p.2 |
| BR-016 | Assignment | Auto-assign leads to CRM Manager / Sales Manager by region and availability. | `Vayu Infra Workflow.pdf`, p.2 |
| BR-017 | Untouched Lead Escalation | Scheduled n8n check for leads untouched in CRM for `24–48h` and send escalation alert to manager *(conflicts with `003952.png` UI `> 2 hrs` / `> 24 hrs` — see `OQ-031`)*. | `Vayu Infra Workflow.pdf`, p.2 |
| BR-018 | Automated Nurturing | Run 5-step WhatsApp sequence for `Standard+Cold` (`max 1 msg/day`: link/brochure, time-to-visit check, call offer, soft interest nudge, soft close); positive reply -> Warm takeover; no response -> Long-term nurture + `3–6 month` soft revisit. | `Vayu Infra Workflow.pdf`, p.3 |
| BR-019 | Human Follow-up | `Hot+Cold` leads require personal Sales Manager call (no bot sequence); if visit agreed, hand over to CRM Manager. | `Vayu Infra Workflow.pdf`, pp.2–3 |
| BR-020 | Site Visit Scheduling | CRM Manager takes over pre-visit coordination: pre-visit call, invite family, confirm slot, mention free transport arranged. | `Vayu Infra Workflow.pdf`, p.3 |
| BR-021 | Visit Confirmation | Once booked, send confirmation + location/brochure + reminders to lead + salesperson; flag immediate send failures (e.g., invalid number) for CRM Manager manual check. | `Vayu Infra Workflow.pdf`, p.3 |
| BR-022 | Visit Reminders | Day-of/day-before: ask `Yes/No`; `Yes` -> proceeds; `No` -> reschedule flow; `No reply` -> 1 nudge -> still no reply -> escalate to CRM Manager for a call before visit. | `Vayu Infra Workflow.pdf`, p.3 |
| BR-023 | No-Show Handling | First no-show -> 1 automated reschedule attempt (`Yes` re-books, `No response` -> long-term nurture); repeat no-show -> Sales Manager human judgment. | `Vayu Infra Workflow.pdf`, p.3 |
| BR-024 | Post-Visit Feedback | Attended -> RM collects feedback on-site and sets `Outcome status` in CRM (`automation watches this field`). | `Vayu Infra Workflow.pdf`, p.3 |
| BR-025 | Maybe Outcome | For `"Considering" / discussing with family`, create a personal follow-up task for CRM Manager in `3–5 days` (**not an automated message to the lead**); CRM Manager updates status afterward. | `Vayu Infra Workflow.pdf`, p.3 |
| BR-026 | Interested Outcome | Send welcome message + welcome kit (standard brochure-level published info only) and hand over to Sales Manager for closing. | `Vayu Infra Workflow.pdf`, p.3 |
| BR-027 | Not Interested Outcome | Mark lead `Not interested` and move to long-term nurture list. | `Vayu Infra Workflow.pdf`, p.3 |
| BR-028 | STOP Handling | Immediately remove an opted-out / `"STOP"` contact from all active automated sequences at any stage. | `Vayu Infra Workflow.pdf`, pp.1, 3 |
| BR-029 | Message Frequency | `RULE: max 1 outbound message/day per lead across all sequences` *(scope boundaries pending `OQ-014`)*. | `Vayu Infra Workflow.pdf`, pp.1, 3 |
| BR-030 | Pricing Restrictions | Pricing, discounts, and payment-plan customization remain with Sales Manager personally. | `Vayu Infra Workflow.pdf`, p.3 |
| BR-031 | Revisit | Soft revisit after `3–6 months` (`"new project launched, interested?"`, not permanently closed). | `Vayu Infra Workflow.pdf`, p.3 |
| BR-032 | Scope Boundary | Automation and escalation monitoring end at the Sales Manager closing/booking handoff. | `Vayu Infra Workflow.pdf`, p.3 |
| BR-033 | CRM Visibility & Reassignment | Salespeople see only their own assigned leads and reassignment is admin-only (`[CRM setting -- outside automation scope]`). | `Vayu Infra Workflow.pdf`, p.2 |
| BR-034 | Consent & DLT Verification | Verify TRAI/DND consent lines on enquiry forms before go-live; complete DLT registration under Vayu's business name if commercial SMS is used. | `Vayu Infra Workflow.pdf`, p.1 + `vayu infra cost list.pdf`, p.2 |

**Source:** Audited against `09_SOURCE_DOCUMENTS/Vayu Infra Workflow.pdf` (pp.1–3) and `vayu infra cost list.pdf` (pp.1–2) on 11 Nov 2026. Exact operational thresholds, templates, and schemas remain tracked in Section 5 (`OQ-*`).

---

# 4. Technical & Planning Decisions *(Distinguishing Selections from Client Approvals)*

> **Audit Classification Rule**: `SELECTED` / `PLANNING` decisions below reflect **user/agency technical choices during planning**, not client-signed production approvals from Vayu Infra unless explicitly backed by client confirmation.

## ADR-001 — Automation Engine

**Decision:** Use self-hosted n8n *(note `OQ-034`: reconcile against `vayu infra cost list.pdf` p.1 `€60/mo` 10k-execution budget)*.

**Status:** SELECTED (User/Agency Technical Selection — Not Client-Signed-Off; n8n API Auth Blocked)

**Reason:**
- Central orchestration of lead processing.
- Integration between CRM, WhatsApp and voice services.
- Scheduling and follow-up automation.
- Error handling and workflow execution monitoring.

**Implementation instruction:**
Use the existing n8n instance once `OQ-027` API authentication is resolved. Do not create a separate automation platform without approval.

---

## ADR-002 — Development Environment

**Decision:** Use Google Antigravity IDE with the existing n8n MCP connection.

**Status:** CONFIRMED (User/Developer Tooling Decision)

**Implementation instruction:**
- Use Antigravity to inspect, create and validate n8n workflows through MCP.
- Use project documentation as the development reference.
- Validate workflows before testing.
- Do not modify unrelated workflows.
- Do not activate production workflows without approval.

---

## ADR-003 — CRM Strategy

**Decision:** Reuse the existing CRM (`SmartHeart CRM` UI / possible `GoHighLevel` integration per cost PDF) rather than building a replacement CRM.

**Status:** CONFIRMED AS PLANNING DIRECTION; TECHNICAL ARCHITECTURE & CLIENT ACCESS PENDING (`OQ-004`–`007`)

**Source Alignment:** `Vayu Infra Workflow.pdf` (pp.1–3) assumes an existing CRM with project `"nearby area"` tags, tasks, and outcome fields; `Screenshot 2026-11-11 003852`–`003952.png` display a CRM UI (`SmartHeart CRM & PORTFOLIO`), and `vayu infra cost list.pdf` p.1 notes `Ghl wp integration:- $10`.

**Implementation instruction:**
- Do not build a replacement CRM.
- Do not assume SmartHeart is definitely GoHighLevel based solely on UI appearance.
- Verify the actual CRM architecture and API capabilities (`OQ-004`–`007`).
- Use mock CRM responses until access is provided.

---

## ADR-004 — Voice AI Provider

**Decision:** Use Sarvam AI for voice AI with multilingual capability across 5 confirmed languages.

**Status:** SELECTED (User/Agency Technical Selection — Costed in `vayu infra cost list.pdf` p.1 at `₹3.50/min`; Client Approval & API Access Blocked)

**Implementation instruction:**
- Do not use GoHighLevel Voice AI as the selected voice solution.
- Supported languages confirmed by user (16 Nov 2026): **English (Primary)**, **Kannada**, **Hindi**, **Telugu**, and **Tamil**.
- Configure Sarvam AI models (STT `saaras:v2`, TTS `bulbul:v1`, Indic LLM) for code-switching, caller language detection, and English data extraction for CRM fields.
- Verify Sarvam API access and client-approved call script (`OQ-015`, `OQ-017`).
- Use mock responses until credentials are available.

---

## ADR-005 — Telephony Provider

**Decision:** Use Exotel for telephony.

**Status:** SELECTED (User/Agency Technical Selection — Proposed in `vayu infra cost list.pdf` p.2 at `₹0.50–1/min`, explicitly pending client confirmation on `7353` SIM vs. Exotel)

**Implementation instruction:**
- Verify Exotel account availability and whether `7353` is a normal SIM or cloud telephony (`vayu infra cost list.pdf`, p.2).
- Confirm the required phone number and call-routing configuration.
- Verify integration compatibility with Sarvam AI.
- Do not initiate real calls during development testing.

---

## ADR-006 — Mock-First Development

**Decision:** Begin Phase 1 workflow development using synthetic test data once n8n API authentication (`OQ-027`) is fixed.

**Status:** CONFIRMED (User/Agency Planning Policy — Not Client Integration Approval)

**Reason:**
Client-side integration credentials have not yet been provided.

**Implementation instruction:**
- Create mock lead records.
- Simulate CRM responses.
- Simulate WhatsApp delivery responses.
- Simulate voice-call outcomes.
- Test workflow branching and business rules.
- Replace mocks with real integrations after access is approved.

---

## ADR-007 — AI and Deterministic Logic Separation

**Decision:** Use AI for language understanding and deterministic workflow logic for business-critical decisions.

**Status:** SELECTED (User/Agency Architecture Principle — Aligned with `Vayu Infra Workflow.pdf` pp.1–3)

**Implementation direction:**

AI may assist with:
- Extracting customer requirements from messages.
- Understanding free-text location preferences.
- Classifying customer intent.
- Generating natural-language responses.

Deterministic n8n logic must control:
- Duplicate detection.
- Message-frequency limits (`1/day`).
- STOP and opt-out handling.
- Retry counts (`2x` call, `2` clarify, `2` gentle nudges, `1` no-show reschedule).
- Lead routing matrix (`Hot/Standard` x `Warm/Cold`).
- Workflow state transitions.
- Escalation rules (`24-48h` / pre-visit).
- Permission and approval checks.

AI must not independently override approved business rules.

---

# 5. Open Questions Register

The following questions require answers before the relevant production integration or business logic can be finalized.

## A. Source Documents and Business Requirements

### OQ-001 — Complete Source Documents

**Question:** Are there additional Vayu Infra SOPs, sales scripts, message templates or lead-handling documents?

**Source Audit Findings (11 Nov 2026):** Six files are now present in `09_SOURCE_DOCUMENTS/`: `Vayu Infra Workflow.pdf` (pp.1–3), `vayu infra cost list.pdf` (pp.1–2), and 4 CRM UI screenshots (`Screenshot 2026-11-11 003852.png`–`003952.png`). Missing: exact approved WhatsApp template IDs/copy, voice call scripts, regional routing table, and scoring thresholds.

**Owner:** Xatream Hub / Vayu Infra  
**Status:** PARTIALLY RESOLVED / PENDING  
**Impact:** Medium

### OQ-002 — Project and Property Catalogue

**Question:** Where is the authoritative list of projects, properties, prices, locations, availability and nearby-area tags?

**Source Audit Findings (11 Nov 2026):** `Screenshot 2026-11-11 003932.png` and `003952.png` display 5 Vayu/Nrutu projects (`Nrutu Phase 3` [Villa], `Vayu Greens` [Apartment], `Vayu Vista` [Plot], `Vayu Elite` [Villa], `Vayu Heights` [Apartment]) with unit counts (`Total`, `Available`, `Booked`, `Sold`), while `003912.png`–`003932.png` also display sample projects (`The Grand Sapphire`, `SmartHeart Serene Greens`, `Skyline Heights Tower B`, `The Pinnacle Commercial`) and identical placeholder `₹ 1.24 Cr` revenue. Authoritative live project catalog, pricing, and per-project `"nearby area"` tags (`Vayu Infra Workflow.pdf` p.1) remain missing.

**Owner:** Vayu Infra  
**Status:** PARTIALLY RESOLVED / PENDING (BLOCKED FOR LIVE MATCHING)  
**Impact:** Critical

### OQ-003 — Lead Source Configuration

**Question:** Which lead sources are already connected to SmartHeart CRM, and which require new integrations?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` p.1 specifies 5 sources (`Walk-in / Referral`, `Facebook / Instagram Ads`, `Property Portals`, `Direct WhatsApp Inbound`, `Website Enquiry Form`). `003932.png` Source Share lists `Website Organic`, `Meta / Instagram`, `WhatsApp Bot`, `Portals (99Acres)`, `Others`, and `003952.png` shows `Walk-in`. Missing: which sources already sync into CRM vs. need new n8n webhook integrations.

**Owner:** Xatream Hub / Vayu Infra  
**Status:** PARTIALLY RESOLVED / PENDING  
**Impact:** High

---

## B. CRM and SmartHeart

### OQ-004 — CRM Architecture

**Question:** Is SmartHeart a white-labelled GoHighLevel account, or a custom frontend integrated with GoHighLevel?

**Source Audit Findings (11 Nov 2026):** Screenshots `003852`–`003952.png` show a UI branded `SmartHeart CRM & PORTFOLIO` with demo-like dates (`May 20–26, 2024`) and placeholder `₹ 1.24 Cr` figures; `vayu infra cost list.pdf` p.1 notes `Ghl wp integration:- $10`. Neither proves whether SmartHeart is a GHL white-label, custom app, or UI mockup.

**Owner:** Xatream Hub  
**Status:** PENDING (Do not assume GoHighLevel from UI alone)  
**Impact:** Critical

### OQ-005 — GHL Sub-account Access

**Question:** Will we receive access to the correct GoHighLevel / SmartHeart sub-account?

**Source Audit Findings (11 Nov 2026):** No CRM account access, credentials, or environment details exist in `09_SOURCE_DOCUMENTS/`.

**User Status Update (16 Nov 2026):** Client will provide CRM access at a later stage. Workflows remain safely isolated with mock CRM nodes until credentials and sub-account are handed over.

**Owner:** Xatream Hub / Vayu Infra  
**Status:** PENDING CLIENT HANDOVER (Scheduled for later delivery)  
**Impact:** Critical

### OQ-006 — API Permissions

**Question:** Will the provided account have permission to read and update contacts, opportunities, custom fields, tasks, calendars and other required CRM resources?

**Source Audit Findings (11 Nov 2026):** Only UI screenshots exist; visible interface modules do not establish API availability or permission scopes.

**Owner:** Xatream Hub  
**Status:** PENDING  
**Impact:** Critical

### OQ-007 — CRM Data Schema

**Question:** What are the actual contact, lead, project, site-visit and task field names and identifiers?

**Source Audit Findings (11 Nov 2026):** Logical fields (`Name`, `Phone`, `Source`, `Campaign/Ad`, 6 qualification fields, `"nearby area"` tags, `Outcome status`) appear in `Vayu Infra Workflow.pdf` pp.1–3, and UI table columns (`NAME`, `SOURCE`, `PROPERTY`, `STAGE`, `BUDGET`, `ASSIGNED RM`, `CREATED ON`) appear in `003932`–`003952.png`. No API keys, custom field IDs, or endpoint schemas are provided.

**Owner:** Xatream Hub  
**Status:** BLOCKED (Logical/UI fields identified; API schema unknown)  
**Impact:** Critical

### OQ-008 — CRM Workflow Ownership

**Question:** Which automations already exist inside SmartHeart/GHL, and which responsibilities must be handled by n8n?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` p.2 marks `Each salesperson sees only their own assigned leads` and `Reassignment only possible at admin level` as `[CRM setting -- outside automation scope]`, and p.3 states `automation watches this field` for `Outcome status`. `003952.png` shows `SmartHeart AI Dispatcher (Active SLA Safeguard)` toggle and action triggers (`Auto-distribute immediately`, `Send WhatsApp reminders`, `Trigger SMS & GPS confirm link`). Still unknown which automations are live inside CRM vs. owned by n8n.

**Owner:** Xatream Hub  
**Status:** PARTIALLY RESOLVED / PENDING  
**Impact:** High

### OQ-009 — Lead Assignment

**Question:** What are the exact regional assignment rules, salesperson availability rules and reassignment procedures?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` p.2 specifies `Auto-assign to CRM Manager / Sales Manager (by region / availability)` and admin-only reassignment; `003932`–`003952.png` show sample `Assigned RM` names (`Rohit Verma`, `Priya Nair`, `Amit Singh`) and `Bengaluru East zone`. Exact region-to-rep matrix and availability rules remain missing.

**Owner:** Vayu Infra Sales Management  
**Status:** PARTIALLY RESOLVED / PENDING  
**Impact:** High

---

## C. WhatsApp Integration

### OQ-010 — WhatsApp Provider

**Question:** Which WhatsApp Business API provider is currently connected to SmartHeart?

**Source Audit Findings (11 Nov 2026):** `vayu infra cost list.pdf` p.1 cites Meta WhatsApp conversation rates in INR (`Marketing ₹0.8631`, `Utility ₹0.1150`, `Authentication ₹0.1150`, `Service Free till oct`) and `Ghl wp integration:- $10`. Exact BSP/API provider and webhook mechanism remain unconfirmed.

**Owner:** Xatream Hub  
**Status:** PARTIALLY RESOLVED / PENDING  
**Impact:** Critical

### OQ-011 — WhatsApp Number

**Question:** Which phone number will be used for automated WhatsApp communication, and is it already approved for the required business messaging configuration?

**Source Audit Findings (11 Nov 2026):** `vayu infra cost list.pdf` p.2 mentions a `7353 number` specifically for voice telephony (`SIM vs. Exotel`); no WhatsApp sender number or Meta verification status is documented.

**Owner:** Vayu Infra / Xatream Hub  
**Status:** PENDING  
**Impact:** High

### OQ-012 — WhatsApp Templates

**Question:** Are approved WhatsApp message templates already available for welcome messages, qualification, follow-ups, reminders and visit confirmations?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` pp.1, 3 provides opener text (`"Welcome! Are you looking for a plot or an apartment?"`), 5-step `Standard+Cold` message themes, and `3-6 months` revisit text (`"new project launched, interested?"`). `vayu infra cost list.pdf` p.1 breaks out Marketing vs. Utility vs. Service categories. Missing: exact Meta-approved template names, IDs, and variable placeholders.

**Owner:** Vayu Infra  
**Status:** PARTIALLY RESOLVED / PENDING  
**Impact:** High

### OQ-013 — Consent and Opt-out

**Question:** How is customer consent collected and stored for WhatsApp messages and AI voice calls?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` p.1 flags `ASSUMPTION: lead-gen and enquiry forms are assumed to carry a consent line for contact (TRAI/DND compliance). To be verified before go-live`, and pp.1, 3 mandate immediate opt-out on `"STOP"`. `vayu infra cost list.pdf` p.2 requires `DLT registration done under Vayu's business name`. Actual form consent verification and CRM consent field remain missing.

**Owner:** Vayu Infra / Xatream Hub  
**Status:** PARTIALLY RESOLVED / PENDING  
**Impact:** Critical

### OQ-014 — Message Frequency Scope

**Question:** Does the one-outbound-message-per-lead-per-day rule apply to every automated WhatsApp message, including transactional visit confirmations and reminders?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` p.1 states `RULE: max 1 outbound message/day per lead across all sequences` and p.3 repeats `Standard+Cold (max 1 msg/day)`. Unclear whether instant welcome + interactive qualification replies (within Meta's 24h Service window) and day-of visit confirmations are exempt from the 1/day sequence limit.

**Owner:** Vayu Infra  
**Status:** PENDING  
**Impact:** High

---

## D. Voice AI and Telephony

### OQ-015 — Sarvam Account and API Access

**Question:** Will Xatream Hub provide the Sarvam AI account, API credentials and required voice-agent configuration?

**Source Audit Findings (11 Nov 2026):** `vayu infra cost list.pdf` p.1 lists `Sarvam (AI calling agent STT+LLM+TTS) -> ₹3.50/min`; no account, API key, or endpoints are provided.

**Owner:** Xatream Hub  
**Status:** BLOCKED  
**Impact:** Critical

### OQ-016 — Exotel Account and Number

**Question:** Is an Exotel account and phone number already available, or does a new account need to be configured?

**Source Audit Findings (11 Nov 2026):** `vayu infra cost list.pdf` p.2 explicitly leaves this open: `"Confirm with client, is 7353 number a normal SIM or cloud telephony (Exotel type)? If SIM, need to set up Exotel (base plan + per-min cost)."`

**Owner:** Xatream Hub / Vayu Infra  
**Status:** PENDING (Explicitly Open in Cost PDF)  
**Impact:** Critical

### OQ-017 — Voice Agent Configuration

**Question:** What language or languages should the voice agent support, and what approved call script should it follow?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` p.1 specifies the 6 fields voice AI captures (`property type, location, budget, purpose, timeline, visit-readiness`), and `vayu infra cost list.pdf` p.2 estimates `4 x 3mins = 12 rupees` per lead. Languages and approved script were previously missing.

**User Clarification & Decision (16 Nov 2026):** Confirmed the calling agent must speak the following **5 languages**:
1. **English** (Primary / default)
2. **Kannada**
3. **Hindi**
4. **Telugu**
5. **Tamil**

**Owner:** Vayu Infra / Xatream Hub  
**Status:** PARTIALLY RESOLVED (Supported languages confirmed: English primary + Kannada, Hindi, Telugu, Tamil; approved script wording and prompt phrasing remain pending client sign-off)  
**Impact:** High

### OQ-018 — Call Retry Timing

**Question:** What exact time intervals should be used for the two retries after an unanswered initial call?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` p.1 confirms `Retry 2x, queued to next business-hour slots (9am-9pm)` before WhatsApp text fallback. Exact spacing between retries remains missing.

**Owner:** Vayu Infra  
**Status:** PARTIALLY RESOLVED / PENDING  
**Impact:** Medium

### OQ-019 — Live Call Transfer

**Question:** Which phone number, department or sales team should receive a live transfer?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` p.1 specifies `Attempt live transfer to dedicated support person` (or urgent CRM callback task with target response time if unanswered), without naming the destination number/extension or target minutes.

**Owner:** Vayu Infra  
**Status:** PENDING  
**Impact:** High

---

## E. Qualification and Lead Scoring

### OQ-020 — Hot and Standard Definitions

**Question:** What exact customer behaviours and qualification criteria define Hot versus Standard intent?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` p.2 defines the `Intent (Hot / Standard)` scoring axis without numeric or rule thresholds.

**Owner:** Vayu Infra Sales Management  
**Status:** PENDING  
**Impact:** Critical

### OQ-021 — Warm and Cold Definitions

**Question:** What exact criteria determine whether a customer is Warm or Cold for site-visit readiness?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` p.2 defines the `Visit-readiness (Warm / Cold)` axis without thresholds.

**Owner:** Vayu Infra Sales Management  
**Status:** PENDING  
**Impact:** Critical

### OQ-022 — Missing Qualification Fields

**Question:** If the customer does not provide budget or location after repeated attempts, should the lead remain partially qualified or be routed for manual review?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` p.1 explicitly defines: `None` (2 nudges, `1/day max` -> `Unqualified nurture list`); `Partial` (`Budget + location both captured?`: `Yes` -> `Tag as best-effort match, proceed with available data`; `No` -> `No: re-ask missing fields`). Missing: max retry limit on re-asking when budget or location stays absent.

**Owner:** Vayu Infra Sales Management  
**Status:** PARTIALLY RESOLVED / PENDING  
**Impact:** High

---

## F. Site Visit and Calendar

### OQ-023 — Calendar System

**Question:** Which calendar system is authoritative for site-visit availability and booking?

**Why it matters:** `Vayu Infra Workflow.pdf` p.3 references CRM Manager slot confirmation and booked-visit triggers without naming a calendar vendor, `Screenshot 2026-11-11 003852.png` displays a `Google Calendar` button and `Calendar` module, and `vayu infra cost list.pdf` p.1 mentions `Ghl wp integration`. The authoritative booking API must be verified. *(Corrected 11 Nov 2026: original Workflow PDF does NOT name GHL Calendar.)*

**Owner:** Xatream Hub  
**Status:** PENDING  
**Impact:** Critical

### OQ-024 — Visit Slot Rules

**Question:** What are the available site-visit days, time slots, booking limits and minimum advance-notice requirements?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` p.1 specifies `9am-9pm` for call retries, and `003952.png` mentions `"Sunday morning site walk-throughs; chauffeur slots open"`. Exact site-visit slots, days, and advance-notice rules remain missing.

**Owner:** Vayu Infra  
**Status:** PARTIALLY RESOLVED / PENDING  
**Impact:** High

### OQ-025 — Transport Confirmation

**Question:** Who confirms free transport arrangements, and what information must be collected from the customer?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` p.3 confirms CRM Manager mentions `"free transport arranged"` during the pre-visit call, and `003952.png` notes `"chauffeur slots open"`. Pickup address/dispatch workflow remains unspecified.

**Owner:** Vayu Infra  
**Status:** PARTIALLY RESOLVED / PENDING  
**Impact:** Medium

### OQ-026 — Visit Outcome Updates

**Question:** Who is responsible for updating attendance and visit outcomes in CRM?

**Source Audit Findings (11 Nov 2026):** `Vayu Infra Workflow.pdf` p.3 explicitly assigns: **RM** (`Attended: RM collects feedback on-site, sets outcome status in CRM`) and **CRM Manager** (`CRM Manager updates status after follow-up` on `Maybe` outcomes). Only the exact CRM API field name remains blocked (`OQ-007`).

**Owner:** Vayu Infra Sales Management  
**Status:** PARTIALLY RESOLVED (Roles Confirmed in Workflow PDF p.3; CRM API Field Blocked)  
**Impact:** High

---

## G. Infrastructure, Deployment and Source Conflicts

### OQ-027 — n8n API Authentication

**Question:** Why are authenticated n8n API calls returning Unauthorized despite the health check reporting OK?

**Source Audit Findings (11 Nov 2026):** **RESOLVED.** After MCP restart with updated `N8N_API_KEY`, Public API authentication succeeded against `businesslens-n8n` (`http://localhost:5678/api/v1`): `n8n_list_workflows` returned 6 unrelated inactive workflows (`Business Lens AI` x2, `My workflow`, `My workflow 2`, `AI Social Media`, `Client Lead Intake & Smart Routing Engine` [0 nodes]), `n8n_list_catalog` showed 1 `Personal` project (`HGa6viyMy2PZZUbj`) and `0` tags, `n8n_manage_credentials` showed `1` `googlePalmApi` credential only, and `n8n_manage_datatable` showed `0` tables. `N8N_MCP_ACCESS_TOKEN` remains unset (`officialMcp.configured: false`). Unrelated workflows must remain untouched; confirm whether Vayu Infra (`[VI-L2SV]`) workflows should be placed in this instance or a dedicated container.

**Owner:** Developer / Xatream Hub  
**Status:** RESOLVED (Public API Connected; Container Isolation Confirmation Optional)  
**Impact:** Critical

### OQ-028 — n8n Public Webhook URL

**Question:** What public HTTPS URL will be used for incoming webhooks from CRM, WhatsApp, Sarvam and Exotel?

**Source Audit Findings (11 Nov 2026):** Not addressed in `09_SOURCE_DOCUMENTS/`; MCP currently targets `http://localhost:5678/api/v1`.

**Owner:** Xatream Hub / Infrastructure Administrator  
**Status:** PENDING  
**Impact:** Critical

### OQ-029 — Environment and Backup

**Question:** What are the production hosting, database backup, monitoring and recovery arrangements for n8n?

**Source Audit Findings (11 Nov 2026):** Not specified in `09_SOURCE_DOCUMENTS/` (see `OQ-034` on hosting tier discrepancy).

**Owner:** Xatream Hub / Infrastructure Administrator  
**Status:** PENDING  
**Impact:** High

### OQ-030 — Expected Lead Volume

**Question:** What is the expected daily and monthly lead volume, concurrent voice-call volume and average call duration?

**Source Audit Findings (11 Nov 2026):** `vayu infra cost list.pdf` pp.1–2 explicitly requests `"approx lead count"` for n8n execution sizing and `"exact or very close number of expected leads"` for telephony credit sizing (using illustrative `4 x 3mins = 12 rupees` example).

**Owner:** Vayu Infra / Xatream Hub  
**Status:** PENDING (Explicitly Open in Cost PDF pp.1–2)  
**Impact:** High

### OQ-031 — SLA Threshold Conflict (`24–48h` vs. `> 2 hrs` / `> 24 hrs`)

**Question:** Should n8n untouched-lead escalation fire at `24–48h` (`Vayu Infra Workflow.pdf` p.2) or `> 2 hrs` for hot leads and `> 24 hrs` for follow-ups (`Screenshot 2026-11-11 003952.png`)?

**Phase 1 Resolution (11 Nov 2026):** User selected `24–48h` untouched check (verbatim from `Vayu Infra Workflow.pdf` p.2) for Phase 1 mock workflows (`WF-00`). Final production SLA still requires Vayu Infra client confirmation prior to Phase 2.

**Owner:** Vayu Infra / Xatream Hub  
**Status:** SELECTED FOR PHASE 1 MOCKS (Client Production Sign-Off Pending)  
**Impact:** High

### OQ-032 — SMS and DLT Scope vs. WhatsApp-Only Workflow

**Question:** Is commercial SMS part of the n8n automation scope (as implied by `DLT registration` in `vayu infra cost list.pdf` p.2 and `Trigger SMS & GPS confirm link` in `003952.png`), or are automated outbound messages strictly WhatsApp + Voice AI (`Vayu Infra Workflow.pdf` pp.1–3)?

**Phase 1 Resolution (11 Nov 2026):** User selected `WhatsApp + Voice AI only` (verbatim from `Vayu Infra Workflow.pdf` pp.1–3) for Phase 1 mocks. DLT/SMS confirmation remains open if client adds SMS in Phase 2.

**Owner:** Vayu Infra / Xatream Hub  
**Status:** SELECTED FOR PHASE 1 MOCKS (Client Production Sign-Off Pending)  
**Impact:** Medium

### OQ-033 — Property Type Opener (`Plot / Apartment` vs. `Villa / Commercial`)

**Question:** Should the WhatsApp opener `"Welcome! Are you looking for a plot or an apartment?"` (`Vayu Infra Workflow.pdf` p.1) remain verbatim or also cover `Villa` (`Nrutu Phase 3`, `Vayu Elite` in `003952.png`) and commercial properties (`003932.png`)?

**Phase 1 Resolution (11 Nov 2026):** User selected keeping verbatim `"Welcome! Are you looking for a plot or an apartment?"` (`Vayu Infra Workflow.pdf` p.1) for Phase 1 mocks (`WF-01`). Confirm final copy with Vayu Infra before Phase 2 go-live.

**Owner:** Vayu Infra  
**Status:** SELECTED FOR PHASE 1 MOCKS (Client Production Sign-Off Pending)  
**Impact:** Medium

### OQ-034 — n8n Hosting Tier Conflict & GPT LLM Credentials

**Question:** Will production run on local self-hosted n8n (`http://localhost:5678/api/v1`) or the `10k execution, 20 concurrent (€60/month)` plan noted in `vayu infra cost list.pdf` p.1, and which OpenAI account/model backs the `gpt:- $5 (balance)` line item?

**Why it matters:** Determines deployment architecture, execution headroom, and text LLM credential onboarding.

**Owner:** Xatream Hub  
**Status:** PENDING  
**Impact:** High

---

# 6. Implementation Blockers

These are the immediate dependencies that can prevent development or integration.

| ID | Blocker | Required Action | Status / Priority |
|---|---|---|---|
| BLK-001 | Original source documents not yet verified in project workspace | Inspected and audited all 6 files in `09_SOURCE_DOCUMENTS/` (`Vayu Infra Workflow.pdf`, `vayu infra cost list.pdf`, 4 screenshots) | **RESOLVED (11 Nov 2026)** |
| BLK-002 | n8n API authentication failure (`OQ-027`) | Authenticated against `http://localhost:5678/api/v1`; live workflows/credentials/tables audited (`6` unrelated inactive workflows, `0` Vayu Infra) | **RESOLVED (11 Nov 2026)** |
| BLK-003 | CRM / GHL sub-account unavailable (`OQ-004`, `OQ-005`) | Client confirmed to provide CRM access at a later stage (16 Nov 2026); keep mock CRM nodes active | **PENDING CLIENT HANDOVER — PHASE 2 GATE** |
| BLK-004 | CRM API schema unknown (`OQ-007`) | Inspect live CRM fields, custom field IDs & webhooks once access is provided | **PENDING CLIENT HANDOVER — PHASE 2 GATE** |
| BLK-005 | WhatsApp provider details unavailable (`OQ-010`–`012`) | Confirm BSP, approved sender number, and Meta templates | **CRITICAL — BLOCKING PHASE 2** |
| BLK-006 | Sarvam credentials & call script unavailable (`OQ-015`, `OQ-017`) | Obtain Sarvam API key, endpoints, and call script (5 languages confirmed: English primary, Kannada, Hindi, Telugu, Tamil) | **HIGH — BLOCKING PHASE 2** |
| BLK-007 | Exotel & `7353` number unconfirmed (`OQ-016`) | Confirm if `7353` is SIM or Exotel; configure Exotel account | **HIGH — BLOCKING PHASE 2** |
| BLK-008 | Public webhook URL unverified (`OQ-028`) | Confirm secure public HTTPS webhook endpoint | **HIGH — BLOCKING PHASE 2** |
| BLK-009 | Authoritative project catalogue unavailable (`OQ-002`) | Obtain live projects, prices, availability, and `"nearby area"` tags | **HIGH — BLOCKING PHASE 2** |
| BLK-010 | Site-visit calendar configuration unknown (`OQ-023`, `OQ-024`) | Inspect calendar API and confirm slot/capacity rules | **HIGH — BLOCKING PHASE 2** |

---

# 7. Rules for AI Agents and Developers

All developers and AI agents working on this project must follow these rules.

1. Treat the original Vayu Infra workflow document as the source of business requirements.
2. Treat client-approved changes as authoritative when they explicitly supersede earlier requirements.
3. Never convert a pending question into a confirmed decision without evidence.
4. Never invent CRM fields, API endpoints, credentials, phone numbers or project information.
5. Never create a replacement CRM.
6. Never use GHL Voice AI as the selected voice provider.
7. Use Sarvam AI and Exotel as the selected voice and telephony solution, subject to integration validation.
8. Use mock data until real credentials and approvals are provided.
9. Preserve the global STOP/opt-out requirement.
10. Preserve the one-outbound-message-per-lead-per-day rule until the client clarifies its scope.
11. Keep AI interpretation separate from deterministic business-rule enforcement.
12. Do not send real WhatsApp messages or make real phone calls during mock testing.
13. Do not activate production workflows without explicit approval.
14. Do not delete or modify unrelated workflows.
15. Do not expose API keys, access tokens or customer personal information in source files or logs.
16. Record new technical and business decisions in this document.
17. Update workflow documentation after implementation and testing.

---

# 8. Development Readiness

## Phase 0 — Documentation and Environment Verification

**Status:** COMPLETE FOR MOCK-BUILD GATE (CRM Architecture & Live Credentials Remain Blocked for Phase 2)

Tasks:
- [x] Create project documentation structure.
- [x] Create agent rules and reusable skills.
- [x] Verify original source documents (`09_SOURCE_DOCUMENTS/`) against project documentation.
- [x] Resolve n8n API authentication issue (`OQ-027` / `BLK-002`).
- [x] Inspect existing n8n workflows (`6` unrelated inactive workflows found; `0` Vayu Infra workflows).
- [ ] Confirm the actual SmartHeart/GHL architecture (`OQ-004`).

## Phase 1 — Mock Workflow Development

**Status:** BUILT & STATICALLY VALIDATED (All 7 `[VI-L2SV]` Workflows Inactive; Synthetic Execution Testing Optional Upon Activation Approval)

Implemented modular mock workflows (`08_N8N_WORKFLOWS/` & `WORKFLOW_CATALOG.md`, strictly matching `Vayu Infra Workflow.pdf` pp.1–3):
- `[x]` `WF-00`: Global Error, Send-Fail & `24-48h` Untouched Escalation Handler (`NhuuQOq8IbTMBH3r`)
- `[x]` `WF-01`: Lead Intake, Normalization & Phone Dedup (`bQo55uWNlxM0N19j`)
- `[x]` `WF-02`: Qualification Orchestrator — WhatsApp + Mock Sarvam/Exotel Voice + Global STOP (`1R17IHue9eDWsP3U`)
- `[x]` `WF-03`: Project Matching, 2-Axis Scoring & 4-Quadrant Routing (`1UUbMdyAQfpIpJ9A`)
- `[x]` `WF-04`: Standard+Cold 5-Step Nurture & 3–6 Month Revisit Scheduler (`1rIcDz65n7u6an1I`)
- `[x]` `WF-05`: Site Visit Booking, Confirmations & No-Show Loop (`w2eMWTd3rEASLCee`)
- `[x]` `WF-06`: Post-Visit Outcome Watcher & Closing Handoff (`gybFJKTPrbAyTAgA`)

## Phase 2 — External Integration

**Status:** BLOCKED BY CLIENT ACCESS

Tasks:
- [ ] Connect SmartHeart/GHL.
- [ ] Connect WhatsApp Business API.
- [ ] Connect Sarvam AI.
- [ ] Connect Exotel.
- [ ] Configure inbound webhooks.
- [ ] Map real CRM fields.
- [ ] Verify calendar and site-visit booking.
- [ ] Test human handoff.

## Phase 3 — Testing and Deployment

**Status:** NOT STARTED

Tasks:
- [ ] Run synthetic test cases.
- [ ] Test duplicate lead handling.
- [ ] Test STOP and opt-out handling.
- [ ] Test message-frequency enforcement.
- [ ] Test call retries.
- [ ] Test human escalation.
- [ ] Test lead routing.
- [ ] Test site-visit confirmation.
- [ ] Test post-visit outcomes.
- [ ] Obtain client acceptance.
- [ ] Obtain production activation approval.

---

# 9. Decision Change Log

| Decision ID | Decision | Status | Basis / Approval Distinction | Date |
|---|---|---|---|---|
| ADR-001 | Use self-hosted n8n *(vs. cost PDF €60/mo plan `OQ-034`)* | SELECTED | User/Agency Technical Selection (Not Client-Signed-Off) | 11-Nov-2026 |
| ADR-002 | Use Antigravity with n8n MCP | CONFIRMED | User/Developer Environment Tooling | 11-Nov-2026 |
| ADR-003 | Reuse existing SmartHeart/GHL CRM | CONFIRMED AS PLANNING DIRECTION | Planning Direction aligned with `Workflow PDF` CRM assumptions; Architecture & Client Access Pending | 11-Nov-2026 |
| ADR-004 | Use Sarvam AI for voice | SELECTED | User/Agency Technical Selection (Costed in `Cost PDF` p.1; Client Approval & API Blocked) | 11-Nov-2026 |
| ADR-005 | Use Exotel for telephony | SELECTED | User/Agency Technical Selection (Proposed in `Cost PDF` p.2; Pending Client Check on `7353` SIM) | 11-Nov-2026 |
| ADR-006 | Develop with mock data before client integration | CONFIRMED | User/Agency Planning Policy | 11-Nov-2026 |
| ADR-007 | Separate AI interpretation from deterministic business logic | SELECTED | User/Agency Architecture Principle aligned with `Workflow PDF` pp.1–3 | 11-Nov-2026 |

---

# 10. Update Protocol

Whenever a question is answered or a decision changes:

1. Update its status.
2. Record the answer or decision.
3. Record who approved it.
4. Record the date.
5. Identify affected requirements and workflows.
6. Update relevant project documentation.
7. Preserve the history of important changes.

Do not delete unresolved questions simply because development has started.

A pending question may become a development blocker later.

**Final principle:** Build only what the requirements support. Simulate what is waiting for credentials. Escalate what requires business approval. Never invent missing information.