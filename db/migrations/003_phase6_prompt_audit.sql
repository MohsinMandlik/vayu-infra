-- 003_phase6_prompt_audit.sql
-- Phase 6: Immutable prompt version enforcement, single-active-per-agent guarantee,
-- and complete prompt audit history.

-- 1. Guarantee only ONE active prompt version per agent (even under concurrent activations)
CREATE UNIQUE INDEX IF NOT EXISTS idx_prompt_one_active_per_agent
  ON prompt_versions (agent_id)
  WHERE status = 'active';

-- 2. Immutable prompt content trigger: prevents editing system_prompt/label/version_number once stored
CREATE OR REPLACE FUNCTION enforce_prompt_immutability()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.system_prompt IS DISTINCT FROM OLD.system_prompt
     OR NEW.label IS DISTINCT FROM OLD.label
     OR NEW.version_number IS DISTINCT FROM OLD.version_number
     OR NEW.agent_id IS DISTINCT FROM OLD.agent_id THEN
    RAISE EXCEPTION 'Prompt version content is immutable. Create a new version instead.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prompt_immutability ON prompt_versions;
CREATE TRIGGER trg_prompt_immutability
  BEFORE UPDATE ON prompt_versions
  FOR EACH ROW
  EXECUTE FUNCTION enforce_prompt_immutability();

-- 3. Prevent accidental deletion of active prompt version
CREATE OR REPLACE FUNCTION prevent_active_prompt_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status = 'active' THEN
    RAISE EXCEPTION 'Cannot delete the active prompt version. Activate or roll back to another version first.';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_active_prompt_delete ON prompt_versions;
CREATE TRIGGER trg_prevent_active_prompt_delete
  BEFORE DELETE ON prompt_versions
  FOR EACH ROW
  EXECUTE FUNCTION prevent_active_prompt_delete();

-- 4. Prompt audit history table
CREATE TABLE IF NOT EXISTS prompt_version_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id UUID NOT NULL REFERENCES agent_configurations(id) ON DELETE CASCADE,
  prompt_version_id UUID REFERENCES prompt_versions(id) ON DELETE SET NULL,
  previous_version_id UUID REFERENCES prompt_versions(id) ON DELETE SET NULL,
  action VARCHAR(32) NOT NULL CHECK (action IN ('CREATED', 'ACTIVATED', 'ROLLED_BACK', 'ARCHIVED', 'DELETED')),
  actor VARCHAR(120) NOT NULL DEFAULT 'system',
  notes TEXT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_prompt_audit_agent_time ON prompt_version_audit (agent_id, occurred_at DESC);
