# System Architecture — Vayu Infra Lead-to-Site-Visit Automation

> **Architecture Boundary Notice (Reconciled 11 Nov 2026)**: The n8n MCP control plane is directly observed (`n8n-mcp` v`2.96.1`, live API auth blocked). External provider selections (`CRM reuse`, `Sarvam AI`, `Exotel`) represent **user/agency planning selections** or **source-document clues**—none have verified live API access, endpoints, or credentials yet.

---

## 1. Architectural Principles

1. **Orchestration in n8n**: n8n orchestrates inbound intake, deterministic state/rule processing, AI calls, scheduling triggers, and CRM synchronization (`ADR-001`).
2. **Reuse Existing CRM (`ADR-003`)**: Do not build a standalone replacement CRM or duplicate customer master DB; treat the existing CRM as the authoritative System of Record once its API is accessible.
3. **Deterministic Core Before AI (`ADR-007`)**: Deduplication, `1 msg/day` frequency caps, `STOP` opt-outs, call retry counts, routing quadrants, SLA escalation checks, and CRM state transitions execute deterministically in n8n nodes. AI handles bounded NLU/NLG tasks only (voice qualification, text extraction/clarification, free-text location understanding).
4. **Modular Workflow Decomposition** *(Working Architecture — `ASM-001`)*: Organize logical pipeline stages (`OPEN_QUESTIONS_AND_DECISIONS.md` Section 8) into focused workflows/sub-workflows with shared error handling.
5. **Idempotency & Credential Externalization**: Prevent duplicate processing on webhook retries (`correlation_id` / `idempotency_key`) and store all secrets strictly in n8n Credentials.

---

## 2. Component Inventory (Observed vs. Selected vs. Pending)

| Architectural Layer | Component / Clue in Sources | Classification | Verified State & Constraints |
| :--- | :--- | :--- | :--- |
| **Control & Authoring Plane** | `n8n-mcp` v`2.96.1` (`stdio`), Antigravity IDE | **Confirmed (Observed)** | Local tools + live Public API authenticated (`6` unrelated inactive workflows, `0` Vayu Infra workflows); `N8N_MCP_ACCESS_TOKEN` unset (`officialMcp.configured: false`). |
| **Workflow Runtime** | Self-hosted n8n (`http://localhost:5678/api/v1`) vs. Cost PDF `10k exec / 20 concurrent (€60/mo)` | **Selected (`ADR-001`) / Conflict** | `businesslens-n8n` running & API connected (`teamProjectsEnabled: false`, project `Personal`); target prod hosting & public HTTPS URL `PENDING CONFIRMATION`. |
| **Inbound Lead Channels** | Walk-in/Referral, Meta (FB/IG) Ads, Portals (e.g., 99Acres), Direct WhatsApp, Website Form (`Workflow PDF p.1`, `003932.png`) | **Source-Confirmed Scope** | Which sources push directly to CRM vs. n8n webhooks is `PENDING CONFIRMATION` (`OQ-003`). |
| **System of Record (CRM)** | Screenshots: `SmartHeart CRM & PORTFOLIO` (`003852`–`003952.png`); Cost PDF p.1: `Ghl wp integration:- $10` | **Pending Validation (`CTX-006`)** | **Do not assume GoHighLevel is confirmed solely from UI appearance.** API endpoints, auth, sub-account, and exact schema `BLOCKED` (`OQ-004`–`007`). |
| **WhatsApp Messaging** | Workflow PDF pp.1,3 + Cost PDF p.1 (`Marketing ₹0.8631`, `Utility ₹0.1150`, `Service`, `Ghl wp integration`) | **Source-Confirmed Channel** | Exact BSP/provider, approved sender number, and Meta templates `PENDING CONFIRMATION` (`OQ-010`–`012`). |
| **Voice AI Agent** | `Sarvam AI` (STT+LLM+TTS, `₹3.50/min`, Cost PDF p.1) | **Selected (`ADR-004`)** | 5 languages confirmed (English primary, Kannada, Hindi, Telugu, Tamil). Credentials, endpoints & approved script `BLOCKED` (`OQ-015`, `OQ-017`). GHL Voice AI excluded. |
| **Cloud Telephony** | `Exotel` (`₹0.50–1/min`, Cost PDF p.2) | **Selected (`ADR-005`)** | Explicitly pending client check on `7353` number (SIM vs. Exotel) & account setup (`OQ-016`). |
| **Text LLM API** | `GPT` (`$5` balance noted, Cost PDF p.1) | **Source Clue (Unverified)** | Exact OpenAI model, API credentials, and prompt store `PENDING CONFIRMATION` (`OQ-034`). |
| **Calendar / Site Visit Booking** | `Google Calendar` button & `Calendar` module visible in `003852.png`; Workflow PDF p.3 slot confirmation | **UI Clue / Unverified API** | Authoritative booking calendar (CRM internal vs. Google Calendar vs. GHL) `PENDING CONFIRMATION` (`OQ-023`). |
| **SMS / DLT Channel** | Cost PDF p.2 (`DLT registration`), `003952.png` (`Trigger SMS & GPS confirm link`) | **Conditional / Conflict** | Not present in `Vayu Infra Workflow.pdf` pp.1–3; SMS scope `PENDING CONFIRMATION` (`OQ-032`). |

