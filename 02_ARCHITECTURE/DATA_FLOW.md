# Data Flow — Vayu Infra Lead-to-Site-Visit Automation

> **Status Notice**: The 8-stage pipeline below provides a structural overview; authoritative Vayu Infra branching logic from `09_SOURCE_DOCUMENTS/Vayu Infra Workflow.pdf` (pp.1–3) is preserved in [BUSINESS_RULES.md](../03_BUSINESS_LOGIC/BUSINESS_RULES.md). Exact external API read/write targets and state values remain `PENDING CONFIRMATION` until CRM access is verified in [INTEGRATION_SPECIFICATIONS.md](../04_INTEGRATIONS/INTEGRATION_SPECIFICATIONS.md).

---

## 1. End-to-End Logical Pipeline Stages

```mermaid
flowchart TD
    S1["Stage 1: Inbound Lead Capture (PENDING SOURCE)"]
    S2["Stage 2: Payload Validation, Normalization & Idempotency"]
    S3["Stage 3: Deduplication Check against System of Record (PENDING)"]
    S4["Stage 4: Qualification & Optional AI Enrichment (PENDING)"]
    S5["Stage 5: Lead Routing & Owner Assignment (PENDING)"]
    S6["Stage 6: Site-Visit Scheduling & Slot Confirmation (PENDING)"]
    S7["Stage 7: Pre-Visit Reminders, Reschedule & No-Show Loop (PENDING)"]
    S8["Stage 8: Visit Completion & Post-Visit Handoff (PENDING)"]
    ERR["Error / Dead-Letter & Alert Path (PENDING)"]

    S1 --> S2
    S2 --> S3
    S3 --> S4
    S4 --> S5
    S5 --> S6
    S6 --> S7
    S7 --> S8

    S1 -.-> ERR
    S2 -.-> ERR
    S3 -.-> ERR
    S4 -.-> ERR
    S5 -.-> ERR
    S6 -.-> ERR
    S7 -.-> ERR
```

---

## 2. Stage-by-Stage Logical Contracts

### Stage 1: Inbound Lead Capture
- **Inputs**: Raw inbound payload from authorized lead source (`PENDING CONFIRMATION`).
- **Processing**: Receive event via trigger (webhook, polling, or form trigger), capture raw metadata (`received_at`, `source_channel`), and verify trigger authentication/signature.
- **Outputs**: Raw event envelope passed to Stage 2.

### Stage 2: Normalization & Idempotency Guard
- **Inputs**: Raw event envelope.
- **Processing**: Validate required structural fields, normalize phone/email formats (`PENDING CONFIRMATION` country/format rules), generate internal `correlation_id`, and check `idempotency_key` (`PENDING CONFIRMATION` store).
- **Outputs**: Normalized canonical lead payload (`DATA_DICTIONARY.md` schema `PENDING CONFIRMATION`).

### Stage 3: Deduplication & Record Sync
- **Inputs**: Normalized lead payload.
- **Processing**: Query authoritative System of Record (`PENDING CONFIRMATION`) using Vayu Infra deduplication keys (`PENDING CONFIRMATION`). Apply original Vayu Infra duplicate policy (merge, attach new inquiry, or reject — `PENDING CONFIRMATION`).
- **Outputs**: Resolved lead/contact reference ID + action flag (`NEW` vs. `EXISTING_UPDATED` vs. `IGNORED`).

### Stage 4: Qualification & Enrichment
- **Inputs**: Resolved lead payload.
- **Processing**:
  - Check DND/opt-out status (`STOP` handling).
  - Channel selection: Instant WhatsApp welcome opener offering text qualification vs. AI voice calling.
  - If **Voice Call** selected: Trigger multilingual AI voice agent (Sarvam AI / Exotel) supporting 5 confirmed languages: **English (Primary)**, **Kannada**, **Hindi**, **Telugu**, and **Tamil**. Unanswered calls retry 2x within 9am–9pm slots, then fall back to WhatsApp text.
  - Evaluate the 6 required qualification fields (`property_type`, `location`, `budget`, `purpose`, `timeline`, `visit_readiness`) and normalize answers into standard English fields.
  - 2-clarify human escalation handoff if caller reply is confused or out of scope.
