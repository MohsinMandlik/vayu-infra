# Deployment & Operations — Vayu Infra Lead-to-Site-Visit Automation

> **Status Notice**: Only the local MCP target (`http://localhost:5678/api/v1`) is observed. All hosting, database, backup, environment-separation, TLS, and alerting details are marked `PENDING CONFIRMATION`.

---

## 1. Deployment Topology (`PENDING CONFIRMATION`)

| Aspect | Observed State | Pending Confirmation |
| :--- | :--- | :--- |
| **n8n API Base URL** | `http://localhost:5678/api/v1` (via MCP) | Public webhook domain, reverse proxy, TLS/SSL termination |
| **Hosting Runtime** | Local Docker Desktop container `businesslens-n8n` (`n8nio/n8n:latest`, port `5678:5678`, `isDocker: false` for MCP stdio on `win32`) | Docker Compose volume/DB setup, dedicated Vayu Infra container vs. shared `businesslens-n8n` isolation, CPU/RAM sizing, and `€60/mo` cloud plan conflict (`OQ-034`) |
| **Database Backend** | Unknown (`PENDING CONFIRMATION`) | SQLite vs. PostgreSQL; queue mode / Redis usage |
| **Environments** | Single local endpoint observed | Separate Dev / Staging / Production instances vs. tag-isolated workflows |
| **n8n Version** | Not exposed by Public API (`n8nVersionNote` in health check) | Exact installed n8n version & upgrade cadence |

---

## 2. n8n Draft vs. Published Execution Model

Observed from `n8n_get_workflow` MCP schema:
- n8n maintains a **draft** body (latest edits returned by `mode="full"`) separate from the **published active graph** (returned by `mode="active"`).
- Newly created workflows (`n8n_create_workflow`) start **inactive**.
- Modifying a workflow draft does **not** alter live webhook/schedule execution until explicitly published/activated.
- Agents must **never** activate or deactivate workflows autonomously without verified strict validation, passing tests, and explicit user authorization.

---

## 3. Release & Promotion Checklist

Before activating any workflow in production:
1. **Knowledge Base Verification**: Confirm no `PENDING CONFIRMATION` blocker remains for the workflow's rules, schema, or integrations.
2. **Pre-Deploy Backup / Version Snapshot**: Verify version history availability via `n8n_workflow_versions` and export current JSON baseline to `08_N8N_WORKFLOWS/`.
3. **Strict Validation**: Run `n8n_validate_workflow(id, {profile: "strict"})` — zero errors permitted.
4. **Security Audit**: Run `n8n_audit_instance` covering `hardcoded_secrets`, `unauthenticated_webhooks`, `error_handling`, and `data_retention`.
5. **Credential Verification**: Confirm production credentials exist in n8n Credentials store (never inspect or export secret values).
6. **Controlled Activation**: Activate via `n8n_update_partial_workflow` (`activateWorkflow`) only after explicit approval.
7. **Post-Activation Smoke Check**: Confirm execution stability via `n8n_executions` (`action="list"`, filtering `status="error"`).

---

## 4. Rollback Procedure

If an activated workflow exhibits errors, unexpected side effects, or data corruption:
1. **Immediate Containment**: Deactivate the affected workflow via `n8n_update_partial_workflow` (`deactivateWorkflow`) to halt new triggers.
2. **Inspect Failure State**: Query failed executions via `n8n_executions(action="get", mode="error", id="...")`.
3. **Compare & Restore**: Use `n8n_workflow_versions` (`list`, `diff`, `rollback`) or re-apply the last known-good sanitized JSON from `08_N8N_WORKFLOWS/`.
4. **Re-Validate & Re-Test**: Pass `strict` validation and synthetic test verification before re-activating.

---

## 5. Monitoring, Backup & Retention (`PENDING CONFIRMATION`)

- **Execution Retention & Pruning**: n8n execution history retention policy and DB pruning settings (`EXECUTIONS_DATA_PRUNE`, `EXECUTIONS_DATA_MAX_AGE`) — `PENDING CONFIRMATION`.
- **Database & Encryption Key Backup**: Automated backup schedule for n8n database and `N8N_ENCRYPTION_KEY` (critical: losing `N8N_ENCRYPTION_KEY` renders stored credentials unreadable) — `PENDING CONFIRMATION`.
- **Operational Alerting**: Target alert channel (Slack, Email, Pager, etc.) for `WF-00` global Error Trigger and n8n downtime monitoring — `PENDING CONFIRMATION`.
- **API Key & Credential Rotation**: Rotation schedule and owner for `N8N_API_KEY`, `N8N_MCP_ACCESS_TOKEN` (if enabled), and external service credentials — `PENDING CONFIRMATION`.

