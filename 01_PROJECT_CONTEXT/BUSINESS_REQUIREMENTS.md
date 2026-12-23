# Business Requirements — Vayu Infra Lead-to-Site-Visit Automation

> **Audit Status (Reconciled 11 Nov 2026)**: Reconciled against all six files in `09_SOURCE_DOCUMENTS/` (`Vayu Infra Workflow.pdf` pp.1–3, `vayu infra cost list.pdf` pp.1–2, and four SmartHeart CRM UI screenshots `003852.png`–`003952.png`). Confirmed source requirements are strictly separated below from **User/Agency Technical Selections**, **Unconfirmed Assumptions**, and **`PENDING CONFIRMATION` Gaps**.

---

## 1. Confirmed Governance & Process Requirements

| ID | Category | Requirement Statement | Source / Evidence |
| :--- | :--- | :--- | :--- |
| `BR-CONF-001` | Platform | Orchestrate automation workflows on n8n managed through Antigravity and n8n MCP (`n8n-mcp`). | User directive + MCP inspection |
| `BR-CONF-002` | Process Gate | Maintain an evidence-based knowledge base and build with mock data until live credentials and client approvals are provided; production activation requires explicit approval. | User directives + `OPEN_QUESTIONS_AND_DECISIONS.md` (`CTX-009`, `CTX-012`) |
| `BR-CONF-003` | Business Integrity | Preserve original Vayu Infra business logic verbatim without invention or silent alteration. | User directive + `Vayu Infra Workflow.pdf` pp.1–3 |
| `BR-CONF-004` | CRM Reuse Direction | Reuse the existing CRM rather than building a replacement CRM or duplicate customer database. | User directive (`CTX-011`, `ADR-003`) + `Vayu Infra Workflow.pdf` pp.1–3 |

---

## 2. Confirmed Source Business Requirements (`Vayu Infra Workflow.pdf`, pp.1–3 & `vayu infra cost list.pdf`, pp.1–2)

All 34 requirements below trace directly to the original source files in `09_SOURCE_DOCUMENTS/`:

