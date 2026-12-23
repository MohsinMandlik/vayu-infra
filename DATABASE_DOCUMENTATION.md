# DATABASE_DOCUMENTATION.md — PostgreSQL Schema Reference

**Database Engine:** PostgreSQL 16 (`postgres:16-alpine` container `vayu-postgres`, port `5432`)  
**Migrations Applied:** `5` (`db/migrations/001` through `005`)  
**Seed Scripts:** `db/seed.sql` (base synthetic data), `db/seed_phase4.sql` (multilingual transcripts), `db/seed_phase7.sql` (1 suite + 15 test cases)

## Migrations
1. `001_initial_schema.sql` — Core 11 tables, FKs, indexes, `execution_mode` checks, `chk_rca_human_confirmation`.
2. `002_phase5_rca_upgrade.sql` — Exact 9 RCA categories, `campaign_id`, `investigation_status`, `resolved_at`, `source_fingerprint` unique index.
3. `003_phase6_prompt_audit.sql` — Single-active partial unique index, immutability trigger, active-delete guard trigger, `prompt_version_audit`.
4. `004_phase7_testing_framework.sql` — `test_suites`, 15 categories, `testing_method`, `diff_summary`, nullable latency timestamps.
5. `005_phase9_reports.sql` — `generated_reports` snapshot history.

## Entity Relationship Diagram

```mermaid
erDiagram
    campaigns ||--o{ leads : "groups"
    campaigns ||--o{ calls : "attributes"
    campaigns ||--o{ rca_reports : "tracks"
    leads ||--o{ calls : "receives"
    leads ||--o{ call_events : "emits"
    calls ||--o{ call_events : "logs"
    calls ||--o{ conversation_transcripts : "records"
    calls ||--o{ evaluation_results : "evaluated_by"
    calls ||--o{ rca_reports : "triggers"
    agent_configurations ||--o{ prompt_versions : "owns"
    agent_configurations ||--o{ prompt_version_audit : "audits"
    agent_configurations ||--o{ test_suites : "tested_by"
    prompt_versions ||--o{ evaluation_results : "scored_on"
    prompt_versions ||--o{ test_executions : "tested_in"
    test_suites ||--o{ test_cases : "contains"
    test_cases ||--o{ test_executions : "executed_as"
```

## Tables (14 + `schema_migrations`)

`campaigns`, `leads`, `agent_configurations`, `prompt_versions`, `prompt_version_audit`, `calls`, `call_events`, `conversation_transcripts`, `evaluation_results`, `rca_reports`, `test_suites`, `test_cases`, `test_executions`, `generated_reports`.
