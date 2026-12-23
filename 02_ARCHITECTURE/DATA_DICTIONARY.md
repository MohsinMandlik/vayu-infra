# Data Dictionary — Vayu Infra Lead-to-Site-Visit Automation

> **Audit Status (Reconciled 11 Nov 2026)**: Domain attributes below distinguish **(1) Source-Workflow Logical Attributes** (`Vayu Infra Workflow.pdf`, pp.1–3), **(2) Visual CRM UI Columns & Values** observed in SmartHeart screenshots (`003852.png`–`003952.png`), and **(3) Unknown API Field Keys / Custom Field IDs** (`PENDING CONFIRMATION` until CRM access is granted). **Zero CRM API field names are invented.**

---

## 1. Canonical Entity Boundaries

| Entity ID | Logical Entity | Source Evidence | Authoritative Store | API Schema Status |
| :--- | :--- | :--- | :--- | :--- |
| `ENT-01` | **Lead / Inquiry** | `Vayu Infra Workflow.pdf` pp.1–3; `003852`–`003952.png` (`Leads`) | Existing CRM (`SmartHeart / GHL` pending validation) | `BLOCKED (`OQ-007`)` |
| `ENT-02` | **Contact / Customer** | `Vayu Infra Workflow.pdf` p.1 (phone dedup); `003852.png` (`Customers`) | Existing CRM | `BLOCKED (`OQ-007`)` |
| `ENT-03` | **Site Visit** | `Vayu Infra Workflow.pdf` p.3; `003852`–`003912.png` (`Site Visits`) | Existing CRM / Calendar (`OQ-023`) | `BLOCKED (`OQ-007`)` |
| `ENT-04` | **Project / Property / Inventory** | `Vayu Infra Workflow.pdf` pp.1–2 (`live project list`, `"nearby area"` tags); `003912`–`003952.png` (`Projects & Properties`, `Inventory Overview`) | Existing CRM (`OQ-002`) | `BLOCKED (`OQ-002`)` |
| `ENT-05` | **User / Salesperson / RM / Manager** | `Vayu Infra Workflow.pdf` pp.1–3 (`CRM Manager`, `Sales Manager`, `RM`, `dedicated support person`); `003932`–`003952.png` (`Assigned RM`) | Existing CRM | `BLOCKED (`OQ-009`)` |
| `ENT-06` | **Interaction / Message / Call Log** | `Vayu Infra Workflow.pdf` pp.1–3 (WhatsApp, Voice AI, `1 msg/day` cap, `STOP` opt-out) | Messaging / Telephony / CRM | `PENDING CONFIRMATION` |
| `ENT-07` | **Task / Escalation / Audit** | `Vayu Infra Workflow.pdf` pp.1–3 (urgent callback task, 3–5d CRM Manager follow-up task, `24-48h` escalation); `003852.png` (`Tasks`) | CRM Tasks + n8n Audit (`PENDING`) | `PENDING CONFIRMATION` |

---

## 2. Internal Technical Envelope Fields (n8n Runtime Metadata)

| Field Name | Type | Description | PII | Source |
| :--- | :--- | :--- | :--- | :--- |
| `correlation_id` | `string (UUID)` | Trace ID propagated across modular workflows / sub-workflows | No | Generated at ingestion |
| `idempotency_key` | `string` | Deterministic key preventing duplicate writes/messages on retries | No | Derived from source event (`PENDING`) |
| `received_at` | `string (ISO-8601)` | UTC timestamp of workflow ingestion | No | n8n runtime |
| `source_channel` | `string` | Normalized origin identifier (`Walk-in/Referral`, `Meta Ads`, `Portal`, `WhatsApp`, `Website`) | No | Trigger payload |

---

## 3. Source-Evidenced Domain Attributes (`API Keys Pending`)

### `ENT-01` & `ENT-02`: Lead / Contact Attributes

