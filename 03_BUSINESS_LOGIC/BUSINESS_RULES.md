# Business Rules — Vayu Infra Lead-to-Site-Visit Automation

> **Audit Status (Reconciled 11 Nov 2026)**: Authoritative Vayu Infra business rules below are preserved verbatim from `09_SOURCE_DOCUMENTS/Vayu Infra Workflow.pdf` (Pages 1–3) and `vayu infra cost list.pdf` (Pages 1–2). Unspecified operational parameters, thresholds, and contradicted values remain marked `PENDING CONFIRMATION`.

---

## 1. Original Business Logic Preservation Protocol

1. Original Vayu Infra rules from `09_SOURCE_DOCUMENTS/Vayu Infra Workflow.pdf` take strict precedence over generic automation patterns (`BR-CONF-003`).
2. Deterministic rules (deduplication, `1 msg/day` cap, `STOP` opt-out, retry counts, routing matrix, state transitions, escalation checks) must execute in deterministic n8n nodes (`If`, `Switch`, `Filter`, `Code`), never left to AI discretion (`ADR-007`).
3. Ambiguous thresholds and inter-source conflicts are logged in [OPEN_QUESTIONS_AND_DECISIONS.md](../07_DECISIONS/OPEN_QUESTIONS_AND_DECISIONS.md) and must not be guessed.

---

## 2. Preserved Vayu Infra Business Rules (`Vayu Infra Workflow.pdf`, pp.1–3)

### A. Ingestion & Capture Rules (`BRULE-ING-*`)
- `BRULE-ING-001` *(Workflow PDF, p.1)*: Accept leads from five channels: `Walk-in / Referral`, `Facebook / Instagram Ads`, `Property Portals`, `Direct WhatsApp Inbound`, and `Website Enquiry Form`.
- `BRULE-ING-002` *(Workflow PDF, p.1)*: New leads create a CRM record capturing `Name`, `Phone`, `Source`, and `Campaign/Ad`.
- `BRULE-ING-003` *(Workflow PDF, p.1)*: If `Name` was not provided at capture (e.g., direct WhatsApp inbound), AI asks for it during the welcome exchange.
- `BRULE-ING-004` *(`PENDING CONFIRMATION`)*: Exact phone normalization rules (country code default, validation) and invalid/spam filtering rules (`OQ-007`).

### B. Deduplication Rules (`BRULE-DEDUP-*`)
- `BRULE-DEDUP-001` *(Workflow PDF, p.1)*: Perform duplicate check using **phone number already in CRM?**.
- `BRULE-DEDUP-002` *(Workflow PDF, p.1)*: If `Existing`, merge into existing lead and update CRM; if `New`, create new lead in CRM.
- `BRULE-DEDUP-003` *(`PENDING CONFIRMATION`)*: Exact field-overwrite vs. append priority and re-inquiry cooldown rules when merging into an existing lead.

### C. Qualification, Voice Fallback & AI Handoff Rules (`BRULE-QUAL-*`)
- `BRULE-QUAL-001` *(Workflow PDF, p.1)*: Send **Instant welcome + opener (WhatsApp)** immediately regardless of time of day: `"Welcome! Are you looking for a plot or an apartment?"` plus choice to **continue in chat** or **speak with us**. *(Note `OQ-033`: CRM screenshot inventory also includes `Villa` — confirm opener wording).*
- `BRULE-QUAL-002` *(Workflow PDF, p.1)*: If lead selects **Call**, initiate AI voice qualification immediately. If unanswered, **retry 2x, queued to next business-hour slots (`9am-9pm`)**. If still no pickup, **fallback to WhatsApp text qualification**. *(Exact retry intervals `PENDING CONFIRMATION` — `OQ-018`).*
- `BRULE-QUAL-003` *(Workflow PDF, p.1)*: AI voice and WhatsApp text qualification must capture 6 attributes: `property type`, `location`, `budget`, `purpose`, `timeline`, `visit-readiness`.
- `BRULE-QUAL-004` *(Workflow PDF, p.1 — Location Capture)*: Offer broad-zone quick-reply options first. If lead free-types an area/landmark instead, match against per-project `"nearby area"` tags in CRM. Route unresolved cases to the AI-confusion handoff (`BRULE-QUAL-006`).
- `BRULE-QUAL-005` *(Workflow PDF, p.1 — Response Completeness)*:
  - **None (No response at all)**: Send **2 gentle nudges (spaced out, `1/day max`)**. If lead responds -> restart qualification. If no response -> move to **Unqualified nurture list (generic updates only, no personalization possible)**.
  - **Partial (some fields missing)**: Check **`Budget + location both captured?`**. If `Yes` -> **tag as best-effort match, proceed with available data** and save answers to CRM. If `No` -> re-ask missing fields *(max re-ask count `PENDING CONFIRMATION` — `OQ-022`)*.
  - **Full**: Save answers to CRM and continue to Page 2.