| ID | Domain | Requirement Summary | Source Evidence |
| :--- | :--- | :--- | :--- |
| `BR-001` | Lead Sources | Ingest leads from: Walk-in / Referral, Facebook / Instagram Ads, Property Portals, Direct WhatsApp Inbound, and Website Enquiry Form. | `Vayu Infra Workflow.pdf`, p.1 |
| `BR-002` | Location Capture | Offer broad-zone quick-reply options first; match free-text area/landmark entries against per-project `"nearby area"` tags in CRM; route unresolved cases to AI-confusion handoff. | `Vayu Infra Workflow.pdf`, p.1 |
| `BR-003` | Deduplication | Check CRM by phone number; merge/update existing lead or create new lead with `Name`, `Phone`, `Source`, and `Campaign/Ad`. | `Vayu Infra Workflow.pdf`, p.1 |
| `BR-004` | Missing Name | If name is absent at capture (e.g., direct WhatsApp inbound), AI asks for it during the welcome exchange. | `Vayu Infra Workflow.pdf`, p.1 |
| `BR-005` | WhatsApp Welcome | Send instant WhatsApp welcome + opener immediately regardless of time of day (`"Welcome! Are you looking for a plot or an apartment?"`) offering chat vs. speak with us. | `Vayu Infra Workflow.pdf`, p.1 |
| `BR-006` | Voice Preference | If lead prefers `Call`, initiate AI voice qualification immediately. | `Vayu Infra Workflow.pdf`, p.1 |
| `BR-007` | Voice Retry & Fallback | If call is unanswered, retry `2x` queued to next business-hour slots (`9am-9pm`); if still unanswered, fall back to WhatsApp text qualification. | `Vayu Infra Workflow.pdf`, p.1 |
| `BR-008` | Qualification Fields | Capture six attributes via Voice or WhatsApp text: `property type`, `location`, `budget`, `purpose`, `timeline`, and `visit-readiness`. | `Vayu Infra Workflow.pdf`, p.1 |
| `BR-009` | Completeness Handling | Split responses: `None` -> 2 gentle nudges (`1/day max`) -> Unqualified nurture list (generic updates only, no personalization); `Partial` -> if `budget + location` both captured, tag `best-effort match` and proceed, else re-ask missing fields; `Full` -> save answers to CRM. | `Vayu Infra Workflow.pdf`, p.1 |
| `BR-010` | Clarification Limit | Escalate when lead asks outside AI scope OR AI cannot understand after `2 clarify attempts`. | `Vayu Infra Workflow.pdf`, p.1 |
| `BR-011` | Human Handoff | Attempt live transfer to dedicated support person; if unanswered, send graceful holding reply and create urgent CRM callback task (with target response time). | `Vayu Infra Workflow.pdf`, p.1 |
| `BR-012` | Project Matching | Match captured `budget + location + type` against live project list in CRM and share matched project(s) with lead. | `Vayu Infra Workflow.pdf`, p.2 |
| `BR-013` | No-Match Handling | When no project matches, flag to Sales / CRM Manager for manual review (waitlist, alternatives, or drop) and send graceful holding reply (no overpromising). | `Vayu Infra Workflow.pdf`, p.2 |
| `BR-014` | Two-Axis Scoring | Score qualified leads on `Intent (Hot / Standard)` x `Visit-readiness (Warm / Cold)`. | `Vayu Infra Workflow.pdf`, p.2 |
| `BR-015` | Routing Matrix | Route by quadrant: `Hot+Warm` (Priority track), `Hot+Cold` (Sales Manager personal follow-up, no bot sequence), `Standard+Warm` (Normal visit scheduling), `Standard+Cold` (Automated nurture sequence). | `Vayu Infra Workflow.pdf`, p.2 |
| `BR-016` | Lead Assignment | Auto-assign leads to CRM Manager / Sales Manager by region and availability. | `Vayu Infra Workflow.pdf`, p.2 |
| `BR-017` | Untouched Escalation | Run scheduled n8n check for leads untouched in CRM for `24-48h` and send escalation alert to manager *(SLA conflict flagged in Section 5)*. | `Vayu Infra Workflow.pdf`, p.2 |
| `BR-018` | Standard+Cold Sequence | Run 5-step WhatsApp sequence (`max 1 msg/day`); positive reply moves lead to Warm (CRM Manager takeover); no response moves to Long-term nurture list with `3-6 months` soft revisit (not permanently closed). | `Vayu Infra Workflow.pdf`, p.3 |
| `BR-019` | Hot+Cold Follow-up | Sales Manager calls personally (no bot sequence); if visit agreed, hand over to CRM Manager. | `Vayu Infra Workflow.pdf`, pp.2–3 |
| `BR-020` | Pre-Visit Handoff | For `Hot+Warm`, `Standard+Warm`, or agreed `Hot+Cold` / converted `Standard+Cold`, CRM Manager conducts pre-visit call, invites family, confirms slot, and mentions free transport arranged. | `Vayu Infra Workflow.pdf`, p.3 |
| `BR-021` | Booking & Send-Fail Check | Once site visit is booked, send confirmation + location/brochure and reminders to lead + salesperson; flag immediate send failures (e.g., invalid number) for manual CRM Manager check. | `Vayu Infra Workflow.pdf`, p.3 |
| `BR-022` | Pre-Visit Confirmation | Day-of / day-before: send confirmation asking `Yes/No`; `Yes` -> proceeds; `No` -> reschedule flow; `No reply` -> 1 nudge -> still no reply -> escalate to CRM Manager for call before visit. | `Vayu Infra Workflow.pdf`, p.3 |
| `BR-023` | No-Show Handling | First no-show -> 1 automated reschedule attempt (`Yes` re-books, `No response` -> long-term nurture); repeat no-show -> Sales Manager human judgment. | `Vayu Infra Workflow.pdf`, p.3 |
| `BR-024` | Post-Visit Feedback | Attended -> RM collects feedback on-site and sets `Outcome status` in CRM (`automation watches this field`). | `Vayu Infra Workflow.pdf`, p.3 |
| `BR-025` | Maybe Outcome | For `"Considering" / discussing with family`, automation creates CRM Manager personal follow-up task in `3-5 days` (**not an automated message to the lead**); CRM Manager updates status afterward. | `Vayu Infra Workflow.pdf`, p.3 |
| `BR-026` | Interested Outcome | Send welcome message + welcome kit (standard brochure-level published info only) and hand off to Sales Manager for closing. | `Vayu Infra Workflow.pdf`, p.3 |
| `BR-027` | Not Interested Outcome | Mark lead `Not interested` and move to long-term nurture list. | `Vayu Infra Workflow.pdf`, p.3 |
| `BR-028` | Global Opt-Out (`STOP`) | If lead sends `"STOP"` or opts out at any stage, remove from all active automated sequences immediately. | `Vayu Infra Workflow.pdf`, pp.1, 3 |
| `BR-029` | Message Frequency Cap | Enforce `max 1 outbound message/day per lead across all sequences` *(scope boundaries pending `OQ-014`)*. | `Vayu Infra Workflow.pdf`, pp.1, 3 |
| `BR-030` | Pricing Restriction | Pricing, discounts, and payment-plan customization stay with the Sales Manager personally (never automated/AI). | `Vayu Infra Workflow.pdf`, p.3 |
| `BR-031` | Long-Term Revisit | Leads unresponsive after follow-up or post-visit non-closure receive soft revisit after `3-6 months` (`"new project launched, interested?"`). | `Vayu Infra Workflow.pdf`, p.3 |
| `BR-032` | Automation Scope Exit | Automation and escalation monitoring end at the Sales Manager closing/booking handoff. | `Vayu Infra Workflow.pdf`, p.3 |
| `BR-033` | CRM Accountability Boundary | Salespeople see only their assigned leads and reassignment is admin-only (`[CRM setting -- outside automation scope]`). | `Vayu Infra Workflow.pdf`, p.2 |
| `BR-034` | Regulatory & DLT Readiness | Verify TRAI/DND consent lines on enquiry forms before go-live, and complete DLT registration under Vayu's business name if SMS is used. | `Vayu Infra Workflow.pdf`, p.1 + `vayu infra cost list.pdf`, p.2 |

