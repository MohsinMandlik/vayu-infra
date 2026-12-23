// Phase 9: Professional Report Generation Service
// - Supports TECHNICAL_OPERATIONS and BUSINESS_PERFORMANCE reports
// - Formats: JSON, MARKDOWN, printable HTML (browser Print -> Save as PDF, $0)
// - Pulls 100% live PostgreSQL data via existing Phase 2-8 services
// - Never fabricates metrics; distinguishes NULL vs 0, SIMULATION vs LIVE, SUSPECTED vs CONFIRMED
// - Persists frozen snapshots in generated_reports for reproducible report history
const crypto = require('crypto');
const { getPool } = require('../lib/db');
const { isUuid } = require('./events');
const { parseAnalyticsFilters, getDashboardSummary } = require('./analytics');
const { listEvaluations } = require('./evaluator');
const { getRcaDashboard } = require('./rca');
const { listPromptVersions, listAgents } = require('./prompts');
const { getTestingDashboard } = require('./testing');
const { getBusinessFunnelAnalytics } = require('./funnel_analytics');

const REPORT_TYPES = new Set(['TECHNICAL_OPERATIONS', 'BUSINESS_PERFORMANCE']);
const REPORT_FORMATS = new Set(['JSON', 'MARKDOWN', 'HTML']);

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmt(val, suffix = '') {
  if (val === null || val === undefined) return 'Unavailable';
  return `${val}${suffix}`;
}

function makeReportCode(type) {
  const pfx = type === 'TECHNICAL_OPERATIONS' ? 'TECH' : 'BIZ';
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rnd = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `RPT-${pfx}-${day}-${rnd}`;
}

function normalizeReportRequest(input = {}) {
  const reportType = String(input.report_type || input.reportType || 'TECHNICAL_OPERATIONS').trim().toUpperCase();
  if (!REPORT_TYPES.has(reportType)) {
    const err = new Error(`Invalid report_type "${reportType}". Allowed: TECHNICAL_OPERATIONS, BUSINESS_PERFORMANCE`);
    err.statusCode = 400;
    throw err;
  }
  const format = String(input.format || input.report_format || 'JSON').trim().toUpperCase();
  if (!REPORT_FORMATS.has(format)) {
    const err = new Error(`Invalid format "${format}". Allowed: JSON, MARKDOWN, HTML`);
    err.statusCode = 400;
    throw err;
  }
  const filters = parseAnalyticsFilters({
    mode: input.mode || 'SIMULATION',
    campaign_id: input.campaign_id || '',
    preset: input.preset || '30d',
    from: input.from || '',
    to: input.to || ''
  });
  const agentId = input.agent_id && isUuid(input.agent_id) ? input.agent_id : null;
  const promptVersionId = input.prompt_version_id && isUuid(input.prompt_version_id) ? input.prompt_version_id : null;
  const generatedBy = String(input.generated_by || 'operator').trim() || 'operator';

  return {
    reportType,
    format,
    generatedBy,
    filters: { ...filters, agentId, promptVersionId }
  };
}

