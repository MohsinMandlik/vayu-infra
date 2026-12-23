// Option A: Backend-Proxied Live Browser Voice Testing Client
// - NEVER holds or receives SARVAM_API_KEY
// - In-memory turn-based 16kHz mono PCM WAV capture (no audio saved to disk)
(() => {
  const el = (id) => document.getElementById(id);

  let sessionId = null;
  let sessionMode = 'SIMULATION';
  let maxDurationSec = 120;
  let sessionStartMs = 0;
  let timerHandle = null;
  let mediaStream = null;
  let audioCtx = null;
  let scriptNode = null;
  let isMuted = false;
  let isRecordingTurn = false;
  let pcmChunks = [];
  let isSending = false;
  let speechRec = null;
  let isListeningSim = false;
  let lastAudioBase64 = null;
  let activeAudio = null;

  function getSpeechRecognitionCtor() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function stopWebSpeech() {
    if (speechRec) {
      try { speechRec.abort(); } catch { /* ignore */ }
      speechRec = null;
    }
    isListeningSim = false;
  }

  function startWebSpeechTurn() {
    const SpeechRec = getSpeechRecognitionCtor();
    if (!SpeechRec) {
      showErr('Browser Web Speech API is not supported in this browser. Use Chrome/Edge or type your message in the text box below.');
      return;
    }
    clearErr();
    speechRec = new SpeechRec();
    speechRec.lang = el('bvLangSelect').value || 'en-IN';
    speechRec.interimResults = false;
    speechRec.maxAlternatives = 1;

    isListeningSim = true;
    el('userSpeakPill').textContent = 'User: Listening...';
    el('userSpeakPill').className = 'bv-pill active-user';
    el('bvPushToTalkBtn').textContent = '■ Stop Listening';

    speechRec.onresult = async (event) => {
      const result = event.results && event.results[0] && event.results[0][0];
      const transcript = result ? String(result.transcript || '').trim() : '';
      el('userSpeakPill').textContent = 'User: Recognizing...';
      if (!transcript) {
        showErr('No speech recognized. Please speak clearly and try again.');
        return;
      }
      await sendTurnPayload({ text_input: transcript });
    };

    speechRec.onerror = (event) => {
      const code = event.error || 'unknown';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        showErr('Microphone speech-recognition permission denied. Allow mic access or use the text input.');
      } else if (code === 'no-speech') {
        showErr('No speech detected. Speak closer to the microphone and try again.');
      } else if (code === 'network') {
        showErr('Browser speech-recognition network error (Chrome/Edge uses an external browser speech service). You can still use the text input.');
      } else if (code !== 'aborted') {
        showErr(`Speech recognition error: ${code}`);
      }
    };

    speechRec.onend = () => {
      isListeningSim = false;
      speechRec = null;
      el('userSpeakPill').textContent = 'User: Idle';
      el('userSpeakPill').className = 'bv-pill';
      el('bvPushToTalkBtn').textContent = sessionId ? (isSending ? 'Processing...' : 'Start Speaking') : 'Session Ended';
    };

    try {
      speechRec.start();
    } catch (err) {
      stopWebSpeech();
      showErr(`Could not start speech recognition: ${err.message}`);
    }
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function showErr(msg) {
    el('bvError').textContent = msg;
    el('bvError').classList.remove('hidden');
  }

  function clearErr() {
    el('bvError').classList.add('hidden');
  }

  function fmtTimer(sec) {
    const s = Math.max(0, Math.floor(sec));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function updateModeUi() {
    const mode = el('bvModeSelect').value;
    const isLive = mode === 'BROWSER_LIVE';
    el('bvCostWarning').classList.toggle('hidden', !isLive);
    el('bvModeBadge').textContent = isLive ? 'BROWSER_LIVE (SARVAM)' : 'SIMULATION (₹0)';
    el('bvModeBadge').className = 'mode-badge ' + (isLive ? 'mode-live' : 'mode-sim');
  }

  function appendMessage(role, text, metaText = '') {
    const box = el('bvTranscript');
    if (box.querySelector('.pi-empty')) box.innerHTML = '';
    const div = document.createElement('div');
    div.className = `bv-msg ${role === 'user' ? 'user' : 'agent'}`;
    div.innerHTML = `<div>${escapeHtml(text)}</div>${metaText ? `<div class="bv-msg-meta">${escapeHtml(metaText)}</div>` : ''}`;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  function encodeWav16k(float32Buffers, inputSampleRate) {
    let totalLen = 0;
    for (const buf of float32Buffers) totalLen += buf.length;
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const buf of float32Buffers) { merged.set(buf, offset); offset += buf.length; }

    // Downsample to 16kHz mono PCM
    const targetRate = 16000;
    const ratio = inputSampleRate / targetRate;
    const outLen = Math.floor(merged.length / ratio);
    const buffer = new ArrayBuffer(44 + outLen * 2);
    const view = new DataView(buffer);

    const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + outLen * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, outLen * 2, true);

    let pos = 44;
    for (let i = 0; i < outLen; i++) {
      const s = Math.max(-1, Math.min(1, merged[Math.floor(i * ratio)]));
      view.setInt16(pos, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
      pos += 2;
    }
    return buffer;
  }

  function arrayBufferToBase64(ab) {
    const bytes = new Uint8Array(ab);
    const chunkSize = 0x8000; // 32 KB chunks avoid call-stack limits and O(n^2) string concat
    const chunks = [];
    for (let i = 0; i < bytes.byteLength; i += chunkSize) {
      chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
    }
    return btoa(chunks.join(''));
  }

  function stopActiveAudio() {
    if (!activeAudio) return;
    const prev = activeAudio;
    activeAudio = null;
    prev.oncanplay = null;
    prev.onplaying = null;
    prev.onended = null;
    prev.onerror = null;
    try { prev.pause(); } catch { /* ignore */ }
    try { prev.currentTime = 0; } catch { /* ignore */ }
  }

  function playAgentAudio(base64Audio, responseReceivedAtMs = null, options = {}) {
    const isReplay = Boolean(options.isReplay);
    if (!base64Audio) {
      if (!isReplay && el('latPlayPrepPill')) el('latPlayPrepPill').textContent = 'Playback Prep: —';
      if (sessionMode === 'BROWSER_LIVE') {
        showErr('TTS playback warning: No audio payload was returned for this LIVE turn.');
      }
      return;
    }

    stopActiveAudio();
    lastAudioBase64 = base64Audio;
    if (el('bvReplayAudioBtn')) el('bvReplayAudioBtn').disabled = false;
    const pill = el('agentSpeakPill');
    pill.textContent = 'Agent: Speaking';
    pill.classList.add('active-agent');

    const audio = new Audio(`data:audio/wav;base64,${base64Audio}`);
    activeAudio = audio;

    if (!isReplay) {
      const prepStart = responseReceivedAtMs !== null ? responseReceivedAtMs : performance.now();
      let prepRecorded = false;
      const recordPlayPrep = () => {
        if (prepRecorded || activeAudio !== audio) return;
        prepRecorded = true;
        const prepMs = Math.max(0, Math.round(performance.now() - prepStart));
        if (el('latPlayPrepPill')) el('latPlayPrepPill').textContent = `Playback Prep: ${prepMs} ms`;
      };
      audio.oncanplay = recordPlayPrep;
      audio.onplaying = recordPlayPrep;
    }

    audio.onended = () => {
      if (activeAudio !== audio) return;
      activeAudio = null;
      pill.textContent = 'Agent: Idle';
      pill.classList.remove('active-agent');
    };
    audio.onerror = () => {
      if (activeAudio !== audio) return;
      activeAudio = null;
      pill.textContent = 'Agent: Idle';
      pill.classList.remove('active-agent');
      if (!isReplay && el('latPlayPrepPill')) el('latPlayPrepPill').textContent = 'Playback Prep: —';
      showErr('TTS playback failed: browser could not decode the returned audio clip. Click "Replay Last Audio" to retry.');
    };
    audio.play().catch((err) => {
      if (activeAudio !== audio) return;
      activeAudio = null;
      pill.textContent = 'Agent: Idle';
      pill.classList.remove('active-agent');
      showErr(`Audio autoplay was blocked by the browser (${err.message}). Click "Replay Last Audio" to listen.`);
    });
  }

  function updateLatencyStrip(latencies = {}, turnProgress = null, languageInfo = null, clientRtMs = null, playPrepMs = null) {
    const fmtMs = (v) => (v === null || v === undefined ? '—' : `${v} ms`);
    if (el('latSttPill')) el('latSttPill').textContent = `STT: ${fmtMs(latencies.sttLatencyMs)}`;
    if (el('latLlmPill')) el('latLlmPill').textContent = `LLM: ${fmtMs(latencies.llmLatencyMs)}`;
    if (el('latTtsPill')) el('latTtsPill').textContent = `TTS: ${fmtMs(latencies.ttsLatencyMs)}`;
    if (el('latTotalPill')) el('latTotalPill').textContent = `Backend Total: ${fmtMs(latencies.totalLatencyMs)}`;
    if (el('latClientRtPill')) el('latClientRtPill').textContent = `Client RT: ${fmtMs(clientRtMs)}`;
    if (el('latPlayPrepPill')) el('latPlayPrepPill').textContent = `Playback Prep: ${fmtMs(playPrepMs)}`;
    if (el('bvTurnPill')) {
      el('bvTurnPill').textContent = turnProgress
        ? `Turns: ${turnProgress.completed} / ${turnProgress.maxTurns}`
        : 'Turns: —';
    }
    if (el('bvActiveLangPill') && languageInfo && languageInfo.languageCode) {
      const tag = languageInfo.switched ? ' (switched)' : languageInfo.uncertain ? ' (uncertain)' : '';
      el('bvActiveLangPill').textContent = `Lang: ${languageInfo.languageCode}${tag}`;
    }
  }

  function stopMic() {
    stopWebSpeech();
    if (scriptNode) { try { scriptNode.disconnect(); } catch { /* ignore */ } scriptNode = null; }
    if (audioCtx) { try { audioCtx.close(); } catch { /* ignore */ } audioCtx = null; }
    if (mediaStream) { mediaStream.getTracks().forEach(t => t.stop()); mediaStream = null; }
    isRecordingTurn = false;
    pcmChunks = [];
  }

  function setControlsActive(active) {
    el('bvStartBtn').disabled = active;
    el('bvModeSelect').disabled = active;
    el('bvLangSelect').disabled = active;
    el('bvMaxDuration').disabled = active;
    if (el('bvMaxTurns')) el('bvMaxTurns').disabled = active;
    if (el('bvAutoDetectLang')) el('bvAutoDetectLang').disabled = active;
    el('bvMuteBtn').disabled = !active;
    el('bvEndBtn').disabled = !active;
    el('bvTextInput').disabled = !active;
    el('bvSendTextBtn').disabled = !active;
    el('bvPushToTalkBtn').disabled = !active;
  }

  function resetSpeakButtonState() {
    el('userSpeakPill').textContent = 'User: Idle';
    el('userSpeakPill').className = 'bv-pill';
    el('bvPushToTalkBtn').textContent = sessionId ? 'Start Speaking' : 'Session Ended';
  }

  function formatEndReason(reason) {
    if (reason === 'MAX_DURATION_REACHED') return 'Session ended automatically: maximum duration limit reached.';
    if (reason === 'MAX_TURNS_REACHED') return 'Session ended automatically: maximum turn limit reached to protect remaining credits.';
    if (reason === 'OPT_OUT') return 'Session ended: customer requested opt-out (STOP).';
    if (reason === 'CONVERSATION_COMPLETED') return 'Session ended: conversation completed.';
    return `Session ended (${reason || 'USER_ENDED'}).`;
  }

  async function sendTurnPayload(payload) {
    if (!sessionId || isSending) return;
    isSending = true;
    el('bvPushToTalkBtn').disabled = true;
    el('bvPushToTalkBtn').textContent = 'Processing...';
    el('bvSendTextBtn').disabled = true;
    el('agentSpeakPill').textContent = 'Agent: Processing...';
    const turnSubmitMs = performance.now();
    try {
      const res = await fetch(`/api/browser-voice/sessions/${encodeURIComponent(sessionId)}/turn`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, language_code: el('bvLangSelect').value })
      });
      const json = await res.json();
      const responseReceivedMs = performance.now();
      const clientRtMs = Math.max(0, Math.round(responseReceivedMs - turnSubmitMs));
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
      if (json.emptySpeech) {
        appendMessage('agent', '(No clear speech detected — please try again.)');
        return;
      }
      const lat = json.latencies || {};
      updateLatencyStrip(lat, json.turnProgress || null, json.language || null, clientRtMs, null);
      const latMeta = lat.totalLatencyMs !== null && lat.totalLatencyMs !== undefined
        ? `STT: ${lat.sttLatencyMs ?? '—'}ms • LLM: ${lat.llmLatencyMs ?? '—'}ms • TTS: ${lat.ttsLatencyMs ?? '—'}ms • Backend Total: ${lat.totalLatencyMs}ms • Client RT: ${clientRtMs}ms`
        : `SIMULATION (external latency: NULL • Client RT: ${clientRtMs}ms)`;
      appendMessage('user', json.userTranscript);
      const langNote = json.language && json.language.switched
        ? ` [${json.language.previousLanguage} → ${json.language.languageCode}]`
        : '';
      appendMessage('agent', json.agentReply, latMeta + langNote);
      playAgentAudio(json.audioBase64, responseReceivedMs);
      if (json.ended) {
        await endCurrentSession(json.endReason || 'CONVERSATION_COMPLETED', false);
      }
    } catch (err) {
      showErr(`Turn failed: ${err.message}`);
    } finally {
      isSending = false;
      if (sessionId) {
        el('bvPushToTalkBtn').disabled = false;
        el('bvSendTextBtn').disabled = false;
        resetSpeakButtonState();
      }
      if (!el('agentSpeakPill').classList.contains('active-agent')) {
        el('agentSpeakPill').textContent = 'Agent: Idle';
      }
    }
  }

  async function endCurrentSession(reason = 'USER_ENDED', notifyBackend = true) {
    const closingId = sessionId;
    sessionId = null;
    isSending = false;
    if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
    stopActiveAudio();
    stopMic();
    setControlsActive(false);
    el('connPill').textContent = 'Disconnected';
    el('connPill').className = 'bv-pill';
    resetSpeakButtonState();
    el('bvSessionMeta').textContent = formatEndReason(reason);
    if (reason === 'MAX_DURATION_REACHED' || reason === 'MAX_TURNS_REACHED' || reason === 'OPT_OUT') {
      showErr(formatEndReason(reason));
    }
    // Force explicit re-confirmation before every LIVE session
    if (el('bvCostConfirmCheck')) el('bvCostConfirmCheck').checked = false;
    if (!closingId) return;
    if (notifyBackend) {
      try {
        await fetch(`/api/browser-voice/sessions/${encodeURIComponent(closingId)}/end`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason })
        });
      } catch { /* best-effort */ }
    }
    await refreshSessions();
  }

  async function startCurrentSession() {
    clearErr();
    const mode = el('bvModeSelect').value;
    const isLive = mode === 'BROWSER_LIVE';
    if (isLive && !el('bvCostConfirmCheck').checked) {
      showErr('Please check the cost warning confirmation box before starting a LIVE Sarvam session.');
      return;
    }
    const maxSec = Math.min(Math.max(Number(el('bvMaxDuration').value) || 120, 30), 600);
    const maxTurns = el('bvMaxTurns') ? Math.min(Math.max(Number(el('bvMaxTurns').value) || 6, 1), 20) : 6;
    const autoDetectLang = el('bvAutoDetectLang') ? Boolean(el('bvAutoDetectLang').checked) : true;

    try {
      const res = await fetch('/api/browser-voice/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_mode: mode,
          language_code: el('bvLangSelect').value,
          allow_live_cost: isLive ? el('bvCostConfirmCheck').checked : false,
          max_duration_sec: maxSec,
          max_turns: maxTurns,
          auto_detect_language: autoDetectLang
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);

      sessionId = json.session.sessionId;
      sessionMode = json.session.provider;
      maxDurationSec = json.session.maxDurationSec;
      sessionStartMs = Date.now();
      lastAudioBase64 = null;
      if (el('bvReplayAudioBtn')) el('bvReplayAudioBtn').disabled = true;
      updateLatencyStrip({}, isLive ? { completed: 0, maxTurns: json.session.maxTurns || maxTurns } : null, { languageCode: json.session.languageCode });
      el('bvTranscript').innerHTML = '';
      el('bvSessionMeta').textContent = `${json.session.callRef} • ${json.session.provider}`;
      el('connPill').textContent = isLive ? 'LIVE Connected' : 'SIM Connected';
      el('connPill').className = 'bv-pill ' + (isLive ? 'active-live' : 'active-agent');
      setControlsActive(true);
      el('bvPushToTalkBtn').textContent = 'Start Speaking';

      timerHandle = setInterval(() => {
        const elapsed = (Date.now() - sessionStartMs) / 1000;
        el('timerPill').textContent = `${fmtTimer(elapsed)} / ${fmtTimer(maxDurationSec)}`;
        if (elapsed >= maxDurationSec) endCurrentSession('MAX_DURATION_REACHED');
      }, 500);

      await refreshSessions();
    } catch (err) {
      showErr(`Failed to start session: ${err.message}`);
    }
  }

  async function toggleSpeakTurn() {
    if (!sessionId) return;
    if (isSending) {
      showErr('Please wait — the previous turn is still being processed.');
      return;
    }
    if (isMuted) { showErr('Microphone is muted. Unmute to speak.'); return; }
    clearErr();

    // In SIMULATION mode, use browser Web Speech API (0 Sarvam API credits!)
    if (sessionMode === 'BROWSER_SIMULATION') {
      if (isListeningSim) {
        if (speechRec) {
          try { speechRec.stop(); } catch { /* ignore */ }
        }
      } else {
        startWebSpeechTurn();
      }
      return;
    }

    if (!isRecordingTurn) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showErr('Browser microphone API unavailable (requires localhost or HTTPS).');
        return;
      }
      try {
        const selectedMic = el('bvMicSelect') && el('bvMicSelect').value;
        const audioConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        };
        if (selectedMic) audioConstraints.deviceId = { exact: selectedMic };
        mediaStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume();
        }
        const source = audioCtx.createMediaStreamSource(mediaStream);
        scriptNode = audioCtx.createScriptProcessor(4096, 1, 1);
        pcmChunks = [];
        scriptNode.onaudioprocess = (e) => {
          if (!isRecordingTurn || isMuted) return;
          pcmChunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
        };
        source.connect(scriptNode);
        scriptNode.connect(audioCtx.destination);
        isRecordingTurn = true;
        el('userSpeakPill').textContent = 'User: Speaking';
        el('userSpeakPill').className = 'bv-pill active-user';
        el('bvPushToTalkBtn').textContent = '■ Stop & Send Speech';
        await populateMicDevices();
      } catch (err) {
        stopMic();
        resetSpeakButtonState();
        showErr(`Microphone permission denied or unavailable: ${err.message}`);
      }
    } else {
      const sampleRate = audioCtx ? audioCtx.sampleRate : 48000;
      const ctxState = audioCtx ? audioCtx.state : 'none';
      const chunks = pcmChunks.slice();
      stopMic();
      resetSpeakButtonState();
      if (!chunks.length) {
        showErr(`No audio chunks captured (AudioContext state was "${ctxState}"). Use the Local Microphone Diagnostic above to verify sound input.`);
        return;
      }
      const wav = encodeWav16k(chunks, sampleRate);
      await sendTurnPayload({ audio_base64: arrayBufferToBase64(wav), mime_type: 'audio/wav' });
    }
  }

  async function refreshSessions() {
    try {
      const res = await fetch('/api/browser-voice/sessions?mode=ALL');
      const json = await res.json();
      if (!json.success) return;
      const body = el('bvSessionsBody');
      if (!json.sessions.length) {
        body.innerHTML = `<tr><td colspan="10" class="pi-empty">No browser voice sessions recorded yet.</td></tr>`;
        return;
      }
      body.innerHTML = json.sessions.map(s => `
        <tr>
          <td><strong>${escapeHtml(s.call_ref)}</strong></td>
          <td><code>${escapeHtml(s.provider)}</code></td>
          <td><span class="mode-badge ${s.execution_mode === 'LIVE' ? 'mode-live' : 'mode-sim'}">${escapeHtml(s.execution_mode)}</span></td>
          <td><code>${escapeHtml(s.language_code)}</code></td>
          <td>${s.prompt_version_number ? `v${s.prompt_version_number}` : '—'}</td>
          <td class="num">${s.turn_count}</td>
          <td class="num">${s.duration_seconds === null ? '—' : `${Number(s.duration_seconds).toFixed(1)}s`}</td>
          <td class="num">${s.avg_response_latency_ms === null ? '—' : `${Math.round(Number(s.avg_response_latency_ms))} ms`}</td>
          <td>${escapeHtml(s.status)}</td>
          <td><button class="pi-btn" type="button" data-session-id="${escapeHtml(s.id)}" style="padding:4px 9px;font-size:12px;">View</button></td>
        </tr>`).join('');
    } catch { /* quiet */ }
  }

  function closeSessionDetail() {
    const modal = el('bvDetailModal');
    if (modal) modal.classList.add('hidden');
  }

  function fmtNullableMs(v) {
    return v === null || v === undefined ? '—' : `${Math.round(Number(v))}`;
  }

  async function openSessionDetail(id) {
    const modal = el('bvDetailModal');
    const stateEl = el('bvDetailState');
    const contentEl = el('bvDetailContent');
    if (!modal || !stateEl || !contentEl) return;

    modal.classList.remove('hidden');
    contentEl.classList.add('hidden');
    stateEl.textContent = 'Loading session details...';
    stateEl.classList.remove('hidden');
    el('bvDetailSubtitle').textContent = `Session ID: ${id}`;

    try {
      const res = await fetch(`/api/browser-voice/sessions/${encodeURIComponent(id)}`);
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);

      const s = json.session || {};
      const attrs = json.collectedAttributes || {};
      const latencies = Array.isArray(json.turnLatencies) ? json.turnLatencies : [];
      const transcripts = Array.isArray(json.transcripts) ? json.transcripts : [];

      el('bvDetailTitle').textContent = s.call_ref || 'Session Details';
      el('bvDetailSubtitle').textContent = `ID: ${s.id || id}`;

      const isSimSession = s.execution_mode === 'SIMULATION';
      const metaCards = [
        ['Status', s.status || '—'],
        ['Provider / Mode', `${s.provider || '—'} (${s.execution_mode || '—'})`],
        ['Language', s.language_code || '—'],
        ['Prompt Version', s.prompt_version_number ? `v${s.prompt_version_number}` : '—'],
        ['Duration', s.duration_seconds === null || s.duration_seconds === undefined ? '—' : `${Number(s.duration_seconds).toFixed(1)}s`],
        ['Avg Latency', s.avg_response_latency_ms === null || s.avg_response_latency_ms === undefined ? (isSimSession ? 'N/A (Simulation)' : '—') : `${Math.round(Number(s.avg_response_latency_ms))} ms`]
      ];
      el('bvDetailMeta').innerHTML = metaCards.map(([k, v]) =>
        `<div class="bv-detail-meta-card"><div class="bv-detail-meta-label">${escapeHtml(k)}</div><div class="bv-detail-meta-value">${escapeHtml(v)}</div></div>`
      ).join('');

      const attrEntries = Object.entries(attrs).filter(([, v]) => v !== null && v !== undefined && v !== '');
      el('bvDetailAttrs').innerHTML = attrEntries.length
        ? attrEntries.map(([k, v]) => `<span class="bv-pill" style="margin:2px 6px 2px 0;display:inline-block;"><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</span>`).join('')
        : '<span class="bv-detail-empty-note">No customer qualification attributes were recorded for this session.</span>';

      el('bvDetailLatencyBody').innerHTML = latencies.length
        ? latencies.map(l => `
            <tr>
              <td>#${escapeHtml(l.turn_number)}</td>
              <td><code>${escapeHtml(l.active_language || '—')}</code></td>
              <td><code>${escapeHtml(l.speaker || '—')}</code></td>
              <td class="num">${fmtNullableMs(l.stt_latency_ms)}</td>
              <td class="num">${fmtNullableMs(l.llm_latency_ms)}</td>
              <td class="num">${fmtNullableMs(l.tts_latency_ms)}</td>
              <td class="num"><strong>${fmtNullableMs(l.total_latency_ms)}</strong></td>
            </tr>`).join('')
        : isSimSession
          ? '<tr><td colspan="7" style="padding:10px;"><div class="bv-detail-empty-sim">Not applicable for SIMULATION sessions — external STT, LLM, and TTS APIs are not called, so latency metrics are intentionally omitted (this does not indicate a failure).</div></td></tr>'
          : '<tr><td colspan="7" class="pi-empty" style="padding:14px;">No per-turn latency breakdown was recorded for this session.</td></tr>';

      el('bvDetailTranscript').innerHTML = transcripts.length
        ? transcripts.map(t => `
            <div class="bv-msg ${t.speaker === 'customer' ? 'user' : 'agent'}">
              <div><strong>${t.speaker === 'customer' ? 'Customer' : 'Agent'}:</strong> ${escapeHtml(t.text)}</div>
              <div class="bv-msg-meta">Turn ${escapeHtml(t.turn_index)} • ${escapeHtml(t.detected_language || '—')}${t.latency_ms !== null && t.latency_ms !== undefined ? ` • ${fmtNullableMs(t.latency_ms)} ms` : ''}</div>
            </div>`).join('')
        : '<div class="pi-empty" style="padding:14px;">No transcript turns were saved for this session.</div>';

      stateEl.classList.add('hidden');
      contentEl.classList.remove('hidden');
    } catch (err) {
      stateEl.textContent = `Failed to load session details: ${err.message}`;
      stateEl.classList.remove('hidden');
      contentEl.classList.add('hidden');
    }
  }

  el('bvSessionsBody').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-session-id]');
    if (btn) openSessionDetail(btn.getAttribute('data-session-id'));
  });
  if (el('bvDetailCloseBtn')) el('bvDetailCloseBtn').addEventListener('click', closeSessionDetail);
  if (el('bvDetailModal')) el('bvDetailModal').addEventListener('click', (e) => {
    if (e.target === el('bvDetailModal')) closeSessionDetail();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSessionDetail();
  });

  el('bvModeSelect').addEventListener('change', updateModeUi);
  el('bvStartBtn').addEventListener('click', startCurrentSession);
  el('bvEndBtn').addEventListener('click', () => endCurrentSession('USER_ENDED'));
  el('bvMuteBtn').addEventListener('click', () => {
    isMuted = !isMuted;
    el('bvMuteBtn').textContent = isMuted ? 'Unmute Mic' : 'Mute Mic';
  });
  el('bvPushToTalkBtn').addEventListener('click', toggleSpeakTurn);
  el('bvSendTextBtn').addEventListener('click', async () => {
    const val = el('bvTextInput').value.trim();
    if (!val) return;
    el('bvTextInput').value = '';
    await sendTurnPayload({ text_input: val });
  });
  el('bvTextInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') el('bvSendTextBtn').click();
  });
  el('bvRefreshSessionsBtn').addEventListener('click', refreshSessions);
  if (el('bvReplayAudioBtn')) {
    el('bvReplayAudioBtn').addEventListener('click', () => {
      if (lastAudioBase64) playAgentAudio(lastAudioBase64, null, { isReplay: true });
    });
  }

  // --- Zero-Cost Local Microphone Diagnostic ---
  let diagStream = null;
  let diagCtx = null;
  let diagAnalyser = null;
  let diagScript = null;
  let diagRaf = null;
  let diagChunks = [];
  let diagPeakRms = 0;
  let diagSumRms = 0;
  let diagFrames = 0;
  let diagStartMs = 0;
  let diagBlobUrl = null;

  async function populateMicDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    const sel = el('bvMicSelect');
    if (!sel) return;
    const prev = sel.value;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputs = devices.filter(d => d.kind === 'audioinput');
    sel.innerHTML = `<option value="">Default Browser Microphone</option>` +
      inputs.map((d, i) => `<option value="${escapeHtml(d.deviceId)}">${escapeHtml(d.label || `Microphone ${i + 1}`)}</option>`).join('');
    if (inputs.some(d => d.deviceId === prev)) sel.value = prev;
  }

  function drawDiagWaveform() {
    if (!diagAnalyser) return;
    const canvas = el('diagCanvas');
    const c = canvas.getContext('2d');
    const data = new Uint8Array(diagAnalyser.fftSize);
    diagAnalyser.getByteTimeDomainData(data);

    let sumSq = 0;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / data.length);
    if (rms > diagPeakRms) diagPeakRms = rms;
    diagSumRms += rms;
    diagFrames++;

    const detected = rms >= 0.015;
    el('diagSoundPill').textContent = detected ? `Sound: DETECTED (${(rms * 100).toFixed(1)}%)` : `Sound: Silent (${(rms * 100).toFixed(1)}%)`;
    el('diagSoundPill').className = 'bv-pill ' + (detected ? 'active-agent' : '');

    c.clearRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = '#FFFFFF';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.strokeStyle = detected ? '#059669' : '#64748B';
    c.lineWidth = 2;
    c.beginPath();
    const slice = canvas.width / data.length;
    for (let i = 0; i < data.length; i++) {
      const y = (data[i] / 255) * canvas.height;
      if (i === 0) c.moveTo(0, y);
      else c.lineTo(i * slice, y);
    }
    c.stroke();

    diagRaf = requestAnimationFrame(drawDiagWaveform);
  }

  async function startDiag() {
    clearErr();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showErr('getUserMedia unavailable (requires localhost or HTTPS).');
      return;
    }
    try {
      const selectedMic = el('bvMicSelect').value;
      const constraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
      if (selectedMic) constraints.deviceId = { exact: selectedMic };
      diagStream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
      await populateMicDevices();
      const track = diagStream.getAudioTracks()[0];
      diagCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (diagCtx.state === 'suspended') await diagCtx.resume();
      el('diagCtxPill').textContent = `AudioCtx: ${diagCtx.state} (${diagCtx.sampleRate}Hz)`;

      const src = diagCtx.createMediaStreamSource(diagStream);
      diagAnalyser = diagCtx.createAnalyser();
      diagAnalyser.fftSize = 1024;
      src.connect(diagAnalyser);

      diagScript = diagCtx.createScriptProcessor(4096, 1, 1);
      diagChunks = [];
      diagPeakRms = 0;
      diagSumRms = 0;
      diagFrames = 0;
      diagStartMs = Date.now();
      diagScript.onaudioprocess = (e) => {
        diagChunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      };
      src.connect(diagScript);
      diagScript.connect(diagCtx.destination);

      el('diagStartBtn').disabled = true;
      el('diagStopBtn').disabled = false;
      el('diagPlayBtn').disabled = true;
      el('diagStats').textContent = `Capturing locally...\nTrack: ${track.label}\nreadyState=${track.readyState} | muted=${track.muted} | enabled=${track.enabled}\nSpeak normally, then click "Stop & Inspect WAV".`;
      drawDiagWaveform();
    } catch (err) {
      showErr(`Mic diagnostic failed: ${err.message}`);
    }
  }

  function stopDiag() {
    if (diagRaf) { cancelAnimationFrame(diagRaf); diagRaf = null; }
    const track = diagStream ? diagStream.getAudioTracks()[0] : null;
    const sampleRate = diagCtx ? diagCtx.sampleRate : 48000;
    const ctxState = diagCtx ? diagCtx.state : 'none';
    const elapsedSec = diagStartMs ? ((Date.now() - diagStartMs) / 1000).toFixed(2) : '0.00';

    if (diagScript) { try { diagScript.disconnect(); } catch { /* ignore */ } diagScript = null; }
    if (diagCtx) { try { diagCtx.close(); } catch { /* ignore */ } diagCtx = null; }
    if (diagStream) { diagStream.getTracks().forEach(t => t.stop()); diagStream = null; }
    diagAnalyser = null;

    const avgRms = diagFrames ? (diagSumRms / diagFrames) : 0;
    let wavBytes = 0;
    let wavSec = 0;
    if (diagChunks.length) {
      const wavBuf = encodeWav16k(diagChunks, sampleRate);
      wavBytes = wavBuf.byteLength;
      wavSec = ((wavBytes - 44) / 2 / 16000).toFixed(2);
      if (diagBlobUrl) URL.revokeObjectURL(diagBlobUrl);
      diagBlobUrl = URL.createObjectURL(new Blob([wavBuf], { type: 'audio/wav' }));
      el('diagPlayBtn').disabled = false;
    }

    el('diagStartBtn').disabled = false;
    el('diagStopBtn').disabled = true;
    el('diagSoundPill').textContent = diagPeakRms >= 0.015 ? `Result: AUDIO OK (peak ${(diagPeakRms * 100).toFixed(1)}%)` : `Result: NO/LOW AUDIO (peak ${(diagPeakRms * 100).toFixed(1)}%)`;
    el('diagSoundPill').className = 'bv-pill ' + (diagPeakRms >= 0.015 ? 'active-agent' : 'active-live');
    el('diagStats').textContent = [
      `Track: ${track ? track.label : 'n/a'} (muted=${track ? track.muted : 'n/a'}, readyState=${track ? track.readyState : 'n/a'})`,
      `AudioContext: ${ctxState} @ ${sampleRate} Hz`,
      `Duration: ${elapsedSec}s | Chunks captured: ${diagChunks.length}`,
      `Peak RMS: ${(diagPeakRms * 100).toFixed(2)}% | Avg RMS: ${(avgRms * 100).toFixed(2)}%`,
      `Encoded 16kHz mono PCM WAV: ${wavBytes} bytes (${wavSec}s)`,
      diagChunks.length === 0
        ? 'DIAGNOSIS: ZERO chunks captured — AudioContext did not deliver buffers.'
        : diagPeakRms < 0.015
        ? 'DIAGNOSIS: Chunks captured, but audio level is near zero (check Windows mic mute/input volume/device selection).'
        : 'DIAGNOSIS: Microphone capture & 16kHz WAV encoding are HEALTHY. Click "Play Back Clip" to verify voice clarity.'
    ].join('\n');
  }

  if (el('diagStartBtn')) el('diagStartBtn').addEventListener('click', startDiag);
  if (el('diagStopBtn')) el('diagStopBtn').addEventListener('click', stopDiag);
  if (el('diagPlayBtn')) el('diagPlayBtn').addEventListener('click', () => {
    if (diagBlobUrl) new Audio(diagBlobUrl).play();
  });

  populateMicDevices();
  updateModeUi();
  refreshSessions();
})();
