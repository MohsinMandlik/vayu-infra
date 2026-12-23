-- 005_phase9_reports.sql
-- Phase 9: Persistent Report History & Snapshot Reproducibility

CREATE TABLE IF NOT EXISTS generated_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_code VARCHAR(64) NOT NULL UNIQUE,
  report_type VARCHAR(48) NOT NULL
    CHECK (report_type IN ('TECHNICAL_OPERATIONS', 'BUSINESS_PERFORMANCE')),
  report_format VARCHAR(16) NOT NULL DEFAULT 'JSON'
    CHECK (report_format IN ('JSON', 'MARKDOWN', 'HTML')),
  execution_mode VARCHAR(16) NOT NULL DEFAULT 'SIMULATION'
    CHECK (execution_mode IN ('SIMULATION', 'LIVE', 'ALL')),
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  data_coverage JSONB NOT NULL DEFAULT '{}'::jsonb,
  snapshot_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  generated_by VARCHAR(120) NOT NULL DEFAULT 'operator',
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_generated_reports_type_time
  ON generated_reports (report_type, generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_generated_reports_mode
  ON generated_reports (execution_mode, generated_at DESC);