---

## 3. User / Agency Selected Technical & Planning Constraints *(Not Client Sign-Offs)*

These items come from project planning (`OPEN_QUESTIONS_AND_DECISIONS.md`) and cost estimates (`vayu infra cost list.pdf`), **not** client-signed approvals from Vayu Infra:

| ID | Selection | Status | Source / Distinction |
| :--- | :--- | :--- | :--- |
| `SEL-001` | Self-hosted n8n via MCP (`http://localhost:5678/api/v1`) | **SELECTED (Tech)** | Planning selection (`ADR-001`); conflicts with `€60/mo` cloud-tier budget in `vayu infra cost list.pdf` p.1 |
| `SEL-002` | `Sarvam AI` (STT+LLM+TTS, `₹3.50/min`) for AI voice agent with 5 supported languages: **English (Primary)**, **Kannada**, **Hindi**, **Telugu**, **Tamil** (do not use GHL Voice AI) | **SELECTED (Tech)** | `vayu infra cost list.pdf` p.1 + `ADR-004`; 5 languages confirmed by user (16 Nov 2026); credentials & script sign-off `BLOCKED` |
| `SEL-003` | `Exotel` (`₹0.50–1/min`) for cloud telephony | **SELECTED (Tech)** | `vayu infra cost list.pdf` p.2 + `ADR-005`; explicitly awaiting client confirmation on `7353` SIM vs. Exotel |
| `SEL-004` | `GPT` (OpenAI LLM API, `$5` noted balance) for text AI tasks | **NOTED IN COST DOC** | `vayu infra cost list.pdf` p.1; exact model & API access `PENDING CONFIRMATION` |
| `SEL-005` | Deterministic workflow control vs. bounded AI language understanding | **SELECTED (Tech)** | `ADR-007` |
| `SEL-006` | Mock-first Phase 1 development; 1-week target (`CTX-010`) | **PLANNING CONSTRAINT** | `ADR-006`, `CTX-010` — gated on fixing n8n API auth (`OQ-027`) |