- **Outputs**: Qualification status (`FULL`, `PARTIAL`, `NONE`, `AI_CONFUSION`), normalized attributes, and `preferred_language`.

### Stage 5: Sales Routing & Assignment
- **Inputs**: Qualified (or raw, per Vayu Infra rules) lead record.
- **Processing**: Determine owner/team using confirmed Vayu Infra routing rules (`PENDING CONFIRMATION`), persist assignment in System of Record, and notify assignee (`PENDING CONFIRMATION`).
- **Outputs**: Assigned owner ID + SLA timer start event (`PENDING CONFIRMATION`).

### Stage 6: Site-Visit Scheduling & Confirmation
- **Inputs**: Eligible lead requesting or offered a site visit.
- **Processing**: Check slot availability (`PENDING CONFIRMATION`), enforce booking lead-time/capacity rules (`PENDING CONFIRMATION`), create Site Visit record, and dispatch booking confirmation (`PENDING CONFIRMATION`).
- **Outputs**: Confirmed Site Visit record (`visit_id`, `scheduled_start`, `location/site`, `assigned_coordinator`).

### Stage 7: Reminders, Rescheduling & No-Show Handling
- **Inputs**: Confirmed Site Visit record + inbound prospect replies/updates.
- **Processing**: Trigger scheduled reminders at confirmed intervals (`PENDING CONFIRMATION`), handle reschedule/cancellation requests, and process no-show transitions (`PENDING CONFIRMATION`).
- **Outputs**: Updated visit state (`CONFIRMED`, `RESCHEDULED`, `CANCELLED`, `NO_SHOW`, or `COMPLETED` — exact states `PENDING CONFIRMATION`).

### Stage 8: Visit Completion & Handoff
- **Inputs**: Visit outcome status (`PENDING CONFIRMATION`).
- **Processing**: Sync final site-visit outcome back to System of Record (`PENDING CONFIRMATION`) and trigger any authorized post-visit notification/handoff (`PENDING CONFIRMATION`).

---

## 3. Proposed Logical State Machine (`PROPOSED — PENDING CONFIRMATION`)

> All state names, transitions, and triggers below are generic placeholders awaiting confirmation against Vayu Infra's actual CRM/pipeline stages.

```mermaid
stateDiagram-v2
    [*] --> Captured : Inbound event normalized
    Captured --> DuplicateHandled : Matches existing record
    Captured --> Qualifying : New lead enters qualification
    DuplicateHandled --> Qualifying : Re-inquiry eligible
    DuplicateHandled --> ClosedOrIgnored : Duplicate suppressed

    Qualifying --> Qualified : Meets Vayu Infra criteria
    Qualifying --> Disqualified : Fails criteria or Opt-Out
    Qualifying --> Unresponsive : Qualification timeout

    Qualified --> VisitPending : Awaiting slot selection
    VisitPending --> VisitScheduled : Slot confirmed

    VisitScheduled --> VisitScheduled : Rescheduled
    VisitScheduled --> VisitCancelled : Cancelled by lead or team
    VisitScheduled --> VisitNoShow : Missed visit window
    VisitScheduled --> VisitCompleted : Site visit attended

    VisitNoShow --> VisitPending : Re-engagement eligible
    Disqualified --> [*]
    ClosedOrIgnored --> [*]
    VisitCancelled --> [*]
    VisitCompleted --> [*]
```

---

## 4. Failure, Retry & Dead-Letter Flow

- **Transient External Errors** (timeouts, HTTP `429`/`5xx`): Apply bounded exponential backoff retries at node/workflow level (`PENDING CONFIRMATION` retry counts).
- **Permanent Schema / Validation Errors** (HTTP `4xx` malformed payload, missing mandatory data): Do **not** blindly retry; route directly to the Error Handler with `correlation_id`, failing node name, and sanitized error summary (no PII/secrets in alerts).
- **Dead-Letter Replay**: Store failed event metadata (`PENDING CONFIRMATION` persistence mechanism) so operations can inspect and replay safely after root cause resolution.

