-- 002_phase5_rca_upgrade.sql
-- Phase 5: Upgrade rca_reports with exact 9 failure categories, campaign attribution,
-- investigation workflow status, resolution timing, and duplicate-prevention fingerprint.

ALTER TABLE rca_reports
  ADD COLUMN IF NOT EXISTS campaign_id UUID REFERENCES campaigns(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_fingerprint VARCHAR(192),
  ADD COLUMN IF NOT EXISTS investigation_status VARCHAR(24) NOT NULL DEFAULT 'OPEN',
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS investigation_notes TEXT;

-- Normalize failure_category check constraint to support exact Phase 5 taxonomy
ALTER TABLE rca_reports DROP CONSTRAINT IF EXISTS rca_reports_failure_category_check;
ALTER TABLE rca_reports
  ADD CONSTRAINT rca_reports_failure_category_check CHECK (failure_category IN (
    'STT_FAILURE',
    'TTS_FAILURE',
    'LLM_RESPONSE_FAILURE',
    'PROMPT_FAILURE',
    'WORKFLOW_FAILURE',
    'API_FAILURE',
    'CRM_SYNC_FAILURE',
    'TELEPHONY_FAILURE',
    'DATABASE_FAILURE'
  ));

-- Investigation workflow status check
ALTER TABLE rca_reports DROP CONSTRAINT IF EXISTS rca_reports_investigation_status_check;
ALTER TABLE rca_reports
  ADD CONSTRAINT rca_reports_investigation_status_check CHECK (
    investigation_status IN ('OPEN', 'INVESTIGATING', 'RESOLVED', 'CLOSED')
  );

-- Unique partial index to prevent duplicate auto-detected incidents
CREATE UNIQUE INDEX IF NOT EXISTS idx_rca_source_fingerprint
  ON rca_reports (source_fingerprint)
  WHERE source_fingerprint IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rca_campaign_id ON rca_reports (campaign_id);
CREATE INDEX IF NOT EXISTS idx_rca_investigation_status ON rca_reports (investigation_status, execution_mode);