---

## 4. Remaining Operational Requirements `PENDING CONFIRMATION`

The high-level lifecycle is now known, but **implementation cannot finalize** the following operational specifications (tracked in detail in [OPEN_QUESTIONS_AND_DECISIONS.md](../07_DECISIONS/OPEN_QUESTIONS_AND_DECISIONS.md)):
- **`BR-PEND-001` Authoritative CRM & Schema**: Live CRM identity (`SmartHeart` vs. `GoHighLevel` vs. linked frontend), API keys, and exact field/calendar schemas (`OQ-004`–`007`, `OQ-023`). *Client confirmed to provide CRM access at a later stage (16 Nov 2026).*
- **`BR-PEND-002` Project Catalogue & Area Tags**: Live project list, pricing, availability, and `"nearby area"` mappings (`OQ-002`).
- **`BR-PEND-003` Scoring Thresholds & Partial Timeout**: Exact definitions for `Hot`/`Standard` and `Warm`/`Cold`, plus max re-ask retries when budget/location stay missing (`OQ-020`–`022`).
- **`BR-PEND-004` Assignment, Timing & Slot Constraints**: Region/availability algorithm, call retry spacing, live-transfer target, callback SLA target, site-visit days/slots/capacity, and transport collection process (`OQ-009`, `OQ-018`, `OQ-019`, `OQ-024`, `OQ-025`).
- **`BR-PEND-005` Channel Providers, Templates & Frequency Scope**: Exact WhatsApp BSP/number, Meta-approved templates, whether `1/day` cap covers confirmations/24h service replies, DLT/SMS scope, and expected lead volume (`OQ-010`–`014`, `OQ-030`, `OQ-032`).

---

## 5. Contradictions & Unconfirmed Assumptions Surfaced During Audit

| Item | Conflict / Assumption | Source Evidence | Resolution Required |
| :--- | :--- | :--- | :--- |
| `CONFLICT-01` | **CRM Identity**: UI screenshots show `SmartHeart CRM & PORTFOLIO` (`Google Calendar` button), while cost PDF notes `Ghl wp integration:- $10`. | `003852`–`003952.png`; `vayu infra cost list.pdf` p.1 | Confirm CRM architecture & API (`OQ-004`) |
| `CONFLICT-02` | **Escalation SLA**: Workflow PDF specifies `24-48h` untouched check; UI mockup shows `> 2 hrs` (hot leads) and `> 24 hrs` (follow-ups overdue). | `Vayu Infra Workflow.pdf` p.2 vs. `Screenshot 2026-11-11 003952.png` | Confirm production SLA timers (`OQ-031`) |
| `CONFLICT-03` | **Property Types**: Opener asks `"plot or an apartment?"`; inventory screenshot includes `Villa` and sample commercial property. | `Vayu Infra Workflow.pdf` p.1 vs. `003932.png`–`003952.png` | Confirm opener & supported types (`OQ-033`) |
| `CONFLICT-04` | **SMS / DLT Scope**: Cost PDF requests DLT registration and UI shows `Trigger SMS & GPS confirm link`, whereas workflow PDF uses WhatsApp + Voice only. | `vayu infra cost list.pdf` p.2 + `003952.png` vs. `Vayu Infra Workflow.pdf` | Confirm whether SMS is in scope (`OQ-032`) |
| `CONFLICT-05` | **n8n Hosting Tier**: Self-hosted `localhost:5678` vs. cost PDF `10k execution, 20 concurrent: €60/month`. | MCP config vs. `vayu infra cost list.pdf` p.1 | Confirm target production n8n hosting (`OQ-034`) |
| `ASM-001` | Modular n8n sub-workflow structure (`WF-00`–`WF-08`) is a technical design grouping, not mandated node-for-node by client. | `WORKFLOW_CATALOG.md` | Validate after n8n API audit |
| `ASM-002` | Enquiry/lead-gen forms carry valid TRAI/DND consent lines (`ASSUMPTION` explicitly flagged in source). | `Vayu Infra Workflow.pdf` p.1 | Mandatory verification before go-live (`OQ-013`) |
