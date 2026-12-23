-- seed.sql
-- Strictly SYNTHETIC seed data for SIMULATION mode only (execution_mode = 'SIMULATION').
-- Zero real customer PII. Zero live API credentials.
-- Idempotent: safe to re-run without duplicating rows.

-- Campaigns
INSERT INTO campaigns (campaign_code, name, source_channel, target_project, default_language, execution_mode, status)
VALUES
  ('SIM-META-BLR-EAST', '[SIM] Meta Ads — Bengaluru East Plots', 'Facebook Ads', 'Nrutu Phase 3', 'en-IN', 'SIMULATION', 'ACTIVE'),
  ('SIM-WEB-ORGANIC', '[SIM] Website Organic Inquiries', 'Website', 'Vayu Greens', 'en-IN', 'SIMULATION', 'ACTIVE'),
  ('SIM-PORTAL-99A', '[SIM] Property Portals (Indic Outreach)', 'Property Portal', 'Vayu Vista', 'kn-IN', 'SIMULATION', 'ACTIVE')
ON CONFLICT (campaign_code) DO NOTHING;

-- Agent Configuration
INSERT INTO agent_configurations (agent_code, name, channel, default_language, supported_languages, llm_model, tts_model, stt_model)
VALUES
  ('vayu-qual-v1', 'Vayu Infra Multilingual Qualification Agent', 'voice', 'en-IN',
   ARRAY['en-IN', 'kn-IN', 'hi-IN', 'te-IN', 'ta-IN'],
   'sarvam-105b-conversations', 'bulbul:v4-flash', 'saaras:v2')
ON CONFLICT (agent_code) DO NOTHING;

-- Prompt Versions (V1 baseline matching existing voice_studio/server.js inline prompt)
INSERT INTO prompt_versions (agent_id, version_number, label, system_prompt, change_summary, status, created_by)
SELECT a.id, 1, 'V1 — Initial Qualification Baseline',
  'You are a warm real estate sales consultant for Vayu Infra Aerotropolis. Capture property type, location, budget (50-60L plots near Bangalore Airport), purpose, timeline, and visit readiness. Keep replies under 2 short sentences in the caller language (English, Kannada, Hindi, Telugu, or Tamil). Honor STOP opt-outs immediately and escalate off-topic requests after 2 attempts.',
  'Baseline extracted from voice_studio/server.js inline prompt.',
  'active', 'seed_script'
FROM agent_configurations a WHERE a.agent_code = 'vayu-qual-v1'
ON CONFLICT (agent_id, version_number) DO NOTHING;

UPDATE agent_configurations a
SET active_prompt_version_id = pv.id
FROM prompt_versions pv
WHERE a.agent_code = 'vayu-qual-v1'
  AND pv.agent_id = a.id
  AND pv.version_number = 1
  AND a.active_prompt_version_id IS NULL;

