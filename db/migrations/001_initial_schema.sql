-- 001_initial_schema.sql
-- Vayu Infra — AI Voice Agent Deployment & Performance Intelligence Platform
-- Phase 2: Core relational schema, lifecycle event tracking, constraints & indexes

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Campaigns
CREATE TABLE IF NOT EXISTS campaigns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    campaign_code VARCHAR(64) NOT NULL UNIQUE,
    name VARCHAR(200) NOT NULL,
    source_channel VARCHAR(64) NOT NULL,
    target_project VARCHAR(160),
    default_language VARCHAR(16) NOT NULL DEFAULT 'en-IN',
    execution_mode VARCHAR(16) NOT NULL DEFAULT 'SIMULATION'
        CHECK (execution_mode IN ('SIMULATION', 'LIVE')),
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Leads (aligned with 02_ARCHITECTURE/DATA_DICTIONARY.md)
CREATE TABLE IF NOT EXISTS leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    campaign_id UUID REFERENCES campaigns(id) ON DELETE SET NULL,
    external_lead_ref VARCHAR(128) UNIQUE,
    name VARCHAR(160) NOT NULL,
    phone VARCHAR(32) NOT NULL,
    phone_normalized VARCHAR(24) NOT NULL,
    source VARCHAR(64) NOT NULL,
    campaign_ad VARCHAR(160),
    property_interest VARCHAR(160),
    property_type VARCHAR(64),
    location VARCHAR(160),
    budget_lakhs NUMERIC(10, 2),
    budget_label VARCHAR(64),
    purpose VARCHAR(64),
    timeline VARCHAR(64),
    intent_tier VARCHAR(32) CHECK (intent_tier IS NULL OR intent_tier IN ('Hot', 'Standard')),
    visit_readiness VARCHAR(32) CHECK (visit_readiness IS NULL OR visit_readiness IN ('Warm', 'Cold')),
    score_quadrant VARCHAR(32),
    stage VARCHAR(64) NOT NULL DEFAULT 'New Lead',
    assigned_rm VARCHAR(120),
    preferred_language VARCHAR(32) NOT NULL DEFAULT 'English',
    best_effort_match BOOLEAN NOT NULL DEFAULT FALSE,
    opted_out BOOLEAN NOT NULL DEFAULT FALSE,
    no_show_count INTEGER NOT NULL DEFAULT 0 CHECK (no_show_count >= 0),
    last_outbound_date DATE,
    nurture_step INTEGER NOT NULL DEFAULT 0 CHECK (nurture_step >= 0),
    visit_slot VARCHAR(120),
    chauffeur_requested BOOLEAN NOT NULL DEFAULT FALSE,
    outcome_status VARCHAR(32) CHECK (outcome_status IS NULL OR outcome_status IN ('Yes', 'Maybe', 'No', 'No-Show')),
    execution_mode VARCHAR(16) NOT NULL DEFAULT 'SIMULATION'
        CHECK (execution_mode IN ('SIMULATION', 'LIVE')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_leads_phone_mode ON leads (phone_normalized, execution_mode);
CREATE INDEX IF NOT EXISTS idx_leads_campaign_created ON leads (campaign_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_stage_mode ON leads (stage, execution_mode);
CREATE INDEX IF NOT EXISTS idx_leads_mode_created ON leads (execution_mode, created_at DESC);

-- 3. Agent Configurations
CREATE TABLE IF NOT EXISTS agent_configurations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_code VARCHAR(64) NOT NULL UNIQUE,
    name VARCHAR(160) NOT NULL,
    channel VARCHAR(32) NOT NULL DEFAULT 'voice'
        CHECK (channel IN ('voice', 'whatsapp', 'hybrid')),
    default_language VARCHAR(16) NOT NULL DEFAULT 'en-IN',
    supported_languages TEXT[] NOT NULL DEFAULT ARRAY['en-IN', 'kn-IN', 'hi-IN', 'te-IN', 'ta-IN'],
    llm_model VARCHAR(120) NOT NULL DEFAULT 'sarvam-105b-conversations',
    tts_model VARCHAR(120) NOT NULL DEFAULT 'bulbul:v4-flash',
    stt_model VARCHAR(120) NOT NULL DEFAULT 'saaras:v2',
    active_prompt_version_id UUID,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Prompt Versions
CREATE TABLE IF NOT EXISTS prompt_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES agent_configurations(id) ON DELETE CASCADE,
    version_number INTEGER NOT NULL CHECK (version_number >= 1),
    label VARCHAR(120) NOT NULL,
    system_prompt TEXT NOT NULL,
    change_summary TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'active', 'archived')),
    created_by VARCHAR(120) NOT NULL DEFAULT 'system',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (agent_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_prompt_versions_agent_status ON prompt_versions (agent_id, status);

-- Add FK from agent_configurations.active_prompt_version_id after prompt_versions exists
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE constraint_name = 'fk_agent_active_prompt'
          AND table_name = 'agent_configurations'
    ) THEN
        ALTER TABLE agent_configurations
            ADD CONSTRAINT fk_agent_active_prompt
            FOREIGN KEY (active_prompt_version_id)
            REFERENCES prompt_versions(id)
            ON DELETE SET NULL;
    END IF;
