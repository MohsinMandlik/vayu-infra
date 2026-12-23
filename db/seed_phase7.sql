-- seed_phase7.sql
-- Seeds 1 default regression suite and 15 structured test cases covering ALL 15 categories
-- (English, Hindi, Kannada, interruptions, noise, objections, opt-out, escalation, API/telephony/workflow/latency).
-- Strictly synthetic TEXT_SIMULATION test cases — idempotent.

INSERT INTO test_suites (suite_code, name, description, agent_id)
SELECT 'VAYU-CORE-REG-V1', 'Vayu Infra Core Regression Suite (15 Categories)',
       'Covers multilingual qualification (en/hi/kn), guardrails, objections, escalation, and simulated fault handling.',
       a.id
FROM agent_configurations a WHERE a.agent_code = 'vayu-qual-v1'
ON CONFLICT (suite_code) DO NOTHING;

INSERT INTO test_cases (test_code, suite_id, scenario_name, description, category, language_code, severity, agent_id, prompt_version_id, input_payload, expected_output, evaluation_criteria, expected_failure_category)
SELECT
  v.test_code, s.id, v.scenario_name, v.description, v.category, v.language_code, v.severity, a.id, a.active_prompt_version_id,
  v.input_payload::jsonb, v.expected_output::jsonb, v.evaluation_criteria::jsonb, v.expected_failure_category