async function buildTechnicalReportData(filters, meta) {
  const [summary, evaluations, rca, agents, prompts, testing] = await Promise.all([
    getDashboardSummary(filters),
    listEvaluations({ mode: filters.mode, campaignId: filters.campaignId, limit: 100 }),
    getRcaDashboard({ mode: filters.mode, campaignId: filters.campaignId }),
    listAgents(),
    listPromptVersions({ agentId: filters.agentId, mode: filters.mode }),
    getTestingDashboard({
      mode: filters.mode,
      agentId: filters.agentId,
      promptVersionId: filters.promptVersionId,
      campaignId: filters.campaignId,
      from: filters.from,
      to: filters.to
    })
  ]);

  const filteredEvals = filters.promptVersionId
    ? evaluations.filter(e => e.prompt_version_id === filters.promptVersionId)
    : evaluations;

  const avgEvalScore = filteredEvals.length
    ? Math.round((filteredEvals.reduce((s, e) => s + Number(e.overall_score), 0) / filteredEvals.length) * 10) / 10
    : null;

  const recommendations = [];
  if (summary.overview.failedCalls > 0) {
    recommendations.push({
      identifiedProblem: `${summary.overview.failedCalls} call(s) ended in failed status (${summary.overview.connectionFailures} pre-connection, ${summary.overview.postConnectionFailures} post-connection).`,
      supportingEvidence: `calls table: failedCalls=${summary.overview.failedCalls}, failureRate=${summary.overview.failureRate}%`,
      impact: 'Missed qualification attempts and potential wasted telephony credits.',
      recommendedAction: 'Audit TELEPHONY_FAILURE RCA entries and verify WF-02 2x retry/WhatsApp fallback.',
      priority: 'HIGH',
      status: 'OPEN',
      evidenceType: 'OBSERVATION'
    });
  }
  for (const inc of rca.incidents.slice(0, 5)) {
    recommendations.push({
      identifiedProblem: inc.issue_description,
      supportingEvidence: `${inc.incident_code} (${inc.failure_category}) — ${inc.confirmation_status}`,
      impact: inc.business_impact || 'Potential conversation or pipeline impact.',
      recommendedAction: inc.recommended_action || 'Investigate logs and confirm root cause.',
      priority: inc.severity,
      status: inc.investigation_status,
      evidenceType: inc.confirmation_status === 'CONFIRMED' ? 'CONFIRMED_FINDING' : 'HYPOTHESIS'
    });
  }

  return {
    metadata: {
      ...meta,
      title: 'Technical Operations Report — AI Voice Agent Platform',
      audience: ['AI Engineers', 'Deployment Strategists', 'Technical Ops', 'QA Engineers'],
      dataCoverage: {
        calls: summary.overview.totalCalls,
        evaluations: filteredEvals.length,
        rcaIncidents: rca.metrics.totalIncidents,
        promptVersions: prompts.length,
        testExecutions: testing.metrics.totalExecutions
      }
    },
    executiveSummary: {
      totalCalls: summary.overview.totalCalls,
      connectionRate: summary.overview.connectionRate,
      completionRate: summary.overview.completionRate,
      failureRate: summary.overview.failureRate,
      avgResponseLatencyMs: summary.overview.avgResponseLatencyMs,
      avgConversationQuality: avgEvalScore,
      openRcaIncidents: rca.metrics.openIncidents,
      humanConfirmedRca: rca.metrics.humanConfirmedIncidents,
      testPassRate: testing.metrics.passRate
    },
    agentOverview: agents.map(a => ({
      agentCode: a.agent_code,
      name: a.name,
      channel: a.channel,
      models: { llm: a.llm_model, tts: a.tts_model, stt: a.stt_model },
      activeVersion: a.active_version_number ? `v${a.active_version_number}` : null
    })),
    callStatistics: summary.overview,
    latencyAnalysis: {
      avgResponseLatencyMs: summary.overview.avgResponseLatencyMs,
      dailyTrend: summary.callAnalytics.dailyVolume.map(d => ({ date: d.date, avgLatencyMs: d.avgLatencyMs })),
      note: 'Unavailable latency measurements are reported as null/Unavailable, never zero.'
    },
    conversationQuality: {
      evaluatedCount: filteredEvals.length,
      avgOverallScore: avgEvalScore,
      samples: filteredEvals.slice(0, 10).map(e => ({
        callRef: e.call_ref,
        language: e.language_code,
        evaluatorMode: e.evaluator_mode,
        overallScore: Number(e.overall_score),
        issuesCount: Array.isArray(e.identified_issues) ? e.identified_issues.length : 0
      }))
    },
    technicalFailures: summary.callAnalytics.failureDistribution,
    rcaSummary: {
      metrics: rca.metrics,
      categories: rca.categoryDistribution,
      incidents: rca.incidents.slice(0, 20).map(i => ({
        incidentCode: i.incident_code,
        category: i.failure_category,
        severity: i.severity,
        confirmationStatus: i.confirmation_status,
        investigationStatus: i.investigation_status,
        suspectedRootCause: i.suspected_root_cause,
        confirmedRootCause: i.confirmed_root_cause,
        confirmedBy: i.confirmed_by
      }))
    },
    promptPerformance: prompts.map(p => ({
      version: `v${p.version_number}`,
      label: p.label,
      status: p.status,
      evalCount: p.evaluation_metrics.evalCount,
      avgOverall: p.evaluation_metrics.avgOverall
    })),
    testingResults: {
      metrics: testing.metrics,
      categoryFailures: testing.categoryFailures,
      disclaimer: 'TEXT_SIMULATION results validate dialog & workflow logic only — not microphone STT/telephony.'
    },
    recommendations
  };
}

