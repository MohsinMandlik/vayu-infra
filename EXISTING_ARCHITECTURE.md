# EXISTING_ARCHITECTURE.md — As-Is System Architecture

**Project:** Vayu Infra — Multilingual AI Voice & Lead-to-Site-Visit Automation Platform  
**Audit Date:** 21 December 2026  
**Classification:** Strictly As-Is (evidenced by repository code and exports; no proposed features included here).

---

## 1. High-Level As-Is Topology

The repository currently consists of **three decoupled runtime pieces** that share no persistent database:

1. **SmartHeart CRM Dashboard & Workflow Bridge (`frontend/`)** — Standalone Node.js HTTP server (`port 3000` default) serving a static HTML/CSS/JS dashboard backed by in-memory `initial_data.json`, optionally forwarding mock POST calls to local n8n webhooks.
2. **Voice Call Studio Backend (`voice_studio/`)** — Standalone Node.js HTTP server (`port 3000` default — **port conflict**) wrapping Sarvam AI REST APIs (TTS, STT, LLM) and a rule-based 5-language dialog manager. Its frontend HTML (`voice_studio/public/index.html`) is currently **empty (0 bytes)**.
3. **n8n Mock Workflows (`08_N8N_WORKFLOWS/`)** — Seven inactive (`active: false`) Phase 1 mock JSON exports (`WF-00` through `WF-06`) designed to run in a local Docker n8n instance (`http://localhost:5678`).

```mermaid
flowchart LR
    subgraph UI["Browser Clients"]
        CRMUI["frontend/public/index.html\n+ js/app.js (Static Vanilla JS)"]
        VSUI["voice_studio/public/index.html\n(EMPTY - 0 bytes)"]
    end

    subgraph NODE["Local Node.js Servers (No DB, No Auth, Port 3000 Collision)"]
        FE["frontend/server.js\nIn-memory initial_data.json\nexecutionLogs[] (max 50)"]
        VS["voice_studio/server.js\n+ dialog_manager.js\n(Hardcoded system prompt)"]
    end

    subgraph N8N["n8n Workflows (active: false, Mock Code Nodes Only)"]
        WF00["WF-00: Error & 24-48h Escalation\n(8 nodes)"]
        WF01["WF-01: Lead Intake & Dedup\n(12 nodes)"]
        WF02["WF-02: Qualification Orchestrator\n(24 nodes)"]
        WF03["WF-03: Match, Score & Route\n(12 nodes)"]
        WF04["WF-04: Standard+Cold Nurture\n(9 nodes)"]
        WF05["WF-05: Site Visit & Confirm\n(20 nodes)"]
        WF06["WF-06: Post-Visit Outcome\n(14 nodes)"]
    end

    subgraph EXT["External Services"]
        SARVAM["api.sarvam.ai\n(TTS / STT / LLM)"]
        UNIMPL["BLOCKED / NOT IMPLEMENTED:\nExotel, GoHighLevel/SmartHeart API,\nWhatsApp BSP, PostgreSQL"]
    end

    CRMUI <-->|"HTTP JSON"| FE
    FE -.->|"Best-effort POST\n/webhook/vayu-infra-mock/*"| WF01
    FE -.-> WF02
    FE -.-> WF03
    FE -.-> WF04
    FE -.-> WF05
    FE -.-> WF06

    WF01 --> WF02
    WF02 --> WF03
    WF03 --> WF04
    WF03 --> WF05
    WF04 --> WF05
    WF05 --> WF06

    WF01 -.-> WF00
    WF02 -.-> WF00
    WF03 -.-> WF00
    WF04 -.-> WF00
    WF05 -.-> WF00
    WF06 -.-> WF00

    VS <-->|"HTTPS (api-subscription-key)"| SARVAM
    VSUI -.->|"Unbuilt"| VS
```

---

## 2. Actual Purpose of Every n8n Workflow (`08_N8N_WORKFLOWS/`)