-- Synthetic Leads (matching initial_data.json personas, strictly synthetic phone placeholders)
INSERT INTO leads (
  external_lead_ref, campaign_id, name, phone, phone_normalized, source,
  property_interest, property_type, location, budget_lakhs, budget_label,
  purpose, timeline, intent_tier, visit_readiness, score_quadrant,
  stage, assigned_rm, preferred_language, opted_out, execution_mode
)
VALUES
  ('SIM-LEAD-001', (SELECT id FROM campaigns WHERE campaign_code='SIM-META-BLR-EAST'),
   'Test Lead — Arjun S.', '+910000000001', '+910000000001', 'Facebook Ads',
   'Nrutu Phase 3', 'Villa', 'Bengaluru East', 55.00, '50 - 60 L',
   'End-use', '3 months', 'Hot', 'Warm', 'Hot+Warm',
   'Site Visit', 'Rohit Verma', 'English', FALSE, 'SIMULATION'),
  ('SIM-LEAD-002', (SELECT id FROM campaigns WHERE campaign_code='SIM-WEB-ORGANIC'),
   'Test Lead — Neha P.', '+910000000002', '+910000000002', 'Website',
   'Vayu Greens', 'Apartment', 'Bengaluru East', 45.00, '40 - 50 L',
   'Investment', 'Immediate', 'Standard', 'Warm', 'Standard+Warm',
   'Follow-up', 'Priya Nair', 'Kannada', FALSE, 'SIMULATION'),
  ('SIM-LEAD-003', (SELECT id FROM campaigns WHERE campaign_code='SIM-META-BLR-EAST'),
   'Test Lead — Rahul M.', '+910000000003', '+910000000003', 'WhatsApp',
   'Nrutu Phase 2', 'Villa', 'Sarjapur Road', 65.00, '60 - 70 L',
   'End-use', '1 month', 'Hot', 'Warm', 'Hot+Warm',
   'Negotiation', 'Amit Singh', 'Hindi', FALSE, 'SIMULATION'),
  ('SIM-LEAD-004', (SELECT id FROM campaigns WHERE campaign_code='SIM-PORTAL-99A'),
   'Test Lead — Sneha I.', '+910000000004', '+910000000004', 'Property Portal',
   'Vayu Vista', 'Plot', 'Whitefield', 40.00, '35 - 45 L',
   'Investment', '6 months', 'Standard', 'Cold', 'Standard+Cold',
   'Qualified', 'Priya Nair', 'Tamil', FALSE, 'SIMULATION'),
  ('SIM-LEAD-005', (SELECT id FROM campaigns WHERE campaign_code='SIM-WEB-ORGANIC'),
   'Test Lead — Vikram R.', '+910000000005', '+910000000005', 'Walk-in',
   'Vayu Elite', 'Villa', 'Hebbal North', 60.00, '55 - 65 L',
   'End-use', 'Immediate', 'Hot', 'Warm', 'Hot+Warm',
   'New Lead', 'Rohit Verma', 'Telugu', FALSE, 'SIMULATION')
ON CONFLICT (external_lead_ref) DO NOTHING;

-- Synthetic Calls (distinct connected, completed, failed, no_answer)
INSERT INTO calls (
  call_ref, lead_id, campaign_id, agent_id, prompt_version_id,
  channel, language_code, provider, execution_mode, status,
  duration_seconds, avg_response_latency_ms, turn_count, failure_category,
  error_code, error_message, started_at, connected_at, ended_at
)
SELECT
  'SIM-CALL-001', l.id, l.campaign_id, a.id, pv.id,
  'voice', 'en-IN', 'SIMULATED', 'SIMULATION', 'completed',
  112.5, 640.0, 5, NULL, NULL, NULL,
  NOW() - INTERVAL '2 days', NOW() - INTERVAL '2 days' + INTERVAL '8 seconds', NOW() - INTERVAL '2 days' + INTERVAL '120 seconds'
FROM leads l, agent_configurations a, prompt_versions pv
WHERE l.external_lead_ref = 'SIM-LEAD-001' AND a.agent_code = 'vayu-qual-v1' AND pv.agent_id = a.id AND pv.version_number = 1
ON CONFLICT (call_ref) DO NOTHING;

INSERT INTO calls (
  call_ref, lead_id, campaign_id, agent_id, prompt_version_id,
  channel, language_code, provider, execution_mode, status,
  duration_seconds, avg_response_latency_ms, turn_count, failure_category,
  error_code, error_message, started_at, connected_at, ended_at
)
SELECT
  'SIM-CALL-002', l.id, l.campaign_id, a.id, pv.id,
  'voice', 'kn-IN', 'SIMULATED', 'SIMULATION', 'completed',
  94.0, 780.0, 4, NULL, NULL, NULL,
  NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day' + INTERVAL '6 seconds', NOW() - INTERVAL '1 day' + INTERVAL '100 seconds'
FROM leads l, agent_configurations a, prompt_versions pv
WHERE l.external_lead_ref = 'SIM-LEAD-002' AND a.agent_code = 'vayu-qual-v1' AND pv.agent_id = a.id AND pv.version_number = 1
ON CONFLICT (call_ref) DO NOTHING;

