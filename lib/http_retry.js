// AUD-02: Zero-dependency HTTP/HTTPS retry helper with timeouts & exponential backoff.
// Retries ONLY transient errors (429, 5xx, network errors, timeouts). Never retries 4xx client errors.
const https = require('https');
const http = require('http');
const { logger } = require('./logger');

// Shared keep-alive HTTPS agent to reuse TCP/TLS connections across Sarvam REST calls.
// rejectUnauthorized: true explicitly enforces normal TLS certificate verification.
const sharedHttpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 4,
  rejectUnauthorized: true
});

function destroySharedAgents() {
  sharedHttpsAgent.destroy();
}

function isRetryableStatus(code) {
  return code === 429 || (code >= 500 && code <= 599);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function singleRequest({ protocol = 'https:', hostname, port, path, method = 'POST', headers = {}, body = null, timeoutMs = 8000, agent = undefined }) {
  const transport = protocol === 'http:' ? http : https;
  const reqAgent = agent !== undefined ? agent : (protocol === 'https:' ? sharedHttpsAgent : undefined);
  return new Promise((resolve, reject) => {
    const req = transport.request({ hostname, port: port || (protocol === 'http:' ? 80 : 443), path, method, headers, agent: reqAgent }, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ statusCode: res.statusCode || 0, body: data }));
    });

    req.setTimeout(timeoutMs, () => {
      const err = new Error(`Request timeout after ${timeoutMs}ms (${hostname}${path})`);
      err.code = 'ETIMEDOUT';
      req.destroy(err);
    });

    req.on('error', (err) => reject(err));
    if (body !== null && body !== undefined) {
      req.write(body);
    }
    req.end();
  });
}

function sanitizeErrorBody(rawBody, maxLen = 500) {
  if (!rawBody) return '';
  let text = String(rawBody);
  // Redact obvious secret/token patterns before truncating
  text = text.replace(/(api[_-]?key|api-subscription-key|authorization|bearer|token|secret|password)["'\s:=]+[^\s"',}]+/gi, '$1=[REDACTED]');
  text = text.replace(/\b(sk|pk|sarvam)[-_][A-Za-z0-9_-]{8,}\b/gi, '[REDACTED]');
  if (text.length > maxLen) {
    return `${text.slice(0, maxLen)}...[truncated]`;
  }
  return text;
}

async function requestWithRetry(options, { maxRetries = 2, baseDelayMs = 200, timeoutMs = 8000, serviceName = 'external_api' } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const started = Date.now();
    try {
      const res = await singleRequest({ ...options, timeoutMs });
      const elapsedMs = Date.now() - started;

      if (res.statusCode >= 200 && res.statusCode < 300) {
        return { ...res, elapsedMs, attempts: attempt + 1 };
      }

      const safeBody = sanitizeErrorBody(res.body, 500);
      const httpErr = new Error(`${serviceName} returned HTTP ${res.statusCode}${safeBody ? `: ${safeBody}` : ''}`);
      httpErr.statusCode = res.statusCode;
      httpErr.responseBody = safeBody;

      if (!isRetryableStatus(res.statusCode) || attempt === maxRetries) {
        logger.error('external_http_failed', { serviceName, statusCode: res.statusCode, attempts: attempt + 1, elapsedMs, responseBody: safeBody });
        throw httpErr;
      }

      const delay = baseDelayMs * Math.pow(2, attempt);
      logger.warn('external_http_retry', { serviceName, statusCode: res.statusCode, attempt: attempt + 1, nextDelayMs: delay });
      await sleep(delay);
    } catch (err) {
      lastErr = err;
      const elapsedMs = Date.now() - started;
      const retryable = err.statusCode ? isRetryableStatus(err.statusCode) : true;
      if (!retryable || attempt === maxRetries) {
        logger.error('external_http_aborted', { serviceName, code: err.code || err.statusCode, attempts: attempt + 1, elapsedMs, error: err.message });
        throw err;
      }
      const delay = baseDelayMs * Math.pow(2, attempt);
      logger.warn('external_http_retry', { serviceName, code: err.code || err.statusCode, attempt: attempt + 1, nextDelayMs: delay });
      await sleep(delay);
    }
  }
  throw lastErr;
}

module.exports = { requestWithRetry, isRetryableStatus, sanitizeErrorBody, sharedHttpsAgent, destroySharedAgents };