Verified directly by parsing each workflow JSON file:

| Workflow | n8n ID | Nodes | Active | Trigger(s) | Downstream Calls | Verified Purpose & Node Logic |
| :--- | :--- | ---: | :--- | :--- | :--- | :--- |
| `WF-00` | `NhuuQOq8IbTMBH3r` | 8 | `false` | `Error Trigger`, `Schedule Trigger` (24–48h check) | None | Masks PII in errors, logs sanitized error to mock DLQ + manager alert; runs scheduled check for leads untouched 24–48h. |
| `WF-01` | `bQo55uWNlxM0N19j` | 12 | `false` | `Webhook` `/vayu-infra-mock/lead-intake` | `WF-02` | Validates/normalizes lead payload, checks `STOP` opt-out, runs mock phone dedup (merge vs. create), sends instant mock WhatsApp welcome opener, forwards to `WF-02` if preference already provided. |
| `WF-02` | `1R17IHue9eDWsP3U` | 24 | `false` | `Webhook` `/vayu-infra-mock/qualification-reply`, `Execute Workflow Trigger` | `WF-03` | Checks `STOP`, branches Call vs. WhatsApp text. Call path mocks Sarvam+Exotel voice, retries 2x in `9am–9pm`, falls back to WA text. Text path evaluates completeness (`None` / `Partial` / `Full` / `AI_CONFUSION`), enforces 2-nudge cap, 2-clarify live transfer/urgent callback task, tags `best-effort match` when `budget + location` captured, forwards full/best-effort leads to `WF-03`. |
| `WF-03` | `1UUbMdyAQfpIpJ9A` | 12 | `false` | `Webhook` `/vayu-infra-mock/match-and-route`, `Execute Workflow Trigger` | `WF-05`, `WF-04` | Matches `budget + location + type` against mock CRM projects; no-match flags manual review + holding reply. Matched leads receive 2-axis score (`Hot/Standard` × `Warm/Cold`) and regional assign. Routes `Hot+Warm` / `Standard+Warm` → `WF-05`; `Hot+Cold` → SM personal call (no bot); `Standard+Cold` → `WF-04`. |
| `WF-04` | `1rIcDz65n7u6an1I` | 9 | `false` | `Webhook` `/vayu-infra-mock/nurture-step`, `Execute Workflow Trigger` | `WF-05` | Evaluates `STOP`, positive reply (Warm takeover → `WF-05`), enforces global `max 1 msg/day` cap (defers outbound if capped), sends next step in 5-step sequence, or moves unresponsive lead to 3–6 month long-term nurture. |
| `WF-05` | `w2eMWTd3rEASLCee` | 20 | `false` | `Webhook` `/vayu-infra-mock/site-visit-event`, `Execute Workflow Trigger` | `WF-06` | Handles `STOP`, CRM Manager pre-visit prep & booking, immediate send-fail check (invalid number flag), day-of/day-before `Yes/No` confirmation + 1 nudge + escalation call, reschedule routing (1 attempt → nurture if unanswered), and forwards attendance events to `WF-06`. |
| `WF-06` | `gybFJKTPrbAyTAgA` | 14 | `false` | `Webhook` `/vayu-infra-mock/post-visit-outcome`, `Execute Workflow Trigger` | None | Handles `STOP`, splits attended vs. no-show. No-show: 1st gets 1 automated reschedule prompt; repeat hands to Sales Manager. Attended: watches `outcome_status` (`Yes` → brochure kit & SM closing handoff; `Maybe` → 3–5d CRM Manager task, no auto msg; `No` → 3–6m nurture). |

**Cross-cutting observation:** Every workflow `WF-01`–`WF-06` sets `settings.errorWorkflow = "NhuuQOq8IbTMBH3r"` (`WF-00`). None attach any credentials (`hasCredentials: false`).

---

## 3. Existing API Endpoints