INSERT INTO calls (
  call_ref, lead_id, campaign_id, agent_id, prompt_version_id,
  channel, language_code, provider, execution_mode, status,
  duration_seconds, avg_response_latency_ms, turn_count, failure_category,
  error_code, error_message, started_at, connected_at, ended_at
)
SELECT
  'SIM-CALL-003', l.id, l.campaign_id, a.id, pv.id,
  'voice', 'hi-IN', 'SIMULATED', 'SIMULATION', 'failed',
  14.0, NULL, 1, 'TELEPHONY', 'SIM_CARRIER_TIMEOUT', 'Simulated telephony connection dropped.',
  NOW() - INTERVAL '18 hours', NOW() - INTERVAL '18 hours' + INTERVAL '5 seconds', NOW() - INTERVAL '18 hours' + INTERVAL '19 seconds'
FROM leads l, agent_configurations a, prompt_versions pv
WHERE l.external_lead_ref = 'SIM-LEAD-003' AND a.agent_code = 'vayu-qual-v1' AND pv.agent_id = a.id AND pv.version_number = 1
ON CONFLICT (call_ref) DO NOTHING;

-- Synthetic Lifecycle Events (only insert if none exist yet for the call_ref/lead correlation)
INSERT INTO call_events (correlation_id, lead_id, call_id, campaign_id, event_type, event_source, execution_mode, payload, occurred_at)
SELECT 'sim-seed-001-upload', l.id, NULL, l.campaign_id, 'lead_uploaded', 'seed_script', 'SIMULATION',
       '{"source":"Facebook Ads","synthetic":true}'::jsonb, NOW() - INTERVAL '3 days'
FROM leads l WHERE l.external_lead_ref = 'SIM-LEAD-001'
  AND NOT EXISTS (SELECT 1 FROM call_events WHERE correlation_id = 'sim-seed-001-upload');

INSERT INTO call_events (correlation_id, lead_id, call_id, campaign_id, event_type, event_source, execution_mode, payload, occurred_at)
SELECT 'sim-seed-001-valid', l.id, NULL, l.campaign_id, 'lead_validated', 'seed_script', 'SIMULATION',
       '{"dedup":"NEW","synthetic":true}'::jsonb, NOW() - INTERVAL '3 days' + INTERVAL '1 minute'
FROM leads l WHERE l.external_lead_ref = 'SIM-LEAD-001'
  AND NOT EXISTS (SELECT 1 FROM call_events WHERE correlation_id = 'sim-seed-001-valid');

INSERT INTO call_events (correlation_id, lead_id, call_id, campaign_id, event_type, event_source, execution_mode, payload, occurred_at)
SELECT 'sim-seed-001-init', l.id, c.id, l.campaign_id, 'call_initiated', 'seed_script', 'SIMULATION',
       '{"channel":"voice","synthetic":true}'::jsonb, c.started_at
FROM leads l JOIN calls c ON c.call_ref = 'SIM-CALL-001' WHERE l.external_lead_ref = 'SIM-LEAD-001'
  AND NOT EXISTS (SELECT 1 FROM call_events WHERE correlation_id = 'sim-seed-001-init');

INSERT INTO call_events (correlation_id, lead_id, call_id, campaign_id, event_type, event_source, execution_mode, payload, occurred_at)
SELECT 'sim-seed-001-conn', l.id, c.id, l.campaign_id, 'call_connected', 'seed_script', 'SIMULATION',
       '{"synthetic":true}'::jsonb, c.connected_at
FROM leads l JOIN calls c ON c.call_ref = 'SIM-CALL-001' WHERE l.external_lead_ref = 'SIM-LEAD-001'
  AND NOT EXISTS (SELECT 1 FROM call_events WHERE correlation_id = 'sim-seed-001-conn');

INSERT INTO call_events (correlation_id, lead_id, call_id, campaign_id, event_type, event_source, execution_mode, payload, occurred_at)
SELECT 'sim-seed-001-comp', l.id, c.id, l.campaign_id, 'call_completed', 'seed_script', 'SIMULATION',
       '{"duration_seconds":112.5,"synthetic":true}'::jsonb, c.ended_at
