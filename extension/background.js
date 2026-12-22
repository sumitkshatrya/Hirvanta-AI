const DEFAULT_API_BASE = 'http://localhost:5000/api';

async function getConfig() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['apiBaseUrl', 'authToken'], (res) => {
      resolve({
        apiBaseUrl: (res.apiBaseUrl || DEFAULT_API_BASE).replace(/\/$/, ''),
        authToken: res.authToken || '',
      });
    });
  });
}

async function clearSession() {
  return new Promise((resolve) => {
    chrome.storage.local.remove(['authToken', 'userEmail'], () => resolve());
  });
}

async function parseErrorMessage(resp) {
  const errText = await resp.text().catch(() => resp.statusText);
  try {
    const parsed = JSON.parse(errText);
    if (parsed?.message) return parsed.message;
  } catch {
    // Plain text fallback
  }
  return errText || resp.statusText || 'Request failed';
}

async function apiRequest(path, options = {}) {
  const { apiBaseUrl, authToken } = await getConfig();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const resp = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers,
  });
  if (!resp.ok) {
    const message = await parseErrorMessage(resp);
    if (resp.status === 401) {
      await clearSession();
      throw new Error(`Session expired — please sign in again (${message})`);
    }
    throw new Error(`API ${resp.status}: ${message}`);
  }
  return resp.json();
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'HIRVANTA_LOGIN') {
    (async () => {
      try {
        const apiBase = (message.apiBaseUrl || DEFAULT_API_BASE).replace(/\/$/, '');
        const resp = await fetch(`${apiBase}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: message.email, password: message.password }),
        });
        const rawText = await resp.text();
        let data = {};
        try {
          data = rawText ? JSON.parse(rawText) : {};
        } catch {
          throw new Error(`API ${resp.status}: ${rawText.slice(0, 120) || resp.statusText}`);
        }
        if (!resp.ok || !data?.token) {
          throw new Error(data?.message || `Authentication failed (${resp.status})`);
        }
        chrome.storage.local.set({ apiBaseUrl: apiBase, authToken: data.token, userEmail: message.email }, () => {
          sendResponse({ ok: true, user: data.user });
        });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    })();
    return true;
  }

  if (message.type === 'HIRVANTA_LOGOUT') {
    clearSession().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === 'HIRVANTA_FETCH_PROFILE') {
    apiRequest('/applications/extension/autofill-profile')
      .then((data) => sendResponse({ ok: true, autofill: data.autofill }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === 'HIRVANTA_FETCH_RESUME_PDF') {
    (async () => {
      try {
        const { apiBaseUrl, authToken } = await getConfig();
        if (!authToken) throw new Error('Not authenticated — please sign in again.');
        const resp = await fetch(
          `${apiBaseUrl}/profile/resume-versions/${encodeURIComponent(message.versionId)}/export?format=pdf`,
          { headers: { Authorization: `Bearer ${authToken}` } }
        );
        if (!resp.ok) {
          const messageText = await parseErrorMessage(resp);
          if (resp.status === 401) {
            await clearSession();
            throw new Error(`Session expired — please sign in again (${messageText})`);
          }
          throw new Error(`Resume PDF fetch failed (${resp.status}): ${messageText}`);
        }
        const buf = await resp.arrayBuffer();
        const bytes = Array.from(new Uint8Array(buf));
        sendResponse({ ok: true, bytes, filename: `tailored-resume-${message.versionId}.pdf` });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    })();
    return true;
  }

  if (message.type === 'HIRVANTA_SYNC_SUBMISSION') {
    apiRequest('/applications/extension/sync', {
      method: 'POST',
      body: JSON.stringify(message.payload),
    })
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  return false;
});
