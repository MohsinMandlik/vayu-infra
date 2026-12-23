// Minimal zero-dependency session & CSRF client for Vayu Infra Dashboard & Browser Voice.
// Never stores ADMIN_API_KEY in browser JS or localStorage.
// Uses HttpOnly SameSite=Strict session cookie set by POST /api/auth/login + in-memory CSRF token.
(function () {
  'use strict';

  const origFetch = window.fetch.bind(window);
  let csrfToken = null;
  let authEnabled = false;
  let authenticated = false;
  let modalEl = null;
  let signOutBtn = null;
  let pendingAuthPromise = null;

  function isSameOriginApi(urlInput) {
    try {
      const raw = typeof urlInput === 'string' ? urlInput : (urlInput && urlInput.url) || '';
      if (raw.startsWith('/api/')) return true;
      const u = new URL(raw, window.location.origin);
      return u.origin === window.location.origin && u.pathname.startsWith('/api/');
    } catch {
      return false;
    }
  }

  function isMutating(method) {
    const m = String(method || 'GET').toUpperCase();
    return m === 'POST' || m === 'PUT' || m === 'DELETE' || m === 'PATCH';
  }

  function ensureSignOutButton() {
    if (!authEnabled || !authenticated) {
      if (signOutBtn) {
        signOutBtn.remove();
        signOutBtn = null;
      }
      return;
    }
    if (signOutBtn) return;
    signOutBtn = document.createElement('button');
    signOutBtn.type = 'button';
    signOutBtn.textContent = 'Sign Out';
    signOutBtn.title = 'End authenticated operator session';
    signOutBtn.style.cssText = [
      'position:fixed',
      'bottom:14px',
      'right:14px',
      'z-index:9990',
      'padding:6px 12px',
      'font-size:12px',
      'font-weight:600',
      'border:1px solid #cbd5e1',
      'border-radius:8px',
      'background:#ffffff',
      'color:#334155',
      'box-shadow:0 2px 6px rgba(15,23,42,0.08)',
      'cursor:pointer'
    ].join(';');
    signOutBtn.addEventListener('click', async () => {
      try {
        await origFetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: csrfToken ? { 'x-csrf-token': csrfToken } : {}
        });
      } catch {
        // Ignore network errors during logout
      }
      csrfToken = null;
      authenticated = false;
      ensureSignOutButton();
      window.location.reload();
    });
    document.body.appendChild(signOutBtn);
  }

  function showLoginModal(errorMsg = '') {
    if (pendingAuthPromise) return pendingAuthPromise;

    pendingAuthPromise = new Promise((resolve) => {
      if (modalEl) modalEl.remove();

      const overlay = document.createElement('div');
      overlay.id = 'vayuAuthModal';
      overlay.style.cssText = [
        'position:fixed',
        'inset:0',
        'z-index:9999',
        'background:rgba(15,23,42,0.45)',
        'display:flex',
        'align-items:center',
        'justify-content:center',
        'padding:16px',
        'font-family:Inter,system-ui,-apple-system,sans-serif'
      ].join(';');

      const card = document.createElement('div');
      card.style.cssText = [
        'width:100%',
        'max-width:400px',
        'background:#ffffff',
        'border:1px solid #e2e8f0',
        'border-radius:12px',
        'padding:24px',
        'box-shadow:0 12px 32px rgba(15,23,42,0.16)'
      ].join(';');

      card.innerHTML = [
        '<h2 style="margin:0 0 6px;font-size:18px;font-weight:700;color:#0f172a;">Operator Sign In</h2>',
        '<p style="margin:0 0 16px;font-size:13px;color:#475569;line-height:1.45;">',
        'This deployment enforces authentication. Enter your operator admin key to establish an HttpOnly session.',
        '</p>',
        '<form id="vayuAuthForm">',
        '<label for="vayuAuthKeyInput" style="display:block;font-size:12px;font-weight:600;color:#334155;margin-bottom:6px;">Admin API Key</label>',
        '<input id="vayuAuthKeyInput" type="password" autocomplete="current-password" required ',
        'placeholder="Enter admin key" ',
        'style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;margin-bottom:10px;outline:none;" />',
        '<div id="vayuAuthError" style="font-size:12px;color:#b91c1c;min-height:16px;margin-bottom:10px;"></div>',
        '<button type="submit" id="vayuAuthSubmit" ',
        'style="width:100%;padding:10px 14px;background:#2563eb;color:#ffffff;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;">',
        'Sign In</button>',
        '</form>'
      ].join('');

      overlay.appendChild(card);
      document.body.appendChild(overlay);
      modalEl = overlay;

      const errEl = card.querySelector('#vayuAuthError');
      if (errorMsg) errEl.textContent = errorMsg;
      const inputEl = card.querySelector('#vayuAuthKeyInput');
      const formEl = card.querySelector('#vayuAuthForm');
      const submitEl = card.querySelector('#vayuAuthSubmit');
      setTimeout(() => inputEl.focus(), 20);

      formEl.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const apiKey = inputEl.value.trim();
        if (!apiKey) return;
        submitEl.disabled = true;
        submitEl.textContent = 'Signing in...';
        errEl.textContent = '';

        try {
          const res = await origFetch('/api/auth/login', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ apiKey })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.success) {
            errEl.textContent = data.error || 'Invalid credentials.';
            submitEl.disabled = false;
            submitEl.textContent = 'Sign In';
            return;
          }
          authEnabled = Boolean(data.authEnabled);
          authenticated = true;
          csrfToken = data.csrfToken || null;
          inputEl.value = '';
          overlay.remove();
          modalEl = null;
          pendingAuthPromise = null;
          ensureSignOutButton();
          resolve(true);
        } catch {
          errEl.textContent = 'Unable to reach server. Please retry.';
          submitEl.disabled = false;
          submitEl.textContent = 'Sign In';
        }
      });
    });

    return pendingAuthPromise;
  }

  window.fetch = async function (input, init) {
    if (!isSameOriginApi(input)) {
      return origFetch(input, init);
    }

    const opts = init ? { ...init } : {};
    opts.credentials = opts.credentials || 'same-origin';

    const method = (opts.method || (typeof input === 'object' && input && input.method) || 'GET').toUpperCase();
    const headers = new Headers(opts.headers || (typeof input === 'object' && input && input.headers) || undefined);
    if (isMutating(method) && csrfToken && !headers.has('x-csrf-token')) {
      headers.set('x-csrf-token', csrfToken);
    }
    opts.headers = headers;

    const urlStr = typeof input === 'string' ? input : (input && input.url) || '';
    const isAuthEndpoint = urlStr.includes('/api/auth/');

    let res = await origFetch(input, opts);
    if (res.status === 401 && !isAuthEndpoint) {
      authEnabled = true;
      authenticated = false;
      csrfToken = null;
      await showLoginModal('Session required or expired. Please sign in.');
      if (isMutating(method) && csrfToken) {
        headers.set('x-csrf-token', csrfToken);
        opts.headers = headers;
      }
      res = await origFetch(input, opts);
    }
    return res;
  };

  async function initSession() {
    try {
      const res = await origFetch('/api/auth/session', { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = await res.json();
      authEnabled = Boolean(data.authEnabled);
      authenticated = Boolean(data.authenticated);
      csrfToken = data.csrfToken || null;
      if (authEnabled && authenticated) {
        ensureSignOutButton();
      }
    } catch {
      // Non-fatal on initial load
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSession);
  } else {
    initSession();
  }

  window.VayuAuth = {
    getStatus: () => ({ authEnabled, authenticated }),
    promptSignIn: showLoginModal
  };
})();