| Logical Attribute | Source Evidence | Observed Domain Values / UI Clues | PII? | CRM API Key |
| :--- | :--- | :--- | :--- | :--- |
| `name` | `Workflow PDF p.1` ("Fields: Name..."), `003932.png` (`NAME`) | Free text; prompted on WhatsApp if absent | **Yes** | `PENDING (`OQ-007`)` |
| `phone` | `Workflow PDF p.1` ("phone number already in CRM?") | Primary deduplication key; format rules `PENDING` | **Yes** | `PENDING (`OQ-007`)` |
| `source` | `Workflow PDF p.1`, `003932`–`003952.png` | Workflow PDF: `Walk-in / Referral`, `Facebook / Instagram Ads`, `Property Portals`, `Direct WhatsApp Inbound`, `Website Enquiry Form` *(UI also shows `99Acres`)* | No | `PENDING (`OQ-007`)` |
| `campaign_ad` | `Workflow PDF p.1` ("Fields: ...Campaign/Ad") | Ad / campaign attribution string | No | `PENDING (`OQ-007`)` |
| `property_type` | `Workflow PDF pp.1–2`, `003952.png` (`TYPE`) | Opener mentions `plot` / `apartment`; Inventory UI shows `Villa`, `Apartment`, `Plot` *(conflict `OQ-033`)* | No | `PENDING (`OQ-007`)` |
| `location` | `Workflow PDF pp.1–2`, `003952.png` | Broad-zone quick-reply OR free-text matched to `"nearby area"` tags; UI notes `Bengaluru East zone` | No | `PENDING (`OQ-007`)` |
| `budget` | `Workflow PDF pp.1–2`, `003932`–`003952.png` (`BUDGET`) | UI samples show ranges in Lakhs (`35 - 45 L`, `40 - 50 L`, `50 - 60 L`, `55 - 65 L`, `60 - 70 L`) | No | `PENDING (`OQ-007`)` |
| `purpose` | `Workflow PDF p.1` | Qualification field (exact enums `PENDING CONFIRMATION`) | No | `PENDING (`OQ-007`)` |
| `timeline` | `Workflow PDF p.1` | Qualification field (exact enums `PENDING CONFIRMATION`) | No | `PENDING (`OQ-007`)` |
| `visit_readiness` | `Workflow PDF pp.1–2` | Scored axis: `Warm` / `Cold` (thresholds `OQ-021`) | No | `PENDING (`OQ-007`)` |
| `intent_tier` | `Workflow PDF p.2` | Scored axis: `Hot` / `Standard` (thresholds `OQ-020`) | No | `PENDING (`OQ-007`)` |
| `best_effort_match_tag` | `Workflow PDF p.1` | Tag applied when `Partial` response captures `budget + location` | No | `PENDING (`OQ-007`)` |
| `lead_stage` | `Workflow PDF pp.1–3`, `003932`–`003952.png` (`STAGE`) | Workflow: `Unqualified nurture`, `Long-term nurture`, `Warm`, etc. UI visible badges: `New Lead`, `Qualified`, `Follow-up`, `Site Visit`, `Negotiation` | No | `PENDING (`OQ-007`)` |
| `assigned_owner` | `Workflow PDF p.2`, `003932`–`003952.png` (`ASSIGNED RM`) | Assigned CRM Manager / Sales Manager / RM (exact role mapping `OQ-009`) | No | `PENDING (`OQ-007`)` |
| `opt_out_stop` | `Workflow PDF pp.1, 3` | Boolean/flag halting all active sequences immediately on `"STOP"` | No | `PENDING (`OQ-007`)` |
| `preferred_language` | User Directive (16 Nov 2026) | Calling agent supported languages: `English` (Primary / `en-IN`), `Kannada` (`kn-IN`), `Hindi` (`hi-IN`), `Telugu` (`te-IN`), `Tamil` (`ta-IN`) | No | `PENDING (`OQ-007`)` |
| `consent_status` | `Workflow PDF p.1` (`TRAI/DND`), Cost PDF p.2 | Source consent verification flag (`OQ-013`) | No | `PENDING (`OQ-007`)` |
| `last_outbound_at` | `Workflow PDF pp.1, 3` | Required to enforce `max 1 outbound message/day per lead` (`OQ-014`) | No | `PENDING (`OQ-007`)` |

