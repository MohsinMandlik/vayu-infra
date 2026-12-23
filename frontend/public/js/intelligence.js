// Performance Intelligence Dashboard Controller (Zero external libraries)
(() => {
  const el = (id) => document.getElementById(id);

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtPct(val) {
    return val === null || val === undefined ? '—' : `${Number(val).toFixed(1)}%`;
  }

  function fmtNum(val) {
    return val === null || val === undefined ? '—' : Number(val).toLocaleString('en-US');
  }

  function fmtSec(val) {
    return val === null || val === undefined ? '—' : `${Number(val).toFixed(1)}s`;
  }

  function fmtMs(val) {
    return val === null || val === undefined ? '—' : `${Math.round(Number(val))} ms`;
  }

  function getFilters() {
    const mode = el('modeFilter').value;
    const campaignId = el('campaignFilter').value;
    const preset = el('presetFilter').value;
    const params = new URLSearchParams({ mode, preset });
    if (campaignId) params.set('campaign_id', campaignId);
    if (preset === 'custom') {
      if (el('fromDate').value) params.set('from', el('fromDate').value);
      if (el('toDate').value) params.set('to', el('toDate').value);
    }
    return { mode, campaignId, preset, queryString: params.toString() };
  }

  function updateModeBadge(mode) {
    const badge = el('modeBadge');
    badge.textContent = mode;
    badge.className = 'mode-badge ' + (mode === 'LIVE' ? 'mode-live' : mode === 'ALL' ? 'mode-all' : 'mode-sim');
    el('allModeWarning').classList.toggle('hidden', mode !== 'ALL');
  }

  async function loadCampaignOptions(mode) {
    const current = el('campaignFilter').value;
    try {
      const res = await fetch(`/api/campaigns?mode=${encodeURIComponent(mode)}`);
      const json = await res.json();
      const sel = el('campaignFilter');
      const items = json.success && Array.isArray(json.campaigns) ? json.campaigns : [];
      sel.innerHTML = `<option value="">All Campaigns</option>` + items.map(c =>
        `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${escapeHtml(c.execution_mode)})</option>`
      ).join('');
      if (items.some(c => c.id === current)) sel.value = current;
    } catch {
      // Keep existing dropdown options if campaign list fetch fails
    }
  }

  function renderKpis(o) {
    const cards = [
      { label: 'Total Campaigns', val: fmtNum(o.totalCampaigns), sub: 'Matching execution mode', tip: 'COUNT(*) FROM campaigns filtered by execution_mode (and selected campaign).' },
      { label: 'Total Leads', val: fmtNum(o.totalLeads), sub: 'Cohort in date range', tip: 'COUNT(*) FROM leads filtered by execution_mode, campaign_id, and created_at range.' },
      { label: 'Total Calls', val: fmtNum(o.totalCalls), sub: `${o.connectedCalls} connected • ${o.failedCalls} failed`, tip: 'COUNT(*) FROM calls filtered by execution_mode, campaign_id, and started_at range.' },
      { label: 'Connection Rate', val: fmtPct(o.connectionRate), isNull: o.connectionRate === null, sub: `${o.connectedCalls} / ${o.totalCalls} calls`, tip: 'Connected calls (connected_at IS NOT NULL or status IN connected/completed) divided by total calls.' },
      { label: 'Call Completion Rate', val: fmtPct(o.completionRate), isNull: o.completionRate === null, sub: `${o.completedCalls} / ${o.totalCalls} calls`, tip: 'Calls with status = completed divided by total calls.' },
      { label: 'Qualification Rate', val: fmtPct(o.qualificationRate), isNull: o.qualificationRate === null, sub: `${o.qualifiedLeads} / ${o.totalLeads} leads`, tip: 'Qualified leads within filtered leads cohort divided by total leads.' },
      { label: 'Site Visit Conv. Rate', val: fmtPct(o.siteVisitConversionRate), isNull: o.siteVisitConversionRate === null, sub: `${o.siteVisitLeads} / ${o.totalLeads} leads`, tip: 'Leads with site_visit_scheduled event or Site Visit/Negotiation stage within filtered leads cohort divided by total leads.' },
      { label: 'Avg Call Duration', val: fmtSec(o.avgCallDurationSec), isNull: o.avgCallDurationSec === null, sub: 'Non-null call durations', tip: 'AVG(duration_seconds) FROM calls where duration_seconds IS NOT NULL.' },
      { label: 'Avg Response Latency', val: fmtMs(o.avgResponseLatencyMs), isNull: o.avgResponseLatencyMs === null, sub: 'Non-null latency rows', tip: 'AVG(avg_response_latency_ms) FROM calls where avg_response_latency_ms IS NOT NULL.' },
      { label: 'Failure Rate', val: fmtPct(o.failureRate), isNull: o.failureRate === null, sub: `${o.connectionFailures} pre-conn. • ${o.postConnectionFailures} post-conn.`, tip: 'Calls with status = failed divided by total calls. Splits connection failures (connected_at IS NULL) from post-connection drops (connected_at IS NOT NULL).' }
    ];

    el('kpiGrid').innerHTML = cards.map(c => `
      <div class="kpi-card">
        <div class="kpi-card-head">
          <span class="kpi-label">${escapeHtml(c.label)}</span>
          <span class="kpi-info" title="${escapeHtml(c.tip)}">i</span>
        </div>
        <div class="kpi-value ${c.isNull ? 'muted' : ''}">${escapeHtml(c.val)}</div>
        <div class="kpi-sub">${escapeHtml(c.sub)}</div>
      </div>
    `).join('');
  }

  function renderDailyVolumeChart(rows) {
    const box = el('dailyVolumeChart');
    if (!rows.length) {
      box.innerHTML = `<div class="pi-empty">No call records match the selected filters.</div>`;
      return;
    }
    const w = 520, h = 210, padL = 36, padR = 14, padT = 16, padB = 34;
    const maxVal = Math.max(1, ...rows.map(r => r.total));
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const slotW = plotW / rows.length;
    const barW = Math.min(34, Math.max(12, slotW * 0.56));

    const gridLines = [0, 0.5, 1].map(f => {
      const y = padT + plotH - f * plotH;
      const val = Math.round(maxVal * f);
      return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="#E2E8F0" stroke-dasharray="3,3"/>
              <text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#64748B" font-size="10">${val}</text>`;
    }).join('');

    const bars = rows.map((r, i) => {
      const cx = padL + i * slotW + slotW / 2;
      const x = cx - barW / 2;
      const connH = (r.connected / maxVal) * plotH;
      const failH = (r.failed / maxVal) * plotH;
      const other = Math.max(0, r.total - r.connected - r.failed);
      const otherH = (other / maxVal) * plotH;
      let yCursor = padT + plotH;

      const segs = [];
      if (r.connected > 0) {
        yCursor -= connH;
        segs.push(`<rect x="${x}" y="${yCursor}" width="${barW}" height="${connH}" fill="#2563EB" rx="2"><title>${escapeHtml(r.date)}: ${r.connected} connected</title></rect>`);
      }
      if (r.failed > 0) {
        yCursor -= failH;
        segs.push(`<rect x="${x}" y="${yCursor}" width="${barW}" height="${failH}" fill="#DC2626" rx="2"><title>${escapeHtml(r.date)}: ${r.failed} failed</title></rect>`);
      }
      if (other > 0) {
        yCursor -= otherH;
        segs.push(`<rect x="${x}" y="${yCursor}" width="${barW}" height="${otherH}" fill="#94A3B8" rx="2"><title>${escapeHtml(r.date)}: ${other} other</title></rect>`);
      }
      const label = r.date.slice(5);
      return `${segs.join('')}<text x="${cx}" y="${h - 12}" text-anchor="middle" fill="#64748B" font-size="10">${escapeHtml(label)}</text>`;
    }).join('');

    box.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="100%" style="max-height:220px;">${gridLines}${bars}</svg>`;
  }

  function renderLatencyTrendChart(rows) {
    const box = el('latencyTrendChart');
    const validRows = rows.filter(r => r.avgLatencyMs !== null);
    if (!validRows.length) {
      box.innerHTML = `<div class="pi-empty">No latency telemetry available for the selected filters.</div>`;
      return;
    }
    const w = 520, h = 210, padL = 48, padR = 16, padT = 18, padB = 34;
    const maxLat = Math.max(100, ...validRows.map(r => r.avgLatencyMs)) * 1.15;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const coords = validRows.map((r, i) => {
      const x = validRows.length === 1 ? padL + plotW / 2 : padL + (i / (validRows.length - 1)) * plotW;
      const y = padT + plotH - (r.avgLatencyMs / maxLat) * plotH;
      return { ...r, x, y };
    });

    const gridLines = [0, 0.5, 1].map(f => {
      const y = padT + plotH - f * plotH;
      return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="#E2E8F0" stroke-dasharray="3,3"/>
              <text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#64748B" font-size="10">${Math.round(maxLat * f)}</text>`;
    }).join('');

    const pathD = coords.length > 1
      ? coords.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
      : '';
    const lineSvg = pathD ? `<path d="${pathD}" fill="none" stroke="#4F46E5" stroke-width="2.5"/>` : '';
    const dots = coords.map(p =>
      `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="#4F46E5" stroke="#fff" stroke-width="1.5">
        <title>${escapeHtml(p.date)}: ${Math.round(p.avgLatencyMs)} ms avg latency</title>
      </circle>
      <text x="${p.x.toFixed(1)}" y="${h - 12}" text-anchor="middle" fill="#64748B" font-size="10">${escapeHtml(p.date.slice(5))}</text>`
    ).join('');

    box.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="100%" style="max-height:220px;">${gridLines}${lineSvg}${dots}</svg>`;
  }

  function renderDistribution(boxId, items, labelKey, emptyText, colorFn) {
    const box = el(boxId);
    if (!items.length) {
      box.innerHTML = `<div class="pi-empty">${escapeHtml(emptyText)}</div>`;
      return;
    }
    const total = items.reduce((sum, x) => sum + x.count, 0);
    box.innerHTML = `<div class="bar-list">${items.map(item => {
      const pct = total > 0 ? Math.round((item.count / total) * 1000) / 10 : 0;
      const cls = colorFn(item[labelKey]);
      return `
        <div class="bar-row">
          <span>${escapeHtml(item[labelKey])}</span>
          <div class="bar-track"><div class="bar-fill ${cls}" style="width:${pct}%"></div></div>
          <span class="bar-val">${item.count} (${pct.toFixed(1)}%)</span>
        </div>`;
    }).join('')}</div>`;
  }

  function renderFunnel(funnel) {
    const box = el('funnelBox');
    if (!funnel || !funnel.cohortSize) {
      box.innerHTML = `<div class="pi-empty">No leads in the selected cohort. Adjust date range, campaign, or execution mode.</div>`;
      return;
    }
    const maxCount = Math.max(1, ...funnel.stages.map(s => s.count));
    const oc = funnel.otherChannels;
    const otherNote = oc && (oc.qualifiedWithoutCompletedCall > 0 || oc.siteVisitsWithoutCompletedCall > 0)
      ? `<div style="margin-top:14px;padding:10px 14px;border-radius:8px;background:#F8FAFC;border:1px solid #E2E8F0;font-size:12.5px;color:#475569;">
           <strong>Cross-Channel Outcomes (Excluded from Sequential Voice Funnel):</strong>
           ${oc.qualifiedWithoutCompletedCall} lead(s) qualified and ${oc.siteVisitsWithoutCompletedCall} site visit(s) progressed <em>without</em> a completed voice call (e.g., WhatsApp text, portal, or manual CRM update).
           All-channel totals: <strong>${oc.totalQualifiedAllChannels} qualified</strong>, <strong>${oc.totalSiteVisitsAllChannels} site visits</strong>.
         </div>`
      : '';
    box.innerHTML = `<div class="funnel-list">${funnel.stages.map((s, idx) => {
      const width = (s.count / maxCount) * 100;
      const stepLabel = idx === 0 ? 'Base Cohort' : (s.stepConversionRate === null ? 'Step: —' : `Step: ${s.stepConversionRate.toFixed(1)}%`);
      const overallLabel = s.overallConversionRate === null ? 'Overall: —' : `Overall: ${s.overallConversionRate.toFixed(1)}%`;
      return `
        <div class="funnel-row">
          <div class="funnel-stage">${idx + 1}. ${escapeHtml(s.label)}</div>
          <div class="funnel-bar-wrap">
            <div class="funnel-bar" style="width:${width.toFixed(1)}%" title="${escapeHtml(s.label)}: ${s.count} leads (drop-off: ${s.dropOffCount})"></div>
          </div>
          <div class="funnel-metrics">
            <span class="funnel-count">${s.count}</span>
            <span class="funnel-step">${escapeHtml(stepLabel)}</span>
            <span class="funnel-overall">${escapeHtml(overallLabel)}</span>
          </div>
        </div>`;
    }).join('')}</div>${otherNote}`;
  }

  function renderCampaignTable(campaigns) {
    const body = el('campaignTableBody');
    if (!campaigns.length) {
      body.innerHTML = `<tr><td colspan="13" class="pi-empty">No campaigns found for the selected mode/filter.</td></tr>`;
      return;
    }
    body.innerHTML = campaigns.map(c => {
      const failEntries = Object.entries(c.failuresByCategory || {});
      const failHtml = failEntries.length
        ? failEntries.map(([k, v]) => `<span class="fail-tag">${escapeHtml(k)}: ${v}</span>`).join('')
        : (c.totalCalls === 0 ? '<span class="camp-sub">—</span>' : '<span class="ok-tag">None</span>');
      const modeCls = c.executionMode === 'LIVE' ? 'mode-live' : 'mode-sim';
      return `
        <tr>
          <td><div class="camp-name">${escapeHtml(c.name)}</div><div class="camp-sub">${escapeHtml(c.campaignCode)}</div></td>
          <td><span class="mode-badge ${modeCls}">${escapeHtml(c.executionMode)}</span></td>
          <td><div>${escapeHtml(c.sourceChannel)}</div><div class="camp-sub">${escapeHtml(c.targetProject || '—')}</div></td>
          <td class="num">${fmtNum(c.totalLeads)}</td>
          <td class="num">${fmtNum(c.totalCalls)}</td>
          <td class="num">${fmtPct(c.connectionRate)}</td>
          <td class="num">${fmtPct(c.completionRate)}</td>
          <td class="num">${fmtPct(c.qualificationRate)}</td>
          <td class="num">${fmtPct(c.siteVisitConversionRate)}</td>
          <td class="num">${fmtPct(c.failureRate)}</td>
          <td class="num">${fmtSec(c.avgDurationSec)}</td>
          <td class="num">${fmtMs(c.avgLatencyMs)}</td>
          <td>${failHtml}</td>
        </tr>`;
    }).join('');
  }

  let cachedEvaluations = [];

  function renderEvaluationsTable(rows) {
    cachedEvaluations = rows || [];
    const body = el('evaluationsTableBody');
    if (!body) return;
    if (!cachedEvaluations.length) {
      body.innerHTML = `<tr><td colspan="9" class="pi-empty">No evaluated conversations yet for this filter. Click "Evaluate Pending Calls" to run deterministic evaluation.</td></tr>`;
      return;
    }
    body.innerHTML = cachedEvaluations.map(ev => {
      const score = Number(ev.overall_score);
      const scoreCls = score >= 80 ? 'ok-tag' : score >= 60 ? 'camp-name' : 'fail-tag';
      const issuesCount = Array.isArray(ev.identified_issues) ? ev.identified_issues.length : 0;
      const modeCls = ev.execution_mode === 'LIVE' ? 'mode-live' : 'mode-sim';
      return `
        <tr>
          <td><div class="camp-name">${escapeHtml(ev.call_ref || ev.call_id.slice(0, 8))}</div><div class="camp-sub">${escapeHtml(ev.lead_name || '—')}</div></td>
          <td>${escapeHtml(ev.campaign_name || '—')}</td>
          <td><code>${escapeHtml(ev.language_code || '—')}</code></td>
          <td><span class="mode-badge ${modeCls}">${escapeHtml(ev.execution_mode)}</span></td>
          <td><span class="pi-chip">${escapeHtml(ev.evaluator_mode)}</span></td>
          <td class="num"><span class="${scoreCls}">${score.toFixed(1)}</span></td>
          <td class="num">${issuesCount}</td>
          <td>${escapeHtml(new Date(ev.evaluated_at).toLocaleString())}</td>
          <td><button class="pi-btn" type="button" onclick="window.__inspectEval('${escapeHtml(ev.id)}')">Inspect</button></td>
        </tr>`;
    }).join('');
  }

  window.__inspectEval = async function(evalId) {
    const panel = el('evalDetailPanel');
    const body = el('evalDetailBody');
    panel.classList.remove('hidden');
    body.innerHTML = `<div class="pi-empty">Loading transcript evidence...</div>`;
    try {
      const res = await fetch(`/api/evaluations/${encodeURIComponent(evalId)}`);
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
      const ev = json.evaluation;
      const tr = json.transcript || [];
      el('evalDetailTitle').textContent = `${ev.call_ref || 'Call'} — Overall Score: ${Number(ev.overall_score).toFixed(1)} / 100 (${ev.evaluator_mode})`;

      const criteriaHtml = Object.entries(ev.criteria_scores || {}).map(([k, v]) => `
        <div class="bar-row" style="grid-template-columns:220px 1fr 54px;">
          <span>${escapeHtml(k.replace(/_/g, ' '))}</span>
          <div class="bar-track"><div class="bar-fill ${v >= 80 ? 'green' : v >= 60 ? 'amber' : 'red'}" style="width:${Number(v)}%"></div></div>
          <span class="bar-val">${Number(v)}</span>
        </div>`).join('');

      const issuesHtml = (ev.identified_issues || []).length
        ? ev.identified_issues.map(iss => `
            <div style="border:1px solid #E2E8F0;border-radius:8px;padding:12px;margin-top:10px;">
              <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:6px;">
                <strong>${escapeHtml(iss.criterion.replace(/_/g, ' '))} — ${escapeHtml(iss.description)}</strong>
                <span>
                  <span class="pi-chip">${escapeHtml(iss.severity)}</span>
                  <span class="${iss.status === 'CONFIRMED' ? 'fail-tag' : 'pi-chip'}">${escapeHtml(iss.status)}</span>
                </span>
              </div>
              <div style="font-size:12px;color:#475569;margin-bottom:4px;"><strong>Expected:</strong> ${escapeHtml(iss.expectedBehavior)}</div>
              <div style="font-size:12px;color:#475569;margin-bottom:4px;"><strong>Actual:</strong> ${escapeHtml(iss.actualBehavior)}</div>
              <div style="font-size:12px;color:#0F172A;margin-bottom:6px;"><strong>Recommendation:</strong> ${escapeHtml(iss.recommendedImprovement)}</div>
              ${(iss.evidence || []).map(q => `<div style="background:#F8FAFC;border-left:3px solid #4F46E5;padding:6px 10px;font-size:12px;margin-top:4px;"><code>Turn ${q.turn_index} (${escapeHtml(q.speaker)}):</code> "${escapeHtml(q.quote)}"</div>`).join('')}
            </div>`).join('')
        : `<div class="pi-empty" style="padding:12px;">No quality issues detected.</div>`;

      const trHtml = tr.map(t =>
        `<div style="font-size:12px;padding:6px 8px;border-bottom:1px solid #F1F5F9;"><strong>Turn ${t.turn_index} [${escapeHtml(t.speaker)}]${t.interrupted ? ' (interrupted)' : ''}:</strong> ${escapeHtml(t.text)}</div>`
      ).join('');

      body.innerHTML = `
        <div class="pi-grid-2">
          <div>
            <h4 style="font-size:13px;margin-bottom:10px;">10-Criterion Scores</h4>
            <div class="bar-list">${criteriaHtml}</div>
          </div>
          <div>
            <h4 style="font-size:13px;margin-bottom:10px;">Transcript Evidence (${tr.length} turns)</h4>
            <div style="max-height:240px;overflow-y:auto;border:1px solid #E2E8F0;border-radius:8px;">${trHtml || '<div class="pi-empty">No transcript turns</div>'}</div>
          </div>
        </div>
        <div style="margin-top:16px;">
          <h4 style="font-size:13px;">Identified Issues &amp; Grounded Evidence</h4>
          ${issuesHtml}
        </div>
      `;
    } catch (err) {
      body.innerHTML = `<div class="pi-state">Failed to load evaluation detail: ${escapeHtml(err.message)}</div>`;
    }
  };

  let cachedRca = [];

  function renderRcaDashboard(data) {
    const m = data.metrics || {};
    cachedRca = data.incidents || [];
    el('rcaKpiGrid').innerHTML = [
      { label: 'Total Incidents', val: fmtNum(m.totalIncidents), sub: 'Drafted + manual' },
      { label: 'Open Incidents', val: fmtNum(m.openIncidents), sub: 'OPEN / INVESTIGATING' },
      { label: 'High Severity', val: fmtNum(m.highSeverityIncidents), sub: 'HIGH / CRITICAL' },
      { label: 'Human Confirmed', val: fmtNum(m.humanConfirmedIncidents), sub: `${m.unconfirmedIncidents || 0} unconfirmed` },
      { label: 'Avg Resolution', val: m.avgResolutionHours === null ? '—' : `${m.avgResolutionHours}h`, sub: 'Resolved incidents only' },
      { label: 'Repeated Groups', val: fmtNum(m.repeatedGroups), sub: 'Same category + campaign' }
    ].map(c => `
      <div class="kpi-card">
        <div class="kpi-label">${escapeHtml(c.label)}</div>
        <div class="kpi-value ${c.val === '—' ? 'muted' : ''}">${escapeHtml(c.val)}</div>
        <div class="kpi-sub">${escapeHtml(c.sub)}</div>
      </div>`).join('');

    renderDistribution('rcaCategoryBox', data.categoryDistribution || [], 'category', 'No RCA incidents drafted yet. Click "Detect Incidents".', () => 'red');

    const trendHtml = (data.incidentTrends || []).length
      ? data.incidentTrends.map(t => `<div style="display:flex;justify-content:space-between;font-size:12.5px;padding:4px 0;border-bottom:1px solid #F1F5F9;"><span>${escapeHtml(t.date)}</span><strong>${t.count} incident(s)</strong></div>`).join('')
      : `<div class="pi-empty" style="padding:12px;">No trend data yet.</div>`;
    const repHtml = (data.repeatedIncidents || []).length
      ? `<div style="margin-top:10px;font-size:12px;"><strong>Repeated Patterns:</strong> ${data.repeatedIncidents.map(r => `<span class="fail-tag">${escapeHtml(r.category)} (${r.occurrences}x)</span>`).join(' ')}</div>`
      : `<div style="margin-top:10px;font-size:12px;color:#64748B;">No repeated category+campaign groups.</div>`;
    el('rcaTrendBox').innerHTML = trendHtml + repHtml;

    const body = el('rcaTableBody');
    if (!cachedRca.length) {
      body.innerHTML = `<tr><td colspan="8" class="pi-empty">No RCA incidents found for the selected filter.</td></tr>`;
      return;
    }
    body.innerHTML = cachedRca.map(r => `
      <tr>
        <td><div class="camp-name">${escapeHtml(r.incident_code)}</div><div class="camp-sub">${escapeHtml(r.execution_mode)}</div></td>
        <td><div>${escapeHtml(r.call_ref || '—')}</div><div class="camp-sub">${escapeHtml(r.campaign_name || '—')}</div></td>
        <td><code>${escapeHtml(r.failure_category)}</code></td>
        <td><span class="${r.severity === 'HIGH' || r.severity === 'CRITICAL' ? 'fail-tag' : 'pi-chip'}">${escapeHtml(r.severity)}</span></td>
        <td><span class="pi-chip">${escapeHtml(r.investigation_status)}</span></td>
        <td><span class="${r.confirmation_status === 'CONFIRMED' ? 'ok-tag' : 'fail-tag'}">${escapeHtml(r.confirmation_status)}</span></td>
        <td>${escapeHtml(r.retest_status)}</td>
        <td><button class="pi-btn" type="button" onclick="window.__inspectRca('${escapeHtml(r.id)}')">Investigate</button></td>
      </tr>`).join('');
  }

  window.__inspectRca = function(id) {
    const r = cachedRca.find(x => x.id === id);
    if (!r) return;
    el('rcaDetailPanel').classList.remove('hidden');
    el('rcaDetailTitle').textContent = `${r.incident_code} — ${r.failure_category} (${r.confirmation_status})`;
    el('rcaDetailBody').innerHTML = `
      <div style="font-size:13px;display:grid;gap:6px;margin-bottom:14px;">
        <div><strong>Issue:</strong> ${escapeHtml(r.issue_description)}</div>
        <div><strong>Expected:</strong> ${escapeHtml(r.expected_behavior)}</div>
        <div><strong>Actual:</strong> ${escapeHtml(r.actual_behavior)}</div>
        <div><strong>Suspected Root Cause:</strong> ${escapeHtml(r.suspected_root_cause)}</div>
        <div><strong>Confirmed Root Cause:</strong> ${escapeHtml(r.confirmed_root_cause || '— (Not yet confirmed by human)')}</div>
        <div><strong>Investigator:</strong> ${escapeHtml(r.confirmed_by || '—')} ${r.confirmed_at ? `(${escapeHtml(new Date(r.confirmed_at).toLocaleString())})` : ''}</div>
        <div><strong>Business Impact:</strong> ${escapeHtml(r.business_impact || '—')}</div>
        <div><strong>Recommended Action:</strong> ${escapeHtml(r.recommended_action || '—')}</div>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;border-top:1px solid #E2E8F0;padding-top:12px;">
        <div class="pi-filter-group" style="flex:1;min-width:200px;">
          <label>Confirmed Root Cause (Human Input)</label>
          <input type="text" id="rcaConfirmCause" placeholder="Verified cause after inspecting logs..." style="border:1px solid #E2E8F0;border-radius:8px;padding:7px 10px;font-size:13px;" value="${escapeHtml(r.confirmed_root_cause || '')}" />
        </div>
        <div class="pi-filter-group" style="min-width:160px;">
          <label>Investigator Name</label>
          <input type="text" id="rcaConfirmBy" placeholder="Your name" style="border:1px solid #E2E8F0;border-radius:8px;padding:7px 10px;font-size:13px;" value="${escapeHtml(r.confirmed_by || '')}" />
        </div>
        <button class="pi-btn pi-btn-primary" type="button" onclick="window.__confirmRca('${escapeHtml(r.id)}')">Confirm Root Cause</button>
        <button class="pi-btn" type="button" onclick="window.__transitionRca('${escapeHtml(r.id)}', 'INVESTIGATING')">Mark Investigating</button>
        <button class="pi-btn" type="button" onclick="window.__transitionRca('${escapeHtml(r.id)}', 'RESOLVED')">Mark Resolved</button>
      </div>
    `;
  };

  window.__confirmRca = async function(id) {
    const confirmed_root_cause = el('rcaConfirmCause').value.trim();
    const confirmed_by = el('rcaConfirmBy').value.trim();
    try {
      const res = await fetch(`/api/rca/incidents/${encodeURIComponent(id)}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed_root_cause, confirmed_by, confirmation_status: 'CONFIRMED' })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
      await fetchRca();
      window.__inspectRca(id);
    } catch (err) {
      el('errorBanner').textContent = `Confirmation failed: ${err.message}`;
      el('errorBanner').classList.remove('hidden');
    }
  };

  window.__transitionRca = async function(id, investigation_status) {
    try {
      const res = await fetch(`/api/rca/incidents/${encodeURIComponent(id)}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ investigation_status })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
      await fetchRca();
      window.__inspectRca(id);
    } catch (err) {
      el('errorBanner').textContent = `Status transition failed: ${err.message}`;
      el('errorBanner').classList.remove('hidden');
    }
  };

  let cachedPrompts = [];

  let cachedSuites = [];

  async function fetchReportsHistory() {
    try {
      const { mode } = getFilters();
      const res = await fetch(`/api/reports?mode=${encodeURIComponent(mode)}`);
      const json = await res.json();
      if (!json.success) return;
      const body = el('reportsHistoryBody');
      const rows = json.reports || [];
      if (!rows.length) {
        body.innerHTML = `<tr><td colspan="7" class="pi-empty">No generated reports yet. Select a report type and click "Generate Report".</td></tr>`;
        return;
      }
      body.innerHTML = rows.map(r => `
        <tr>
          <td><div class="camp-name">${escapeHtml(r.report_code)}</div></td>
          <td><code>${escapeHtml(r.report_type)}</code></td>
          <td><span class="mode-badge ${r.execution_mode === 'LIVE' ? 'mode-live' : 'mode-sim'}">${escapeHtml(r.execution_mode)}</span></td>
          <td>${escapeHtml(r.report_format)}</td>
          <td>${escapeHtml(r.generated_by)}</td>
          <td>${escapeHtml(new Date(r.generated_at).toLocaleString())}</td>
          <td>
            <a class="pi-btn" style="padding:4px 8px;font-size:11.5px;text-decoration:none;" href="/api/reports/${encodeURIComponent(r.id)}?format=JSON" target="_blank">JSON</a>
            <a class="pi-btn" style="padding:4px 8px;font-size:11.5px;text-decoration:none;" href="/api/reports/${encodeURIComponent(r.id)}?format=MARKDOWN" target="_blank">MD</a>
            <a class="pi-btn" style="padding:4px 8px;font-size:11.5px;text-decoration:none;" href="/api/reports/${encodeURIComponent(r.id)}?format=HTML" target="_blank">HTML</a>
          </td>
        </tr>`).join('');
    } catch {
      // Quiet
    }
  }

  async function fetchBusinessFunnel() {
    const { queryString } = getFilters();
    try {
      const res = await fetch(`/api/funnel/analytics?${queryString}`);
      const json = await res.json();
      if (!json.success) return;

      const pc = json.periodComparison || {};
      el('periodCompBadge').textContent = pc.cohortDeltaPct === null || pc.cohortDeltaPct === undefined
        ? (pc.note || 'No previous period data')
        : `Leads vs prev period: ${pc.cohortDeltaPct >= 0 ? '+' : ''}${pc.cohortDeltaPct}%`;

      const f = json.funnel || {};
      const maxC = Math.max(1, ...(f.stages || []).map(s => s.count));
      el('p8FunnelBox').innerHTML = f.cohortSize
        ? `<div class="funnel-list">${f.stages.map((s, idx) => `
            <div class="funnel-row">
              <div class="funnel-stage" title="${escapeHtml(s.definition)}">${idx + 1}. ${escapeHtml(s.label)}</div>
              <div class="funnel-bar-wrap"><div class="funnel-bar" style="width:${((s.count / maxC) * 100).toFixed(1)}%"></div></div>
              <div class="funnel-metrics">
                <span class="funnel-count">${s.count}</span>
                <span class="funnel-step">${idx === 0 ? 'Base' : (s.stepConversionRate === null ? '—' : `${s.stepConversionRate.toFixed(1)}%`)}</span>
                <span class="funnel-overall">Drop: ${s.dropOffCount}</span>
              </div>
            </div>`).join('')}</div>`
        : `<div class="pi-empty">No leads in cohort.</div>`;

      el('p8DropOffBox').innerHTML = (json.dropOffs || []).length
        ? json.dropOffs.map(d => `
            <div style="border-bottom:1px solid #F1F5F9;padding:8px 0;font-size:12.5px;">
              <div style="display:flex;justify-content:space-between;"><strong>${escapeHtml(d.fromStage)} → ${escapeHtml(d.toStage)}</strong><span class="fail-tag">-${d.affectedLeads} (${d.dropOffRate ?? '—'}%)</span></div>
              <div style="color:#64748B;margin-top:2px;">${escapeHtml(d.note)}</div>
            </div>`).join('')
        : `<div class="pi-empty" style="padding:12px;">No drop-offs detected.</div>`;

      el('p8SourceBox').innerHTML = (json.sources || []).length
        ? `<table class="pi-table"><thead><tr><th>Source</th><th class="num">Leads</th><th class="num">Qual%</th><th class="num">Visit%</th></tr></thead><tbody>${json.sources.map(s =>
            `<tr><td>${escapeHtml(s.source)}</td><td class="num">${s.totalLeads}</td><td class="num">${fmtPct(s.qualificationRate)}</td><td class="num">${fmtPct(s.siteVisitRate)}</td></tr>`
          ).join('')}</tbody></table>`
        : `<div class="pi-empty" style="padding:12px;">No source data.</div>`;

      const corr = json.correlations || {};
      el('p8CorrelationBox').innerHTML = `<div style="font-size:11.5px;color:#64748B;margin-bottom:8px;">${escapeHtml(corr.causationDisclaimer || '')}</div>` +
        `<table class="pi-table"><thead><tr><th>Signal</th><th class="num">With</th><th class="num">Visit%</th><th class="num">Without</th><th class="num">Visit%</th></tr></thead><tbody>${(corr.signals || []).map(s =>
          `<tr><td><code>${escapeHtml(s.signal)}</code></td><td class="num">${s.callsWithSignal}</td><td class="num">${fmtPct(s.visitRateWithSignal)}</td><td class="num">${s.callsWithoutSignal}</td><td class="num">${fmtPct(s.visitRateWithoutSignal)}</td></tr>`
        ).join('')}</tbody></table>`;

      el('p8InsightsBox').innerHTML = (json.insights || []).length
        ? json.insights.map(ins => `
            <div style="border:1px solid #E2E8F0;border-radius:8px;padding:10px;margin-bottom:8px;font-size:12px;">
              <div><strong>${escapeHtml(ins.observation)}</strong> <span class="pi-chip">${escapeHtml(ins.confidence)}</span></div>
              <div style="color:#475569;margin-top:3px;"><strong>Action:</strong> ${escapeHtml(ins.recommendedAction)}</div>
            </div>`).join('')
        : `<div class="pi-empty" style="padding:12px;">No actionable insights for this filter.</div>`;
    } catch {
      // Quiet fallback
    }
  }

  async function fetchTesting() {
    const { mode, campaignId } = getFilters();
    const params = new URLSearchParams({ mode });
    if (campaignId) params.set('campaign_id', campaignId);
    try {
      const res = await fetch(`/api/testing/dashboard?${params.toString()}`);
      const json = await res.json();
      if (!json.success) return;
      cachedSuites = json.suites || [];
      const m = json.metrics || {};
      el('testingKpiGrid').innerHTML = [
        { label: 'Total Test Cases', val: fmtNum(m.totalTestCases), sub: `${cachedSuites.length} suite(s)` },
        { label: 'Total Executions', val: fmtNum(m.totalExecutions), sub: `${m.passedCount || 0} pass • ${m.failedCount || 0} fail` },
        { label: 'Pass Rate', val: fmtPct(m.passRate), sub: 'Latest filter scope' },
        { label: 'Failure Rate', val: fmtPct(m.failureRate), sub: `${(json.categoryFailures || []).length} failing categories` },
        { label: 'Avg Ext. Latency', val: fmtMs(m.avgLatencyMs), sub: 'NULL in TEXT_SIMULATION' }
      ].map(c => `
        <div class="kpi-card">
          <div class="kpi-label">${escapeHtml(c.label)}</div>
          <div class="kpi-value ${c.val === '—' ? 'muted' : ''}">${escapeHtml(c.val)}</div>
          <div class="kpi-sub">${escapeHtml(c.sub)}</div>
        </div>`).join('');

      const body = el('testingHistoryBody');
      const rows = json.history || [];
      if (!rows.length) {
        body.innerHTML = `<tr><td colspan="8" class="pi-empty">No test executions yet. Click "Run Core Suite (15 Categories)" to execute locally (\$0).</td></tr>`;
        return;
      }
      body.innerHTML = rows.map(r => `
        <tr>
          <td><div class="camp-name">${escapeHtml(r.test_code)} — ${escapeHtml(r.scenario_name)}</div><div class="camp-sub">${escapeHtml(r.notes || '')}</div></td>
          <td><code>${escapeHtml(r.category)}</code></td>
          <td><code>${escapeHtml(r.language_code)}</code></td>
          <td><span class="pi-chip">${escapeHtml(r.testing_method)}</span></td>
          <td><span class="${r.passed ? 'ok-tag' : 'fail-tag'}">${r.passed ? 'PASS' : 'FAIL'}</span></td>
          <td class="num">${r.duration_ms === null ? '—' : `${Number(r.duration_ms).toFixed(0)} ms`}</td>
          <td class="num">${fmtMs(r.total_latency_ms)}</td>
          <td>${escapeHtml(new Date(r.executed_at).toLocaleString())}</td>
        </tr>`).join('');
    } catch {
      // Leave panel quiet if DB unavailable
    }
  }

  async function loadAgentsAndPrompts() {
    const { mode } = getFilters();
    try {
      const [aRes, pRes] = await Promise.all([
        fetch('/api/agents'),
        fetch(`/api/prompts?mode=${encodeURIComponent(mode)}`)
      ]);
      const [aJson, pJson] = await Promise.all([aRes.json(), pRes.json()]);
      if (aJson.success && el('promptAgentSelect')) {
        el('promptAgentSelect').innerHTML = (aJson.agents || []).map(a =>
          `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)} (Active: v${a.active_version_number || '—'})</option>`
        ).join('');
      }
      if (pJson.success) {
        cachedPrompts = pJson.prompts || [];
        renderPromptsTable(cachedPrompts);
        const opts = cachedPrompts.map(p =>
          `<option value="${escapeHtml(p.id)}">v${p.version_number} — ${escapeHtml(p.label)} (${p.status})</option>`
        ).join('');
        el('compareSelectA').innerHTML = opts;
        el('compareSelectB').innerHTML = opts;
        if (cachedPrompts.length >= 2) {
          el('compareSelectA').value = cachedPrompts[1].id;
          el('compareSelectB').value = cachedPrompts[0].id;
        }
      }
    } catch {
      renderPromptsTable([]);
    }
  }

  function renderPromptsTable(rows) {
    const body = el('promptsTableBody');
    if (!body) return;
    if (!rows.length) {
      body.innerHTML = `<tr><td colspan="8" class="pi-empty">No prompt versions found.</td></tr>`;
      return;
    }
    body.innerHTML = rows.map(p => {
      const m = p.evaluation_metrics || {};
      const stCls = p.status === 'active' ? 'mode-live' : p.status === 'archived' ? 'mode-all' : 'mode-sim';
      const actions = p.status === 'active'
        ? `<span class="ok-tag">Active</span>`
        : `<button class="pi-btn" type="button" onclick="window.__activatePrompt('${escapeHtml(p.id)}', ${p.status === 'archived'})">${p.status === 'archived' ? 'Rollback' : 'Activate'}</button>`;
      return `
        <tr>
          <td><div class="camp-name">v${p.version_number} — ${escapeHtml(p.label)}</div><div class="camp-sub">${escapeHtml(p.change_summary || '—')}</div></td>
          <td>${escapeHtml(p.agent_name || p.agent_code || '—')}</td>
          <td><span class="mode-badge ${stCls}">${escapeHtml(p.status)}</span></td>
          <td>${escapeHtml(p.created_by)}</td>
          <td class="num">${m.evalCount || 0}</td>
          <td class="num">${m.avgOverall === null || m.avgOverall === undefined ? '—' : Number(m.avgOverall).toFixed(1)}</td>
          <td>${escapeHtml(new Date(p.created_at).toLocaleDateString())}</td>
          <td>${actions}</td>
        </tr>`;
    }).join('');
  }

  window.__activatePrompt = async function(id, isRollback) {
    if (isRollback && !window.confirm('Confirm rolling back to this previous prompt version?')) return;
    const ep = isRollback ? `/api/prompts/${encodeURIComponent(id)}/rollback` : `/api/prompts/${encodeURIComponent(id)}/activate`;
    const body = isRollback ? { confirm: true, actor: 'dashboard_user' } : { actor: 'dashboard_user' };
    try {
      const res = await fetch(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
      await loadAgentsAndPrompts();
    } catch (err) {
      el('errorBanner').textContent = `Prompt update failed: ${err.message}`;
      el('errorBanner').classList.remove('hidden');
    }
  };

  async function fetchRca() {
    const { mode, campaignId } = getFilters();
    const params = new URLSearchParams({ mode });
    if (campaignId) params.set('campaign_id', campaignId);
    try {
      const res = await fetch(`/api/rca/dashboard?${params.toString()}`);
      const json = await res.json();
      if (json.success) renderRcaDashboard(json);
    } catch {
      renderRcaDashboard({ metrics: {}, categoryDistribution: [], incidentTrends: [], repeatedIncidents: [], incidents: [] });
    }
  }

  async function fetchEvaluations() {
    const { mode, campaignId } = getFilters();
    const params = new URLSearchParams({ mode });
    if (campaignId) params.set('campaign_id', campaignId);
    try {
      const res = await fetch(`/api/evaluations?${params.toString()}`);
      const json = await res.json();
      if (json.success) renderEvaluationsTable(json.evaluations);
    } catch {
      renderEvaluationsTable([]);
    }
  }

  async function fetchDashboard() {
    const { mode, queryString } = getFilters();
    updateModeBadge(mode);
    el('loadingBanner').classList.remove('hidden');
    el('errorBanner').classList.add('hidden');
    try {
      const res = await fetch(`/api/analytics/dashboard?${queryString}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      renderKpis(json.overview);
      renderDailyVolumeChart(json.callAnalytics.dailyVolume);
      renderLatencyTrendChart(json.callAnalytics.dailyVolume);
      renderDistribution('statusDistBox', json.callAnalytics.statusDistribution, 'status', 'No calls recorded.', (st) => {
        if (st === 'completed') return 'green';
        if (st === 'connected') return 'blue';
        if (st === 'failed') return 'red';
        if (st === 'no_answer' || st === 'busy') return 'amber';
        return 'slate';
      });
      renderDistribution('failureDistBox', json.callAnalytics.failureDistribution, 'category', 'No categorized failures in this range.', () => 'red');
      renderFunnel(json.funnel);
      renderCampaignTable(json.campaigns);
      await Promise.all([fetchEvaluations(), fetchRca(), loadAgentsAndPrompts(), fetchTesting(), fetchBusinessFunnel(), fetchReportsHistory()]);
      el('lastUpdated').textContent = `Updated ${new Date(json.generatedAt).toLocaleTimeString()}`;
    } catch (err) {
      el('errorBanner').textContent = `Failed to load analytics: ${err.message}`;
      el('errorBanner').classList.remove('hidden');
    } finally {
      el('loadingBanner').classList.add('hidden');
    }
  }

  function toggleCustomDates() {
    const isCustom = el('presetFilter').value === 'custom';
    el('customDatesWrap').classList.toggle('hidden', !isCustom);
    el('toDateWrap').classList.toggle('hidden', !isCustom);
  }

  el('presetFilter').addEventListener('change', () => {
    toggleCustomDates();
    if (el('presetFilter').value !== 'custom') fetchDashboard();
  });

  el('modeFilter').addEventListener('change', async () => {
    await loadCampaignOptions(el('modeFilter').value);
    await fetchDashboard();
  });

  el('campaignFilter').addEventListener('change', fetchDashboard);
  el('applyBtn').addEventListener('click', fetchDashboard);
  el('refreshBtn').addEventListener('click', fetchDashboard);
  el('closeEvalDetailBtn').addEventListener('click', () => el('evalDetailPanel').classList.add('hidden'));
  el('closeRcaDetailBtn').addEventListener('click', () => el('rcaDetailPanel').classList.add('hidden'));
  el('closePromptSimBtn').addEventListener('click', () => el('promptSimPanel').classList.add('hidden'));
  el('generateReportBtn').addEventListener('click', async () => {
    const { mode, campaignId, preset } = getFilters();
    const btn = el('generateReportBtn');
    btn.disabled = true;
    btn.textContent = 'Generating...';
    try {
      const res = await fetch('/api/reports/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          report_type: el('reportTypeSelect').value,
          format: el('reportFormatSelect').value,
          mode,
          campaign_id: campaignId || undefined,
          preset,
          from: el('fromDate').value || undefined,
          to: el('toDate').value || undefined,
          generated_by: 'dashboard_user'
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
      el('reportPreviewPanel').classList.remove('hidden');
      el('reportPreviewTitle').textContent = `${json.record.report_code} — ${json.record.report_type} (${json.record.report_format})`;
      el('dlReportJson').href = `/api/reports/${encodeURIComponent(json.record.id)}?format=JSON`;
      el('dlReportMd').href = `/api/reports/${encodeURIComponent(json.record.id)}?format=MARKDOWN`;
      el('dlReportHtml').href = `/api/reports/${encodeURIComponent(json.record.id)}?format=HTML`;
      el('reportPreviewBody').textContent = typeof json.rendered === 'string'
        ? json.rendered
        : JSON.stringify(json.rendered, null, 2);
      await fetchReportsHistory();
    } catch (err) {
      el('errorBanner').textContent = `Report generation failed: ${err.message}`;
      el('errorBanner').classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Generate Report';
    }
  });
  el('runCoreSuiteBtn').addEventListener('click', async () => {
    if (!cachedSuites.length) await fetchTesting();
    if (!cachedSuites.length) return;
    const btn = el('runCoreSuiteBtn');
    btn.disabled = true;
    btn.textContent = 'Running 15 Scenarios...';
    try {
      const { mode, campaignId } = getFilters();
      const res = await fetch(`/api/testing/suites/${encodeURIComponent(cachedSuites[0].id)}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ execution_mode: mode, campaign_id: campaignId || undefined })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
      await fetchTesting();
    } catch (err) {
      el('errorBanner').textContent = `Test suite failed: ${err.message}`;
      el('errorBanner').classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = '▶ Run Core Suite (15 Categories)';
    }
  });
  el('newPromptForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/prompts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agent_id: el('promptAgentSelect').value,
          label: el('promptLabelInput').value,
          system_prompt: el('promptContentInput').value,
          change_summary: el('promptSummaryInput').value,
          created_by: 'dashboard_user',
          activate: el('promptActivateCheck').checked
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
      el('promptLabelInput').value = '';
      el('promptContentInput').value = '';
      el('promptSummaryInput').value = '';
      el('promptActivateCheck').checked = false;
      await loadAgentsAndPrompts();
    } catch (err) {
      el('errorBanner').textContent = `Save prompt failed: ${err.message}`;
      el('errorBanner').classList.remove('hidden');
    }
  });
  el('comparePromptsBtn').addEventListener('click', async () => {
    const a = el('compareSelectA').value;
    const b = el('compareSelectB').value;
    if (!a || !b) return;
    const { mode } = getFilters();
    const res = await fetch(`/api/prompts/compare?version_a=${encodeURIComponent(a)}&version_b=${encodeURIComponent(b)}&mode=${encodeURIComponent(mode)}`);
    const json = await res.json();
    if (!res.ok || !json.success) {
      el('promptCompareResult').innerHTML = `<div class="pi-state">${escapeHtml(json.error || 'Comparison failed')}</div>`;
      return;
    }
    const diffHtml = json.diff.lines.map(l => {
      const bg = l.type === 'added' ? '#ECFDF5' : l.type === 'removed' ? '#FEF2F2' : 'transparent';
      const pfx = l.type === 'added' ? '+ ' : l.type === 'removed' ? '− ' : '  ';
      return `<div style="background:${bg};padding:2px 6px;font-family:monospace;white-space:pre-wrap;">${escapeHtml(pfx + l.text)}</div>`;
    }).join('');
    el('promptCompareResult').innerHTML = `
      <div style="margin-bottom:8px;padding:6px 8px;background:#F8FAFC;border-radius:6px;">
        <strong>+${json.diff.addedCount} / −${json.diff.removedCount} lines</strong> •
        v${json.versionA.version_number} avg: <strong>${json.versionA.evaluation_metrics.avgOverall ?? '—'}</strong> (n=${json.versionA.evaluation_metrics.evalCount}) vs
        v${json.versionB.version_number} avg: <strong>${json.versionB.evaluation_metrics.avgOverall ?? '—'}</strong> (n=${json.versionB.evaluation_metrics.evalCount})
        <div style="color:#64748B;margin-top:3px;">${escapeHtml(json.comparability.note)}</div>
      </div>
      <div style="border:1px solid #E2E8F0;border-radius:6px;overflow:hidden;">${diffHtml}</div>`;
  });
  el('runPromptSimBtn').addEventListener('click', async () => {
    const panel = el('promptSimPanel');
    panel.classList.remove('hidden');
    el('promptSimBody').innerHTML = `<div class="pi-empty">Running deterministic local simulation scenarios...</div>`;
    const res = await fetch('/api/prompts/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
    const json = await res.json();
    if (!res.ok || !json.success) {
      el('promptSimBody').innerHTML = `<div class="pi-state">${escapeHtml(json.error || 'Simulation failed')}</div>`;
      return;
    }
    el('promptSimBody').innerHTML = json.results.map(r => `
      <div style="border:1px solid #E2E8F0;border-radius:8px;padding:10px 12px;margin-bottom:8px;font-size:12.5px;display:flex;justify-content:space-between;align-items:center;">
        <div><strong>${escapeHtml(r.label)}</strong> <code>${escapeHtml(r.language_code)}</code> — ${r.turns.length} turns, ${r.issues_count} issue(s)</div>
        <div><span class="mode-badge mode-sim">SIMULATION</span> <strong style="margin-left:8px;">${Number(r.overall_score).toFixed(1)} / 100</strong></div>
      </div>`).join('');
  });
  el('detectRcaBtn').addEventListener('click', async () => {
    const { mode, campaignId } = getFilters();
    const btn = el('detectRcaBtn');
    btn.disabled = true;
    btn.textContent = 'Scanning...';
    try {
      const res = await fetch('/api/rca/detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, campaign_id: campaignId || undefined })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
      await fetchRca();
    } catch (err) {
      el('errorBanner').textContent = `RCA detection failed: ${err.message}`;
      el('errorBanner').classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = '⌕ Detect Incidents';
    }
  });
  el('runPendingEvalsBtn').addEventListener('click', async () => {
    const { mode, campaignId } = getFilters();
    const btn = el('runPendingEvalsBtn');
    btn.disabled = true;
    btn.textContent = 'Evaluating...';
    try {
      const res = await fetch('/api/evaluations/run-pending', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, campaign_id: campaignId || undefined })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
      await fetchDashboard();
    } catch (err) {
      el('errorBanner').textContent = `Evaluation run failed: ${err.message}`;
      el('errorBanner').classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = '▶ Evaluate Pending Calls';
    }
  });
  el('resetBtn').addEventListener('click', async () => {
    el('modeFilter').value = 'SIMULATION';
    el('presetFilter').value = '30d';
    el('fromDate').value = '';
    el('toDate').value = '';
    toggleCustomDates();
    await loadCampaignOptions('SIMULATION');
    el('campaignFilter').value = '';
    await fetchDashboard();
  });

  // Initial load
  (async () => {
    toggleCustomDates();
    await loadCampaignOptions('SIMULATION');
    await fetchDashboard();
  })();
})();