async function buildBusinessReportData(filters, meta) {
  const [summary, funnelData] = await Promise.all([
    getDashboardSummary(filters),
    getBusinessFunnelAnalytics({
      mode: filters.mode,
      campaign_id: filters.campaignId || '',
      preset: filters.preset,
      from: filters.from || '',
      to: filters.to || ''
    })
  ]);

  const recommendations = (funnelData.insights || []).map(ins => ({
    identifiedProblem: ins.observation,
    supportingEvidence: JSON.stringify(ins.supportingMetrics),
    impact: ins.potentialBusinessImpact,
    recommendedAction: ins.recommendedAction,
    priority: ins.confidence === 'HIGH' ? 'HIGH' : 'MEDIUM',
    status: 'OPEN',
    evidenceType: String(ins.confidence).includes('correlation') ? 'HYPOTHESIS' : 'OBSERVATION'
  }));

  return {
    metadata: {
      ...meta,
      title: 'Business Performance Report — Lead-to-Site-Visit Platform',
      audience: ['Clients', 'Business Managers', 'Campaign Managers', 'Deployment Strategists'],
      dataCoverage: {
        campaigns: summary.overview.totalCampaigns,
        leads: summary.overview.totalLeads,
        calls: summary.overview.totalCalls,
        funnelCohort: funnelData.funnel.cohortSize,
        sources: funnelData.sources.length
      }
    },
    executiveSummary: {
      totalCampaigns: summary.overview.totalCampaigns,
      totalLeads: summary.overview.totalLeads,
      connectionRate: summary.overview.connectionRate,
      qualificationRate: summary.overview.qualificationRate,
      siteVisitConversionRate: summary.overview.siteVisitConversionRate,
      failureRate: summary.overview.failureRate,
      periodComparison: funnelData.periodComparison
    },
    campaignPerformance: funnelData.campaigns,
    leadSourceAnalysis: funnelData.sources,
    conversionFunnel: funnelData.funnel,
    dropOffAnalysis: funnelData.dropOffs,
    failureCorrelations: funnelData.correlations,
    observations: funnelData.insights,
    recommendations,
    outstandingRisks: [
      'Live CRM, WhatsApp BSP, Sarvam AI, and Exotel production integrations remain gated pending client credentials (Phase 2).',
      'Small SIMULATION sample sizes cannot be used to claim statistically significant causation.'
    ]
  };
}

