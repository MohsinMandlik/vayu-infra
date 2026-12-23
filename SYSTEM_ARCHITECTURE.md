# SYSTEM_ARCHITECTURE.md — Platform Architecture

**Platform:** Vayu Infra — Multilingual AI Voice Agent Deployment & Performance Intelligence Platform  
**Last Updated:** 21 December 2026

```mermaid
flowchart TB
    subgraph UI["Browser Client (http://localhost:3000/)"]
        DASH["Performance Intelligence Dashboard\nfrontend/public/intelligence.html\n+ css/intelligence.css + js/intelligence.js\n(Inline SVG Charts, Zero External CDNs)"]
    end

    subgraph CORE["Unified Node.js Platform Server (frontend/server.js :3000)"]
        LIB["lib/\nconfig.js | db.js | auth.js | logger.js"]
        SVC_EVT["services/events.js\nLifecycle Events"]
        SVC_AN["services/analytics.js\nSQL KPIs & Call Metrics"]
        SVC_EV["services/evaluator.js\n10-Criteria Evaluator"]
        SVC_RCA["services/rca.js\n9-Category RCA Engine"]
        SVC_PR["services/prompts.js\nImmutable Versioning & Diff"]
        SVC_TST["services/testing.js\n15-Category Test Runner"]
        SVC_FUN["services/funnel_analytics.js\n8-Stage Funnel & Correlations"]
        SVC_RPT["services/reports.js\nJSON / Markdown / Printable HTML"]
    end

    subgraph VOICE["Voice Studio (voice_studio/server.js :3001)"]
        DM["dialog_manager.js\n5-Language Rules"]
        SARVAM_GUARD["EXECUTION_MODE Guard\nBlocks Paid Calls in SIMULATION"]
    end

    subgraph INFRA["Local Docker Infrastructure ($0 Extra Cost)"]
        PG[("vayu-postgres\npostgres:16-alpine\n256MB cap | 5 Migrations")]
        REDIS[("redis:7-alpine\nDISABLED by default\n--profile cache")]
        N8N["n8n Workflows (WF-00 to WF-06)\n08_N8N_WORKFLOWS/ (active: false)"]
    end

    subgraph EXT["External Providers (LIVE Mode Only)"]
        SARVAM["Sarvam AI (TTS / STT / LLM)"]
        EXOTEL["Exotel Telephony (Phase 2 Blocked)"]
        GHL["GoHighLevel / CRM (Phase 2 Blocked)"]
    end

    DASH <-->|"HTTP JSON"| CORE
    CORE <-->|"pg Pool (max 8)"| PG
    CORE -.->|"Best-effort webhook bridge"| N8N
    CORE -.->|"Reuses dialog rules"| DM
    VOICE --> SARVAM_GUARD
    SARVAM_GUARD -.->|"LIVE mode only"| SARVAM
    N8N -.->|"Phase 2 live"| EXOTEL & GHL
```

## Key Architectural Principles

1. **Zero Additional Recurring Cost:** Uses only `pg` as an npm dependency, Node.js `v22` built-ins (`http`, `https`, `crypto`, `node:test`), inline SVG charts, and browser-native Print → Save as PDF.
2. **Strict `SIMULATION` vs. `LIVE` Separation:** Default `EXECUTION_MODE=SIMULATION` hard-blocks paid external API calls (`403 SIMULATION_MODE_GUARD`). Every operational table enforces `execution_mode IN ('SIMULATION', 'LIVE')`.
3. **Deterministic Core Before AI:** Funnel math, RCA confirmation gates, prompt immutability triggers, and `STOP` / `1 msg/day` business rules execute deterministically in PostgreSQL/Node.js.
4. **Evidence-Grounded Honesty:** Missing denominators return `null` (`—` / `Unavailable`), evaluator quotes must match exact transcript substrings, and RCA cannot auto-mark causes `CONFIRMED`.