FROM leads l JOIN calls c ON c.call_ref = 'SIM-CALL-001' WHERE l.external_lead_ref = 'SIM-LEAD-001'
  AND NOT EXISTS (SELECT 1 FROM call_events WHERE correlation_id = 'sim-seed-001-comp');

INSERT INTO call_events (correlation_id, lead_id, call_id, campaign_id, event_type, event_source, execution_mode, payload, occurred_at)
SELECT 'sim-seed-001-qual', l.id, c.id, l.campaign_id, 'lead_qualified', 'seed_script', 'SIMULATION',
       '{"score_quadrant":"Hot+Warm","synthetic":true}'::jsonb, c.ended_at + INTERVAL '1 minute'
FROM leads l JOIN calls c ON c.call_ref = 'SIM-CALL-001' WHERE l.external_lead_ref = 'SIM-LEAD-001'
  AND NOT EXISTS (SELECT 1 FROM call_events WHERE correlation_id = 'sim-seed-001-qual');

INSERT INTO call_events (correlation_id, lead_id, call_id, campaign_id, event_type, event_source, execution_mode, payload, occurred_at)
SELECT 'sim-seed-001-visit', l.id, c.id, l.campaign_id, 'site_visit_scheduled', 'seed_script', 'SIMULATION',
       '{"slot":"Sunday 11:00 AM IST","synthetic":true}'::jsonb, c.ended_at + INTERVAL '5 minutes'
FROM leads l JOIN calls c ON c.call_ref = 'SIM-LEAD-001' WHERE l.external_lead_ref = 'SIM-LEAD-001'
  AND NOT EXISTS (SELECT 1 FROM call_events WHERE correlation_id = 'sim-seed-001-visit');

INSERT INTO call_events (correlation_id, lead_id, call_id, campaign_id, event_type, event_source, error_category, execution_mode, payload, occurred_at)
SELECT 'sim-seed-003-fail', l.id, c.id, l.campaign_id, 'call_failed', 'seed_script', 'TELEPHONY', 'SIMULATION',
       '{"error_code":"SIM_CARRIER_TIMEOUT","synthetic":true}'::jsonb, c.ended_at
FROM leads l JOIN calls c ON c.call_ref = 'SIM-CALL-003' WHERE l.external_lead_ref = 'SIM-LEAD-003'
  AND NOT EXISTS (SELECT 1 FROM call_events WHERE correlation_id = 'sim-seed-003-fail');

-- Synthetic Transcripts for SIM-CALL-001
INSERT INTO conversation_transcripts (call_id, turn_index, speaker, text, detected_language, latency_ms, interrupted)
SELECT c.id, v.turn_index, v.speaker, v.text, v.detected_language, v.latency_ms, v.interrupted
FROM calls c
JOIN (VALUES
  (0, 'agent', 'Hello! Namaste, I am calling from Vayu Infra regarding Aerotropolis villa plots near Bangalore Airport. Are you looking for investment or self-use?', 'en-IN', 520, FALSE),
  (1, 'customer', 'I am looking for an investment plot.', 'en-IN', NULL, FALSE),
  (2, 'agent', 'Great choice! Our plots start around 50 to 60 Lakhs with BIAAPA approvals. Does this budget align with you?', 'en-IN', 680, FALSE),
  (3, 'customer', 'Yes, 50 to 60 Lakhs works. Can I visit Sunday 11 AM?', 'en-IN', NULL, FALSE),
  (4, 'agent', 'Excellent! I have scheduled your site visit for Sunday at 11:00 AM. Our manager will share the location pin on WhatsApp.', 'en-IN', 720, FALSE)
) AS v(turn_index, speaker, text, detected_language, latency_ms, interrupted) ON TRUE
WHERE c.call_ref = 'SIM-CALL-001'
ON CONFLICT (call_id, turn_index) DO NOTHING;