- `BRULE-QUAL-006` *(Workflow PDF, p.1 — AI Confusion / Scope Handoff)*: If lead asks something outside AI scope OR AI cannot understand reply after **2 clarify attempts** -> attempt **live transfer to dedicated support person**. If answered -> human takes over conversation. If unanswered -> AI gives graceful holding reply + creates **urgent CRM callback task (target response time set)** *(live-transfer target & target response minutes `PENDING CONFIRMATION` — `OQ-019`)*.
- `BRULE-QUAL-007` *(User Directive — 16 Nov 2026 — Multilingual Voice Calling Agent)*: The AI voice calling agent must support **5 languages**:
  1. **English** (Primary / default)
  2. **Kannada**
  3. **Hindi**
  4. **Telugu**
  5. **Tamil**  
  The agent must greet in English or adapt to caller language preference among these 5, converse fluently to capture the 6 required qualification fields, and normalize extracted data into English for CRM attributes and downstream routing.

### D. Project Matching, Scoring, Routing & Escalation Rules (`BRULE-ROUTE-*`)
- `BRULE-ROUTE-001` *(Workflow PDF, p.2 — Project Matching)*: Match `budget + location + type` against live project list in CRM.
  - **Match found**: Share matched project(s) with lead and proceed to scoring.
  - **No current match**: Flag to Sales / CRM Manager for manual review (waitlist, alternatives, or drop — human judgment); meanwhile AI gives a graceful holding reply (**no overpromising**).
- `BRULE-ROUTE-002` *(Workflow PDF, p.2 — Scoring Matrix)*: Score matched qualified leads on two axes: `Intent (Hot / Standard)` x `Visit-readiness (Warm / Cold)`. *(Exact scoring thresholds `PENDING CONFIRMATION` — `OQ-020`, `OQ-021`).*
- `BRULE-ROUTE-003` *(Workflow PDF, p.2 — Routing Matrix)*:
  - `HOT + WARM` -> **Priority track**
  - `HOT + COLD` -> **Sales Manager personal follow-up (no bot sequence)**
  - `STANDARD + WARM` -> **Normal visit scheduling**
  - `STANDARD + COLD` -> **Automated nurture sequence**
- `BRULE-ROUTE-004` *(Workflow PDF, p.2 — Assignment)*: Auto-assign to CRM Manager / Sales Manager (**by region / availability**). *(Exact mapping algorithm `PENDING CONFIRMATION` — `OQ-009`).*
- `BRULE-ROUTE-005` *(Workflow PDF, p.2 — CRM Privacy & Accountability `[outside automation scope]`)*: Each salesperson sees only their own assigned leads; reassignment is only possible at admin level.
- `BRULE-ROUTE-006` *(Workflow PDF, p.2 — Untouched Lead Escalation)*: Scheduled check (n8n) checks if lead is **untouched in CRM for `24-48h`** -> send escalation alert to manager. *(Conflict flagged `OQ-031`: `003952.png` UI shows `> 2 hrs` hot leads & `> 24 hrs` follow-ups overdue).*