### 3.1 `frontend/server.js` (SmartHeart CRM Bridge)

| Method | Path | Behavior | Persistence |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/data` | Returns entire `appState` + `executionLogs` | In-memory |
| `POST` | `/api/leads` | Phone dedup + create/merge lead + mock `WF-01` forward | In-memory |
| `POST` | `/api/leads/:id/qualify` | Marks lead qualified + mock `WF-02` forward | In-memory |
| `POST` | `/api/leads/:id/match` | Computes `Hot/Standard` (budget ≥ 50L) + `Warm/Cold` + mock `WF-03` | In-memory |
| `POST` | `/api/leads/:id/nurture` | Enforces 1 msg/day cap using `lastOutboundDate` + mock `WF-04` | In-memory |
| `POST` | `/api/leads/:id/book-visit` | Sets slot & chauffeur flag + increments KPIs + mock `WF-05` | In-memory |
| `POST` | `/api/leads/:id/visit-outcome` | Handles `Yes`/`Maybe`/`No-Show`/`No` + mock `WF-06` | In-memory |
| `POST` | `/api/leads/:id/stop` | Sets `optedOut = true` + mock `WF-02` forward | In-memory |
| `POST` | `/api/actions/auto-distribute` | Bulk promotes `New Lead` → `Qualified` and removes `alert-01` | In-memory |
| `POST` | `/api/actions/send-reminders` | Removes `alert-02` (mock reminder log) | In-memory |
| `POST` | `/api/actions/confirm-visits` | Removes `alert-03` and adds 3 to `confirmed` | In-memory |
| `POST` | `/api/dispatcher/toggle` | Toggles `executiveAttention.dispatcher.enabled` | In-memory |
| `POST` | `/api/workflows/trigger/:code` | Triggers mock webhook bridge for `WF-00`–`WF-06` | In-memory |
| `GET` | `/api/workflows/executions` | Returns last 50 in-memory execution entries | In-memory |

### 3.2 `voice_studio/server.js` (Sarvam Voice API Server)

| Method | Path | Behavior | External Call |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/status` | Returns whether `SARVAM_API_KEY` is configured + masked key + 5 languages | None |
| `POST` | `/api/save-key` | Writes `SARVAM_API_KEY` directly to `.env` (**unauthenticated**) | Local FS write |
| `GET` | `/api/scripts?lang=<code>` | Returns static 5-turn qualification script for `en/kn/hi/te/ta-IN` | None |
| `POST` | `/api/process-turn` | Runs `dialogManager.evaluateTurn` + Sarvam LLM (with fallback) + Sarvam TTS | `api.sarvam.ai` |
| `POST` | `/api/tts` | Calls Sarvam `/text-to-speech` (`bulbul:v4-flash` / `bulbul:v3`, 24kHz) | `api.sarvam.ai` |
| `POST` | `/api/stt` | Multipart upload to Sarvam `/speech-to-text` (`saaras:v2`) | `api.sarvam.ai` |
| `POST` | `/api/save-recording` | Streams raw audio request body to `voice_studio/recordings/*.wav` | Local FS write |
| `GET` | `/recordings/:fileName` | Serves saved `.wav` file for download | Local FS read |

---

## 4. Existing Data Structures

No relational schema exists. Current data shapes are ad-hoc JSON objects in `frontend/public/data/initial_data.json`:
- `user`, `kpis[]` (12 static cards), `aiInsights[]`, `customerJourney` (8 stages with static counts), `keyConversionRates[]`, `siteVisitOverview` (`metrics` + `funnel`), `activeProjects[]`, `projectPerformance[]`, `sourceShare`, `recentLeads[]` (5 sample records with `qualification` sub-object), `inventoryOverview`, `executiveAttention`, `workflows[]`.

`voice_studio/dialog_manager.js` maintains no persistence; caller passes `{ currentStage, state: { attributes, clarifyAttempts } }` per HTTP turn.