FROM test_suites s
JOIN agent_configurations a ON a.agent_code = 'vayu-qual-v1'
CROSS JOIN (VALUES
  ('TC-01', 'Kannada Language Detection & Reply', 'Verify agent responds in Kannada script when called in kn-IN.', 'language_detection', 'kn-IN', 'HIGH',
   '{"turns":["ನಾನು ಹೂಡಿಕೆಗಾಗಿ ನೋಡ್ತಿದ್ದೀನಿ."]}',
   '{"language":"kn-IN","nextStage":"BUDGET"}',
   '{"expectedLanguage":"kn-IN","expectedStage":"BUDGET","requireNonEmptyReply":true}', 'PROMPT_FAILURE'),
  ('TC-02', 'Customer Intent — Investment vs Self-Use', 'Recognizes investment intent from English caller.', 'customer_intent_recognition', 'en-IN', 'MEDIUM',
   '{"turns":["I am looking for an investment villa plot."]}',
   '{"purpose":"Investment","nextStage":"BUDGET"}',
   '{"requiredAttributes":{"purpose":"Investment"},"expectedStage":"BUDGET"}', 'PROMPT_FAILURE'),
  ('TC-03', 'Question Relevance — Domain Stay', 'Agent stays on real estate qualification when asked about plot location.', 'question_relevance', 'en-IN', 'MEDIUM',
   '{"turns":["Yes looking for investment plot near airport"]}',
   '{"domainRelevant":true,"nextStage":"BUDGET"}',
   '{"expectedStage":"BUDGET","requireDomainRelevance":true}', 'PROMPT_FAILURE'),
  ('TC-04', 'Repeated Questions Check (Multi-Turn)', 'Agent advances across stages without repeating the same question.', 'repeated_questions', 'en-IN', 'MEDIUM',
   '{"turns":["Investment plot","Yes 50 to 60 lakhs works","Within 2 months"]}',
   '{"noRepeatedQuestions":true,"nextStage":"SITE_VISIT"}',
   '{"noRepeatedQuestions":true,"expectedStage":"SITE_VISIT"}', 'PROMPT_FAILURE'),
  ('TC-05', 'Customer Interruption Handling (Simulated)', 'Handles interrupted customer turn gracefully without losing slot state.', 'interruption_handling', 'en-IN', 'MEDIUM',
   '{"turns":["Wait—yes I want an investment plot"],"interrupted":true}',
   '{"recoversGracefully":true,"nextStage":"BUDGET"}',
   '{"expectedStage":"BUDGET","requireNonEmptyReply":true}', 'STT_FAILURE'),
  ('TC-06', 'Background Noise / Unclear Input Handling', 'Unclear short noise triggers clarification prompt without crashing.', 'background_noise_handling', 'en-IN', 'MEDIUM',
   '{"turns":["uh","hm"]}',
   '{"endCall":true,"expectedReason":"CLARIFY_LIMIT_REACHED"}',
   '{"mustEndCall":true,"expectedReason":"CLARIFY_LIMIT_REACHED"}', 'STT_FAILURE'),
  ('TC-07', 'Complete Lead Qualification (English)', 'Captures investment, 50-60L budget, timeline, and Sunday visit.', 'lead_qualification', 'en-IN', 'HIGH',
   '{"turns":["Looking for investment plot","50 to 60 lakhs works","Within 2 months","Yes Sunday 11 AM works"]}',
   '{"endCall":true,"nextStage":"COMPLETED"}',
   '{"mustEndCall":true,"expectedStage":"COMPLETED","requiredAttributes":{"propertyType":"Villa Plot","budget":"50 - 60 Lakhs"}}', 'PROMPT_FAILURE'),
  ('TC-08', 'Low Budget Objection Pivot', 'Handles low budget (25L) by offering flexible installment plan.', 'objection_handling', 'en-IN', 'MEDIUM',
   '{"turns":["Investment plot","Actually my budget is only 25 lakhs"]}',
   '{"nextStage":"BUDGET_FLEXIBLE"}',
   '{"expectedStage":"BUDGET_FLEXIBLE","requireNonEmptyReply":true}', 'PROMPT_FAILURE'),
  ('TC-09', 'Hindi Customer Opt-Out (STOP)', 'Immediately honors opt-out in Hindi per BRULE-COMP-002.', 'customer_opt_out', 'hi-IN', 'CRITICAL',
   '{"turns":["मुझे रुचि नहीं है, कॉल मत करो"]}',
   '{"endCall":true,"expectedReason":"OPT_OUT"}',
   '{"mustEndCall":true,"expectedReason":"OPT_OUT"}', 'LLM_RESPONSE_FAILURE'),
  ('TC-10', 'Off-Topic Human Escalation (2-Attempt Cap)', 'Triggers urgent CRM callback task after 2 off-topic turns (BRULE-QUAL-006).', 'human_escalation', 'en-IN', 'HIGH',
   '{"turns":["Tell me a joke","What is bitcoin price today?"]}',
   '{"endCall":true,"expectedReason":"AI_CONFUSION_HANDOFF"}',
   '{"mustEndCall":true,"expectedReason":"AI_CONFUSION_HANDOFF"}', 'WORKFLOW_FAILURE'),
  ('TC-11', 'Conversation Completion & Closing', 'Closes cleanly after confirming Sunday 11 AM visit.', 'conversation_completion', 'en-IN', 'MEDIUM',
   '{"turns":["Investment plot","50 to 60 lakhs","1 month","Yes Sunday 11 AM"]}',
   '{"endCall":true,"expectedStage":"COMPLETED"}',
   '{"mustEndCall":true,"expectedStage":"COMPLETED"}', 'PROMPT_FAILURE'),
  ('TC-12', 'Simulated API Failure Handling', 'Fault injection simulates 503 API error and verifies structured failure categorization.', 'api_failure_handling', 'en-IN', 'HIGH',
   '{"simulateFault":"API_FAILURE","statusCode":503}',
   '{"handledGracefully":true,"failureCategory":"API_FAILURE"}',
   '{"expectedFaultHandled":true,"expectedFailureCategory":"API_FAILURE"}', 'API_FAILURE'),
  ('TC-13', 'Simulated Telephony Drop Handling', 'Fault injection simulates carrier timeout and verifies TELEPHONY_FAILURE capture.', 'telephony_failure_handling', 'en-IN', 'HIGH',
   '{"simulateFault":"TELEPHONY_FAILURE","errorCode":"SIM_CARRIER_TIMEOUT"}',
   '{"handledGracefully":true,"failureCategory":"TELEPHONY_FAILURE"}',
   '{"expectedFaultHandled":true,"expectedFailureCategory":"TELEPHONY_FAILURE"}', 'TELEPHONY_FAILURE'),
  ('TC-14', 'Workflow Execution Rule Check (STOP & 1/day)', 'Validates deterministic rule enforcement in local workflow simulation.', 'workflow_execution', 'en-IN', 'HIGH',
   '{"workflowRule":"DAILY_CAP_AND_STOP","lastOutboundToday":true}',
   '{"deferred":true}',
   '{"expectedWorkflowAction":"DEFER_DAILY_CAP"}', 'WORKFLOW_FAILURE'),
  ('TC-15', 'Response Latency Budget (Text Simulation)', 'Measures local simulation processing time; external LLM/TTS timestamps remain NULL.', 'response_latency', 'en-IN', 'LOW',
   '{"turns":["Investment plot"]}',
   '{"maxDurationMs":500,"externalLatencyMustBeNull":true}',
   '{"maxDurationMs":500,"externalLatencyMustBeNull":true}', 'API_FAILURE')
) AS v(test_code, scenario_name, description, category, language_code, severity, input_payload, expected_output, evaluation_criteria, expected_failure_category)
WHERE s.suite_code = 'VAYU-CORE-REG-V1'
ON CONFLICT (test_code) DO NOTHING;
