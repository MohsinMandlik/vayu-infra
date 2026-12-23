# Product Requirements Document (PRD) — Vayu Infra Lead-to-Site-Visit Automation

> **Document Status**: Baseline Reconciled (11 Nov 2026) — Core workflow requirements from `09_SOURCE_DOCUMENTS/Vayu Infra Workflow.pdf` (pp.1–3) and `vayu infra cost list.pdf` (pp.1–2) are now documented in [BUSINESS_REQUIREMENTS.md](./BUSINESS_REQUIREMENTS.md) and [BUSINESS_RULES.md](../03_BUSINESS_LOGIC/BUSINESS_RULES.md). Functional KPIs and operational thresholds below remain `PENDING CONFIRMATION` unless specified there.

---

## 1. Problem Statement (`PENDING CONFIRMATION`)

- **Current Manual Pain Points**: `PENDING CONFIRMATION` (e.g., lead response delays, manual follow-up tracking, scheduling friction, CRM entry overhead — exact current-state bottlenecks must be confirmed by Vayu Infra).
- **Desired Outcome**: Automate and standardize Vayu Infra's Lead-to-Site-Visit progression on self-hosted n8n while preserving Vayu Infra's exact business logic.

---

## 2. Target Personas (`PENDING CONFIRMATION`)

| Persona | Role in Lead-to-Site-Visit Lifecycle | Key Needs | Status |
| :--- | :--- | :--- | :--- |
| Prospective Lead / Buyer | Submits inquiry and potentially books/attends a site visit | Timely response, accurate answers, frictionless scheduling/rescheduling | `PENDING CONFIRMATION` |
| Presales / Inside Sales Agent | Qualifies leads and coordinates site-visit bookings | Clean lead context, deduplicated records, clear assignment & reminders | `PENDING CONFIRMATION` |
| Site Visit / Field Executive | Conducts physical or guided site visits | Confirmed visit schedule, prospect context, status check-in mechanism | `PENDING CONFIRMATION` |
| Sales / Operations Manager | Oversees pipeline conversion, SLA adherence, and team capacity | Audit visibility, SLA alerts, conversion/no-show metrics | `PENDING CONFIRMATION` |

---

## 3. Functional Scope (Lifecycle Stages)

Each capability slot below defines a structural placeholder in the Lead-to-Site-Visit lifecycle. **No specific channel, AI capability, or rule is assumed.**

| ID | Lifecycle Stage | Structural Capability Placeholder | Confirmation Required | Status |
| :--- | :--- | :--- | :--- | :--- |
| `FR-01` | **Lead Capture** | Ingest incoming leads from authorized Vayu Infra channels into a normalized internal structure | Which lead sources/webhooks/forms/portals exist; ingestion frequency (real-time vs. polling) | `PENDING CONFIRMATION` |
| `FR-02` | **Deduplication & Record Sync** | Identify duplicate inquiries vs. net-new leads and synchronize with system of record | Dedup keys (phone/email/project), update vs. ignore rules, CRM/DB choice | `PENDING CONFIRMATION` |
| `FR-03` | **Lead Qualification & Enrichment** | Collect or evaluate 6 qualification attributes via WhatsApp or multilingual AI voice call (calling agent speaks 5 confirmed languages: English primary, Kannada, Hindi, Telugu, Tamil) | Approved call scripts, exact response phrasing, CRM custom field IDs | `PARTIALLY CONFIRMED (Languages Set 16 Nov 2026)` |
| `FR-04` | **Lead Routing & Assignment** | Assign qualified/captured leads to the right project team or sales representative | Assignment logic (round-robin, project-based, territory, availability), fallback owner | `PENDING CONFIRMATION` |
| `FR-05` | **Site Visit Scheduling** | Propose/validate available visit slots and record confirmed bookings | Booking tool/calendar, slot rules, working hours, advance-notice constraints, confirmation trigger | `PENDING CONFIRMATION` |
| `FR-06` | **Reminders, Rescheduling & No-Show** | Send pre-visit notifications and handle confirmations, reschedules, cancellations, or no-shows | Approved messaging channels, templates, timing cadence, escalation paths | `PENDING CONFIRMATION` |
| `FR-07` | **Post-Visit Status & Reporting** | Capture site-visit outcome and trigger post-visit CRM updates or handoff | Outcome statuses, who updates them, whether post-visit follow-up is in scope | `PENDING CONFIRMATION` |

---

## 4. Non-Functional Requirements

| Category | Requirement | Target / Specification | Status |
| :--- | :--- | :--- | :--- |
| **Reliability & Idempotency** | Prevent duplicate lead records and duplicate outbound notifications on retries or webhook replays | Idempotency keys per inbound event and scheduled step | Confirmed Principle (Params `PENDING CONFIRMATION`) |
| **Response Latency** | Time from inbound lead receipt to initial acknowledgment/routing | `PENDING CONFIRMATION` (SLA target from Vayu Infra) | `PENDING CONFIRMATION` |
| **Throughput & Concurrency** | Peak daily/hourly lead volume and simultaneous executions supported by self-hosted n8n | `PENDING CONFIRMATION` | `PENDING CONFIRMATION` |
| **Auditability** | Traceability of every lead state transition, assignment, AI decision, and outbound message | Execution logs + status audit record (`PENDING CONFIRMATION` storage target) | Confirmed Principle (Store `PENDING CONFIRMATION`) |
| **Privacy & Consent** | Honor opt-out/DND preferences and minimize PII exposure | Exact regulatory/regional rules & consent text `PENDING CONFIRMATION` | `PENDING CONFIRMATION` |

---

## 5. Success Metrics & KPIs (`PENDING CONFIRMATION`)

- **First-Response Time (Speed-to-Lead)**: `PENDING CONFIRMATION`
- **Lead-to-Qualified Rate**: `PENDING CONFIRMATION`
- **Qualified-to-Site-Visit Booked Rate**: `PENDING CONFIRMATION`
- **Site Visit Show-Up / No-Show Rate**: `PENDING CONFIRMATION`
- **Automation Error / Manual Fallback Rate**: `PENDING CONFIRMATION`

---

## 6. Out of Scope

### Explicitly Out of Scope for Phase 0 (Current)
- Creating, editing, deleting, or activating n8n workflows on the connected n8n instance.
- Generating production AI prompts or external API connectors prior to business-rule confirmation.

### Potentially Out of Scope (Requires Confirmation)
- Post-site-visit negotiation, quotation, payment collection, or ERP/contract management (`PENDING CONFIRMATION`).
- Paid ad campaign management or upstream ad spend optimization (`PENDING CONFIRMATION`).
- Outbound voice calling / telephony IVR unless explicitly added to scope (`PENDING CONFIRMATION`).