### `ENT-03`: Site Visit Attributes

| Logical Attribute | Source Evidence | Observed Domain Values / UI Clues | PII? | CRM API Key |
| :--- | :--- | :--- | :--- | :--- |
| `visit_status` | `Workflow PDF p.3`, `003912.png` (`Site Visit Overview`) | UI cards: `Scheduled`, `Confirmed`, `Completed`, `Cancelled`, `Rescheduled`, `No Show`; Funnel: `Scheduled`, `Attended`, `Interested`, `Booked` | No | `PENDING (`OQ-007`)` |
| `no_show_count` | `Workflow PDF p.3` | Distinguishes `First no-show` (1 automated prompt) vs. `Repeat no-show` (Sales Manager judgment) | No | `PENDING (`OQ-007`)` |
| `outcome_status` | `Workflow PDF p.3` ("automation watches this field") | CRM values set by RM / CRM Manager: `Yes` (Interested), `Maybe` (Considering / discussing with family), `No` (Not interested) | No | `PENDING (`OQ-007`)` |
| `transport_requested` | `Workflow PDF p.3`, `003952.png` (`chauffeur slots open`) | Mention free transport arranged; pickup details `PENDING` (`OQ-025`) | Maybe | `PENDING (`OQ-007`)` |
| `scheduled_slot` | `Workflow PDF p.3`, `003852.png` (`Calendar` / `Google Calendar`) | Date/time slot + timezone (`OQ-023`, `OQ-024`) | No | `PENDING (`OQ-007`)` |

### `ENT-04`: Project / Portfolio & Inventory (`UI Visual Evidence — Authoritative Catalog Pending OQ-002`)
- **Projects visible in `003932.png` & `003952.png`**: `Nrutu Phase 3` (`Villa`, 320 units), `Vayu Greens` (`Apartment`, 280 units), `Vayu Vista` (`Plot`, 240 units), `Vayu Elite` (`Villa`, 220 units), `Vayu Heights` (`Apartment`, 188 units). *(Note: `003912.png`–`003932.png` also display `The Grand Sapphire`, `SmartHeart Serene Greens`, `Skyline Heights Tower B`, `The Pinnacle Commercial`, and repeated `₹ 1.24 Cr` placeholder revenue, indicating demo/mockup data—confirm live Vayu Infra projects in `OQ-002`).*
- **Required Matching Fields (`Workflow PDF pp.1–2`)**: `project_name`, `property_type`, `budget_range`, `location_zone`, `"nearby area"` tags, `active_status`, brochure/location/welcome-kit links.

### `ENT-05`, `ENT-06`, `ENT-07`
- **`ENT-05` Staff / RMs**: UI samples show `Rohit Verma`, `Priya Nair`, `Amit Singh`, greeting `Rajesh` (`003852`–`003952.png`); Workflow roles include `CRM Manager`, `Sales Manager`, `RM`, and `dedicated support person` (`OQ-009`, `OQ-019`).
- **`ENT-06` Interaction Log**: Channel (`WhatsApp`, `Sarvam/Exotel Voice`, `SMS?`), call language (`English`, `Kannada`, `Hindi`, `Telugu`, `Tamil`), message category (`Marketing`, `Utility`, `Authentication`, `Service` per `Cost PDF p.1`), delivery status (`send failed immediately` check in `Workflow PDF p.3`), call retry attempt counter (`max 2x`).
- **`ENT-07` Tasks & Escalations**: Urgent live-transfer callback task (`Workflow PDF p.1`), CRM Manager 3–5 day `Maybe` follow-up task (`Workflow PDF p.3`), `24-48h` untouched lead escalation (`Workflow PDF p.2`), manual message-failure review flag (`Workflow PDF p.3`).

---

## 4. PII & Data Handling Classification

- All fields marked **PII = Yes** must comply with [security-rules.md](../.agents/rules/security-rules.md): mask in operational alerts, never store real customer PII in docs or test fixtures, and minimize PII sent to LLM nodes.
