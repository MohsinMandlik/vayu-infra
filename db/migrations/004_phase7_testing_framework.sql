-- 004_phase7_testing_framework.sql
-- Phase 7: AI Agent Testing Framework (suites, 15 categories, structured assertions,
-- regression tracking, and nullable latency timestamps).

CREATE TABLE IF NOT EXISTS test_suites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  suite_code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  description TEXT,
  agent_id UUID REFERENCES agent_configurations(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Extend test_cases for full Phase 7 metadata
ALTER TABLE test_cases
  ADD COLUMN IF NOT EXISTS suite_id UUID REFERENCES test_suites(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS evaluation_criteria JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS severity VARCHAR(16) NOT NULL DEFAULT 'MEDIUM',
  ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES agent_configurations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS prompt_version_id UUID REFERENCES prompt_versions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE test_cases DROP CONSTRAINT IF EXISTS test_cases_severity_check;
ALTER TABLE test_cases
  ADD CONSTRAINT test_cases_severity_check CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'));

-- Expand test_cases.category to support all 15 Phase 7 categories (plus Phase 2 legacy names)
ALTER TABLE test_cases DROP CONSTRAINT IF EXISTS test_cases_category_check;
ALTER TABLE test_cases
  ADD CONSTRAINT test_cases_category_check CHECK (category IN (
    'language_detection',
    'customer_intent_recognition',
    'question_relevance',
    'repeated_questions',
    'interruption_handling',
    'background_noise_handling',
    'lead_qualification',
    'objection_handling',
    'customer_opt_out',
    'human_escalation',
    'conversation_completion',
    'api_failure_handling',
    'telephony_failure_handling',
    'workflow_execution',
    'response_latency'
  ));

-- Extend test_executions with structured comparison, method & nullable latency timestamps
ALTER TABLE test_executions
  ADD COLUMN IF NOT EXISTS suite_id UUID REFERENCES test_suites(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS campaign_id UUID REFERENCES campaigns(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS testing_method VARCHAR(32) NOT NULL DEFAULT 'TEXT_SIMULATION',
  ADD COLUMN IF NOT EXISTS input_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS expected_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS diff_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS severity VARCHAR(16),
  ADD COLUMN IF NOT EXISTS duration_ms NUMERIC(10, 2) CHECK (duration_ms IS NULL OR duration_ms >= 0),
  ADD COLUMN IF NOT EXISTS request_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS llm_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS llm_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS tts_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS tts_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS total_latency_ms NUMERIC(10, 2) CHECK (total_latency_ms IS NULL OR total_latency_ms >= 0);

ALTER TABLE test_executions DROP CONSTRAINT IF EXISTS test_executions_testing_method_check;
ALTER TABLE test_executions
  ADD CONSTRAINT test_executions_testing_method_check CHECK (testing_method IN ('TEXT_SIMULATION', 'LIVE_VOICE_API'));

CREATE INDEX IF NOT EXISTS idx_test_cases_suite ON test_cases (suite_id);
CREATE INDEX IF NOT EXISTS idx_test_cases_category ON test_cases (category);
CREATE INDEX IF NOT EXISTS idx_test_exec_suite_prompt ON test_executions (suite_id, prompt_version_id, executed_at DESC);
CREATE INDEX IF NOT EXISTS idx_test_exec_agent_mode ON test_executions (agent_id, execution_mode, executed_at DESC);
CREATE INDEX IF NOT EXISTS idx_test_exec_campaign ON test_executions (campaign_id);