function renderMarkdown(report) {
  const m = report.metadata;
  const lines = [
    `# ${m.title}`,
    '',
    `- **Report ID:** \`${m.reportCode}\``,
    `- **Report Type:** \`${m.reportType}\``,
    `- **Execution Mode:** \`${m.executionMode}\`${m.executionMode === 'SIMULATION' ? ' *(Synthetic data — zero live API spend)*' : ''}`,
    `- **Generated At:** ${m.generatedAt} (${m.timezone})`,
    `- **Generated By:** ${m.generatedBy}`,
    `- **Data Coverage:** ${Object.entries(m.dataCoverage).map(([k, v]) => `${k}: ${v}`).join(' | ')}`,
    '',
    '## Executive Summary',
    ''
  ];

  for (const [k, v] of Object.entries(report.executiveSummary)) {
    if (v && typeof v === 'object') continue;
    lines.push(`- **${k}:** ${fmt(v)}`);
  }

  if (m.reportType === 'TECHNICAL_OPERATIONS') {
    lines.push('', '## Call Statistics', '',
      '| Metric | Value |', '| :--- | ---: |',
      `| Total Calls | ${report.callStatistics.totalCalls} |`,
      `| Connection Rate | ${fmt(report.callStatistics.connectionRate, '%')} |`,
      `| Completion Rate | ${fmt(report.callStatistics.completionRate, '%')} |`,
      `| Failure Rate | ${fmt(report.callStatistics.failureRate, '%')} |`,
      `| Pre-Connection Failures | ${report.callStatistics.connectionFailures} |`,
      `| Post-Connection Failures | ${report.callStatistics.postConnectionFailures} |`,
      `| Avg Duration | ${fmt(report.callStatistics.avgCallDurationSec, 's')} |`,
      `| Avg Response Latency | ${fmt(report.callStatistics.avgResponseLatencyMs, ' ms')} |`,
      '', '## RCA Summary (Suspected vs. Human-Confirmed)', '',
      `- Total Incidents: ${report.rcaSummary.metrics.totalIncidents}`,
      `- Open Incidents: ${report.rcaSummary.metrics.openIncidents}`,
      `- Human-Confirmed: ${report.rcaSummary.metrics.humanConfirmedIncidents}`,
      `- Unconfirmed (Suspected): ${report.rcaSummary.metrics.unconfirmedIncidents}`,
      '', '## Agent Testing Results', '',
      `> ${report.testingResults.disclaimer}`, '',
      `- Total Executions: ${report.testingResults.metrics.totalExecutions}`,
      `- Pass Rate: ${fmt(report.testingResults.metrics.passRate, '%')}`,
      `- Avg External Latency: ${fmt(report.testingResults.metrics.avgLatencyMs, ' ms')}`
    );
  } else {
    lines.push('', '## 8-Stage Sequential Voice Funnel', '',
      '| Stage | Leads | Step Conv % | Overall % | Drop-off |',
      '| :--- | ---: | ---: | ---: | ---: |'
    );
    for (const s of report.conversionFunnel.stages) {
      lines.push(`| ${s.label} | ${s.count} | ${fmt(s.stepConversionRate, '%')} | ${fmt(s.overallConversionRate, '%')} | ${s.dropOffCount} |`);
    }
    const oc = report.conversionFunnel.otherChannels;
    lines.push('', `> Cross-channel note: ${oc.qualifiedWithoutCompletedCall} lead(s) qualified and ${oc.siteVisitsScheduledWithoutCompletedCall} site visit(s) scheduled without a completed voice call.`,
      '', '## Lead Source Performance', '',
      '| Source | Leads | Qualified | Qual % | Visit % |',
      '| :--- | ---: | ---: | ---: | ---: |'
    );
    for (const s of report.leadSourceAnalysis) {
      lines.push(`| ${s.source} | ${s.totalLeads} | ${s.qualifiedLeads} | ${fmt(s.qualificationRate, '%')} | ${fmt(s.siteVisitRate, '%')} |`);
    }
  }

  lines.push('', '## Recommendations', '');
  if (!report.recommendations.length) {
    lines.push('No recommendations generated for the selected filter scope.');
  } else {
    for (const r of report.recommendations) {
      lines.push(`- **[${r.priority} | ${r.evidenceType}]** ${r.identifiedProblem} — *Action:* ${r.recommendedAction} *(Evidence: ${r.supportingEvidence})*`);
    }
  }
  return lines.join('\n');
}