### E. Follow-Up Sequence & Site Visit Booking Rules (`BRULE-VISIT-*`)
- `BRULE-VISIT-001` *(Workflow PDF, p.3 — Standard+Cold Automated Follow-up)*: Run 5-step WhatsApp sequence at **`max 1 msg/day`**:
  1. Project link + brochure
  2. `"Did you find time to visit?"`
  3. `"Would you like a call instead?"`
  4. Soft interest nudge (`"this project is seeing good interest"`)
  5. Soft close (`"we're here whenever you're free"`)
  - If lead responds positively at any point -> **Move to Warm: CRM Manager takes over**.
  - If no response after full sequence -> **Long-term nurture list (offers, deals, events)** with **soft revisit after 3–6 months** (`"new project launched, interested?"`; not permanently closed).
- `BRULE-VISIT-002` *(Workflow PDF, p.3 — Hot+Cold Pre-Visit)*: Sales Manager calls personally (Hot+Cold path only); if visit agreed -> hand over to CRM Manager.
- `BRULE-VISIT-003` *(Workflow PDF, p.3 — Warm Visit Coordination)*: For `Hot+Warm`, `Standard+Warm`, agreed `Hot+Cold`, or converted `Standard+Cold`, CRM Manager takes over: **pre-visit call, invite family, confirm slot, mention free transport arranged**. *(Slot rules & transport pickup details `PENDING CONFIRMATION` — `OQ-024`, `OQ-025`).*
- `BRULE-VISIT-004` *(Workflow PDF, p.3 — Booking Confirmation & Send Failure)*: Once site visit is booked -> send confirmation + location/brochure + reminders to lead + salesperson. Check **`Message send failed immediately? (invalid number etc.)`** -> if `Yes`, flag for manual check by CRM Manager.

### F. Pre-Visit Confirmation, No-Show & Post-Visit Rules (`BRULE-POST-*`)
- `BRULE-POST-001` *(Workflow PDF, p.3 — Day-of / Day-before Confirmation)*: Send pre-visit confirmation asking for `Yes/No` reply:
  - `Yes` -> visit proceeds as planned.
  - `No` -> routed to reschedule flow.
  - `No reply` -> send **1 follow-up nudge** -> if still no reply -> **escalate to CRM Manager for a call before the visit**.
- `BRULE-POST-002` *(Workflow PDF, p.3 — No-Show Handling)*: If lead did not attend (`No-show`):
  - **First no-show**: send **automated reschedule prompt (1 attempt only)**. If lead reschedules -> re-enter booked visit flow; if no response -> **Long-term nurture list (offers, deals, events)**.
  - **Repeat no-show (`No`)**: hand to **Sales Manager** for human judgment on whether to keep pursuing.
- `BRULE-POST-003` *(Workflow PDF, p.3 — Attended & Outcome Watching)*: When attended, **RM collects feedback on-site and sets Outcome status in CRM (`automation watches this field`)**:
  - `Yes` (**Interested**): send welcome message + welcome kit (**standard published info only, brochure-level; pricing/discount/payment-plan customization stays with Sales Manager personally**) -> **handoff to Sales Manager for closing** (booking stage and post-handoff escalation are **outside automation scope**).
  - `Maybe` (**"Considering" / discussing with family**): automation creates a task for **CRM Manager: personal follow-up in 3–5 days (not an automated message to the lead)** -> CRM Manager updates status after follow-up.
  - `No` (**Not interested**): marked and moved to **Long-term nurture list (offers, deals, events)**.

### G. Compliance, Frequency Cap & Regulatory Rules (`BRULE-COMP-*`)
- `BRULE-COMP-001` *(Workflow PDF, pp.1, 3)*: **`RULE: max 1 outbound message/day per lead across all sequences`**. *(Scope boundary regarding transactional confirmations & 24h replies `PENDING CONFIRMATION` — `OQ-014`).*
- `BRULE-COMP-002` *(Workflow PDF, pp.1, 3)*: If lead sends **`"STOP"` / opts out at any stage**, remove from all active sequences **immediately**.
- `BRULE-COMP-003` *(Workflow PDF, p.1)*: `ASSUMPTION`: Lead-gen and enquiry forms carry a TRAI/DND consent line — **must be verified before go-live** (`OQ-013`).
- `BRULE-COMP-004` *(Cost PDF, p.2)*: **DLT registration** must be completed under Vayu's business name if commercial SMS is used (`OQ-032`).