END $$;

-- 5. Calls
CREATE TABLE IF NOT EXISTS calls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    call_ref VARCHAR(128) UNIQUE,
    lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    campaign_id UUID REFERENCES campaigns(id) ON DELETE SET NULL,
    agent_id UUID REFERENCES agent_configurations(id) ON DELETE SET NULL,
    prompt_version_id UUID REFERENCES prompt_versions(id) ON DELETE SET NULL,
    channel VARCHAR(32) NOT NULL DEFAULT 'voice'
        CHECK (channel IN ('voice', 'whatsapp')),
    language_code VARCHAR(16) NOT NULL DEFAULT 'en-IN',
    provider VARCHAR(64) NOT NULL DEFAULT 'SIMULATED',
    execution_mode VARCHAR(16) NOT NULL DEFAULT 'SIMULATION'
        CHECK (execution_mode IN ('SIMULATION', 'LIVE')),
    status VARCHAR(32) NOT NULL
        CHECK (status IN ('initiated', 'connected', 'completed', 'failed', 'no_answer', 'busy', 'cancelled')),
    duration_seconds NUMERIC(10, 2) CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
    avg_response_latency_ms NUMERIC(10, 2) CHECK (avg_response_latency_ms IS NULL OR avg_response_latency_ms >= 0),
    turn_count INTEGER NOT NULL DEFAULT 0 CHECK (turn_count >= 0),
    failure_category VARCHAR(32)
        CHECK (failure_category IS NULL OR failure_category IN (
            'STT', 'TTS', 'LLM', 'PROMPT', 'WORKFLOW', 'API', 'CRM_SYNC', 'TELEPHONY', 'DATABASE'
        )),
    error_code VARCHAR(64),
    error_message TEXT,
    recording_path TEXT,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    connected_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_calls_mode_started ON calls (execution_mode, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_campaign_started ON calls (campaign_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_lead_id ON calls (lead_id);
CREATE INDEX IF NOT EXISTS idx_calls_status_mode ON calls (status, execution_mode);
CREATE INDEX IF NOT EXISTS idx_calls_prompt_version ON calls (prompt_version_id);
CREATE INDEX IF NOT EXISTS idx_calls_failure_cat ON calls (failure_category) WHERE failure_category IS NOT NULL;

-- 6. Call / Lead Lifecycle Events (append-only)
CREATE TABLE IF NOT EXISTS call_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    correlation_id VARCHAR(128),
    lead_id UUID REFERENCES leads(id) ON DELETE CASCADE,
    call_id UUID REFERENCES calls(id) ON DELETE CASCADE,
    campaign_id UUID REFERENCES campaigns(id) ON DELETE SET NULL,
    event_type VARCHAR(48) NOT NULL CHECK (event_type IN (
        'lead_uploaded',
        'lead_validated',
        'call_initiated',
        'call_connected',
        'call_failed',
        'call_completed',
        'conversation_evaluated',
        'lead_qualified',
        'site_visit_scheduled',
        'follow_up_initiated',
        'opt_out_stop',
        'escalation_triggered',
        'nurture_step_sent',
        'message_deferred_daily_cap',
        'workflow_error'
    )),
    event_source VARCHAR(64) NOT NULL DEFAULT 'platform_api',
    execution_mode VARCHAR(16) NOT NULL DEFAULT 'SIMULATION'
        CHECK (execution_mode IN ('SIMULATION', 'LIVE')),
    error_category VARCHAR(32)
        CHECK (error_category IS NULL OR error_category IN (
            'STT', 'TTS', 'LLM', 'PROMPT', 'WORKFLOW', 'API', 'CRM_SYNC', 'TELEPHONY', 'DATABASE'
        )),
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_events_type_occurred ON call_events (event_type, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_mode_occurred ON call_events (execution_mode, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_lead_occurred ON call_events (lead_id, occurred_at ASC);
CREATE INDEX IF NOT EXISTS idx_events_call_occurred ON call_events (call_id, occurred_at ASC);
CREATE INDEX IF NOT EXISTS idx_events_campaign_type ON call_events (campaign_id, event_type);
CREATE INDEX IF NOT EXISTS idx_events_correlation ON call_events (correlation_id) WHERE correlation_id IS NOT NULL;

-- 7. Conversation Transcripts
CREATE TABLE IF NOT EXISTS conversation_transcripts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    call_id UUID NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
    turn_index INTEGER NOT NULL CHECK (turn_index >= 0),
    speaker VARCHAR(16) NOT NULL CHECK (speaker IN ('agent', 'customer', 'system')),
    text TEXT NOT NULL,
    detected_language VARCHAR(16),
    latency_ms NUMERIC(10, 2) CHECK (latency_ms IS NULL OR latency_ms >= 0),
    interrupted BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (call_id, turn_index)
);

CREATE INDEX IF NOT EXISTS idx_transcripts_call_turn ON conversation_transcripts (call_id, turn_index ASC);

-- 8. Evaluation Results
CREATE TABLE IF NOT EXISTS evaluation_results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    call_id UUID NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
    prompt_version_id UUID REFERENCES prompt_versions(id) ON DELETE SET NULL,
    execution_mode VARCHAR(16) NOT NULL DEFAULT 'SIMULATION'
        CHECK (execution_mode IN ('SIMULATION', 'LIVE')),
    evaluator_mode VARCHAR(24) NOT NULL
        CHECK (evaluator_mode IN ('HEURISTIC', 'LLM')),
    overall_score NUMERIC(5, 2) NOT NULL CHECK (overall_score >= 0 AND overall_score <= 100),
    criteria_scores JSONB NOT NULL DEFAULT '{}'::jsonb,
    identified_issues JSONB NOT NULL DEFAULT '[]'::jsonb,
    evidence_quotes JSONB NOT NULL DEFAULT '[]'::jsonb,
    expected_behavior TEXT,
    actual_behavior TEXT,
    recommended_improvement TEXT,
    evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_eval_call ON evaluation_results (call_id);
CREATE INDEX IF NOT EXISTS idx_eval_prompt_date ON evaluation_results (prompt_version_id, evaluated_at DESC);
CREATE INDEX IF NOT EXISTS idx_eval_mode_date ON evaluation_results (execution_mode, evaluated_at DESC);

-- 9. Root Cause Analysis (RCA) Reports
CREATE TABLE IF NOT EXISTS rca_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_code VARCHAR(64) NOT NULL UNIQUE,
    call_id UUID REFERENCES calls(id) ON DELETE SET NULL,
    event_id UUID REFERENCES call_events(id) ON DELETE SET NULL,
    execution_mode VARCHAR(16) NOT NULL DEFAULT 'SIMULATION'
        CHECK (execution_mode IN ('SIMULATION', 'LIVE')),
    failure_category VARCHAR(32) NOT NULL CHECK (failure_category IN (
        'STT', 'TTS', 'LLM', 'PROMPT', 'WORKFLOW', 'API', 'CRM_SYNC', 'TELEPHONY', 'DATABASE'
    )),
    issue_description TEXT NOT NULL,
    expected_behavior TEXT,
    actual_behavior TEXT,
    supporting_evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
    suspected_root_cause TEXT NOT NULL,
    confirmed_root_cause TEXT,
    confirmation_status VARCHAR(24) NOT NULL DEFAULT 'UNCONFIRMED'
        CHECK (confirmation_status IN ('UNCONFIRMED', 'CONFIRMED', 'REJECTED')),
    confirmed_by VARCHAR(120),
    confirmed_at TIMESTAMPTZ,
    severity VARCHAR(16) NOT NULL DEFAULT 'MEDIUM'
        CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    business_impact TEXT,
    recommended_action TEXT,
    retest_status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
        CHECK (retest_status IN ('PENDING', 'PASSED', 'FAILED', 'NOT_REQUIRED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Guard: cannot mark a suspected cause as CONFIRMED without human reviewer & timestamp
    CONSTRAINT chk_rca_human_confirmation CHECK (
        confirmation_status <> 'CONFIRMED'
        OR (confirmed_root_cause IS NOT NULL AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_rca_category_status ON rca_reports (failure_category, confirmation_status);
CREATE INDEX IF NOT EXISTS idx_rca_mode_created ON rca_reports (execution_mode, created_at DESC);

-- 10. Test Cases
CREATE TABLE IF NOT EXISTS test_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    test_code VARCHAR(64) NOT NULL UNIQUE,
    scenario_name VARCHAR(200) NOT NULL,
    category VARCHAR(64) NOT NULL CHECK (category IN (
        'english_conversation',
        'hindi_conversation',
        'kannada_conversation',
        'customer_interruption',
        'background_noise',
        'incorrect_customer_info',
        'unclear_response',
        'budget_qualification',
        'property_type_qualification',
        'customer_objection',
        'human_escalation',
        'customer_opt_out',
        'api_failure',
        'telephony_failure'
    )),
    language_code VARCHAR(16) NOT NULL DEFAULT 'en-IN',
    input_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    expected_output JSONB NOT NULL DEFAULT '{}'::jsonb,
    expected_failure_category VARCHAR(32),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Test Executions
CREATE TABLE IF NOT EXISTS test_executions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    test_case_id UUID NOT NULL REFERENCES test_cases(id) ON DELETE CASCADE,
    agent_id UUID REFERENCES agent_configurations(id) ON DELETE SET NULL,
    prompt_version_id UUID REFERENCES prompt_versions(id) ON DELETE SET NULL,
    execution_mode VARCHAR(16) NOT NULL DEFAULT 'SIMULATION'
        CHECK (execution_mode IN ('SIMULATION', 'LIVE')),
    actual_output JSONB NOT NULL DEFAULT '{}'::jsonb,
    passed BOOLEAN NOT NULL,
    failure_category VARCHAR(32),
    notes TEXT,
    executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_test_exec_case_prompt ON test_executions (test_case_id, prompt_version_id, executed_at DESC);
CREATE INDEX IF NOT EXISTS idx_test_exec_mode ON test_executions (execution_mode, executed_at DESC);