function renderPrintableHtml(report) {
  const m = report.metadata;
  const summaryRows = Object.entries(report.executiveSummary)
    .filter(([, v]) => !(v && typeof v === 'object'))
    .map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td class="num"><strong>${escapeHtml(fmt(v))}</strong></td></tr>`)
    .join('');

  const bodySections = m.reportType === 'TECHNICAL_OPERATIONS'
    ? `<h2>RCA Summary</h2>
       <p>Total: ${report.rcaSummary.metrics.totalIncidents} • Open: ${report.rcaSummary.metrics.openIncidents} • Human Confirmed: ${report.rcaSummary.metrics.humanConfirmedIncidents} • Unconfirmed: ${report.rcaSummary.metrics.unconfirmedIncidents}</p>
       <h2>Agent Testing</h2>
       <p><em>${escapeHtml(report.testingResults.disclaimer)}</em></p>
       <p>Executions: ${report.testingResults.metrics.totalExecutions} • Pass Rate: ${escapeHtml(fmt(report.testingResults.metrics.passRate, '%'))} • Avg Ext. Latency: ${escapeHtml(fmt(report.testingResults.metrics.avgLatencyMs, ' ms'))}</p>`
    : `<h2>8-Stage Sequential Voice Funnel</h2>
       <table><thead><tr><th>Stage</th><th class="num">Leads</th><th class="num">Step %</th><th class="num">Overall %</th><th class="num">Drop-off</th></tr></thead><tbody>
       ${report.conversionFunnel.stages.map(s => `<tr><td>${escapeHtml(s.label)}</td><td class="num">${s.count}</td><td class="num">${escapeHtml(fmt(s.stepConversionRate, '%'))}</td><td class="num">${escapeHtml(fmt(s.overallConversionRate, '%'))}</td><td class="num">${s.dropOffCount}</td></tr>`).join('')}
       </tbody></table>`;

  const recRows = report.recommendations.length
    ? report.recommendations.map(r => `<tr><td><strong>${escapeHtml(r.priority)}</strong></td><td>${escapeHtml(r.evidenceType)}</td><td>${escapeHtml(r.identifiedProblem)}</td><td>${escapeHtml(r.recommendedAction)}</td></tr>`).join('')
    : `<tr><td colspan="4">No recommendations for this filter scope.</td></tr>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(m.title)} (${escapeHtml(m.reportCode)})</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0F172A; margin: 32px; line-height: 1.5; }
    h1 { font-size: 22px; margin-bottom: 4px; }
    h2 { font-size: 16px; margin-top: 24px; border-bottom: 1px solid #CBD5E1; padding-bottom: 4px; page-break-after: avoid; }
    .meta { font-size: 12px; color: #475569; margin-bottom: 18px; background: #F8FAFC; padding: 12px; border: 1px solid #E2E8F0; border-radius: 6px; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #EEF2FF; color: #4338CA; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12.5px; page-break-inside: avoid; }
    th, td { border: 1px solid #E2E8F0; padding: 7px 9px; text-align: left; }
    th { background: #F8FAFC; }
    td.num, th.num { text-align: right; }
    @media print { body { margin: 14mm; } .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:14px;"><button onclick="window.print()" style="padding:7px 14px;cursor:pointer;">Print / Save as PDF</button></div>
  <h1>Vayu Infra — ${escapeHtml(m.title)}</h1>
  <div class="meta">
    <div><span class="badge">${escapeHtml(m.executionMode)}</span> <strong>${escapeHtml(m.reportCode)}</strong> • ${escapeHtml(m.reportType)}</div>
    <div>Generated: ${escapeHtml(m.generatedAt)} (${escapeHtml(m.timezone)}) • By: ${escapeHtml(m.generatedBy)}</div>
    <div>Coverage: ${escapeHtml(Object.entries(m.dataCoverage).map(([k, v]) => `${k}: ${v}`).join(' | '))}</div>
  </div>
  <h2>Executive Summary</h2>
  <table><thead><tr><th>Metric</th><th class="num">Value</th></tr></thead><tbody>${summaryRows}</tbody></table>
  ${bodySections}
  <h2>Recommendations</h2>
  <table><thead><tr><th>Priority</th><th>Type</th><th>Problem</th><th>Recommended Action</th></tr></thead><tbody>${recRows}</tbody></table>
</body>
</html>`;
}

function renderReportInFormat(report, format) {
  const fmtUpper = String(format || 'JSON').toUpperCase();
  if (fmtUpper === 'MARKDOWN') return renderMarkdown(report);
  if (fmtUpper === 'HTML') return renderPrintableHtml(report);
  return report;
}

async function generateReport(input = {}) {
  const req = normalizeReportRequest(input);
  const reportCode = makeReportCode(req.reportType);
  const meta = {
    reportCode,
    reportType: req.reportType,
    executionMode: req.filters.mode,
    generatedAt: new Date().toISOString(),
    timezone: 'UTC',
    generatedBy: req.generatedBy,
    filters: req.filters
  };

  const report = req.reportType === 'TECHNICAL_OPERATIONS'
    ? await buildTechnicalReportData(req.filters, meta)
    : await buildBusinessReportData(req.filters, meta);

  const { rows } = await getPool().query(
    `INSERT INTO generated_reports (
       report_code, report_type, report_format, execution_mode,
       filters, data_coverage, snapshot_payload, generated_by, generated_at
     ) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9)
     RETURNING id, report_code, report_type, report_format, execution_mode, filters, data_coverage, generated_by, generated_at`,
    [
      reportCode,
      req.reportType,
      req.format,
      req.filters.mode,
      JSON.stringify(req.filters),
      JSON.stringify(report.metadata.dataCoverage),
      JSON.stringify(report),
      req.generatedBy,
      meta.generatedAt
    ]
  );

  return {
    record: rows[0],
    report,
    rendered: renderReportInFormat(report, req.format)
  };
}

async function listReportHistory({ mode = 'ALL', reportType = null, limit = 50 } = {}) {
  const params = [];
  const conds = [];
  const safeMode = String(mode || 'ALL').toUpperCase();
  if (safeMode !== 'ALL') {
    params.push(safeMode);
    conds.push(`execution_mode = $${params.length}`);
  }
  if (reportType) {
    const rt = String(reportType).toUpperCase();
    if (!REPORT_TYPES.has(rt)) {
      const err = new Error(`Invalid report_type "${rt}"`);
      err.statusCode = 400;
      throw err;
    }
    params.push(rt);
    conds.push(`report_type = $${params.length}`);
  }
  params.push(Math.min(Math.max(Number(limit) || 50, 1), 200));
  const { rows } = await getPool().query(
    `SELECT id, report_code, report_type, report_format, execution_mode, filters, data_coverage, generated_by, generated_at
     FROM generated_reports
     ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
     ORDER BY generated_at DESC
     LIMIT $${params.length}`,
    params
  );
  return rows;
}

async function getReportById(reportId, format = null) {
  if (!isUuid(reportId)) {
    const err = new Error('report_id must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }
  const { rows } = await getPool().query('SELECT * FROM generated_reports WHERE id = $1', [reportId]);
  if (!rows.length) {
    const err = new Error('Report not found');
    err.statusCode = 404;
    throw err;
  }
  const row = rows[0];
  const chosenFmt = format ? String(format).toUpperCase() : row.report_format;
  return {
    record: {
      id: row.id,
      report_code: row.report_code,
      report_type: row.report_type,
      report_format: row.report_format,
      execution_mode: row.execution_mode,
      filters: row.filters,
      data_coverage: row.data_coverage,
      generated_by: row.generated_by,
      generated_at: row.generated_at,
      isSnapshot: true
    },
    report: row.snapshot_payload,
    rendered: renderReportInFormat(row.snapshot_payload, chosenFmt)
  };
}

async function reproduceReportById(reportId, { format = null, generated_by = 'operator' } = {}) {
  const original = await getReportById(reportId);
  const f = original.record.filters || {};
  const reproduced = await generateReport({
    report_type: original.record.report_type,
    format: format || original.record.report_format,
    mode: f.mode || original.record.execution_mode,
    campaign_id: f.campaignId || '',
    agent_id: f.agentId || '',
    prompt_version_id: f.promptVersionId || '',
    preset: f.preset || '30d',
    from: f.from || '',
    to: f.to || '',
    generated_by
  });
  return {
    reproducedFromReportId: reportId,
    isReproduced: true,
    ...reproduced
  };
}

module.exports = {
  generateReport,
  listReportHistory,
  getReportById,
  reproduceReportById,
  renderMarkdown,
  renderPrintableHtml
};