---

## 3. Logical Architecture Diagram

```mermaid
flowchart LR
    subgraph EXT_IN["Inbound Lead Sources (Source PDF p.1)"]
        LS["Forms / Meta Ads / Portals / WhatsApp / Walk-in (Ingress Pending)"]
    end

    subgraph N8N["n8n Orchestration Core (Selected - API Connected)"]
        direction TB
        ING["Intake, Phone Dedup & Normalization"]
        QUAL["Qualification & Opt-Out / Frequency Guard"]
        MATCH["Project Match, 2-Axis Score & Routing"]
        SCHED["Follow-up Cadence, Visit Reminders & Escalations"]
        ERR["Global Error Trigger & Manual Flagging"]
    end

    subgraph EXT_OUT["External Systems (Selected / UI Clues - APIs Unverified)"]
        CRM["SmartHeart CRM / GHL Candidate (BLOCKED: API & Schema Unknown)"]
        WA["WhatsApp Business API (Provider Pending)"]
        VOICE["Sarvam AI + Exotel Voice (Selected - BLOCKED)"]
        LLM["GPT / LLM API (Cost PDF Clue - Pending)"]
        CAL["Calendar / Google Calendar Clue (Pending)"]
    end

    subgraph DEV["Control Plane (Observed)"]
        MCP["n8n-mcp v2.96.1 (Public API Connected)"]
    end

    LS -->|"Webhook / CRM Sync (Pending)"| ING
    ING --> QUAL
    QUAL <-->|"Bounded Text NLU"| LLM
    QUAL <-->|"Requested Call / 2x Retry"| VOICE
    QUAL --> MATCH
    MATCH --> SCHED

    ING <-->|"Dedup / Create / Update"| CRM
    MATCH <-->|"Project List / Nearby Tags"| CRM
    SCHED <-->|"Outcome Watch / Tasks"| CRM
    QUAL <-->|"Welcome / Text Qual / STOP"| WA
    SCHED <-->|"Nurturing / Reminders / STOP"| WA
    SCHED <-->|"Slots / Booking (Pending)"| CAL

    ING -.-> ERR
    QUAL -.-> ERR
    MATCH -.-> ERR
    SCHED -.-> ERR

    MCP -->|"localhost:5678/api/v1 (Authenticated)"| N8N
```

---

## 4. Infrastructure & Runtime Constraints (`PENDING CONFIRMATION`)

1. **n8n API Authentication (`OQ-027` / `BLK-002`)**: **Resolved (11 Nov 2026)** — Public API is authenticated (`6` unrelated inactive workflows observed; zero Vayu Infra workflows). Note: `N8N_MCP_ACCESS_TOKEN` remains unset.
2. **Public HTTPS Ingress (`OQ-028`)**: Inbound webhooks from CRM, WhatsApp, Sarvam, and Exotel cannot reach `http://localhost:5678` without a verified public HTTPS endpoint.
3. **Hosting & Capacity Conflict (`OQ-029`, `OQ-030`, `OQ-034`)**: Reconcile local self-hosted n8n vs. `vayu infra cost list.pdf` p.1 (`10k execution, 20 concurrent: €60/month`) once expected lead volume is confirmed.
