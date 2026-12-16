const authBox = document.getElementById('auth-box');
const workspaceBox = document.getElementById('workspace-box');
const statusMsg = document.getElementById('statusMsg');
const userBadge = document.getElementById('userBadge');
const atsStatus = document.getElementById('atsStatus');

let currentTabInfo = null;
let cachedAutofill = null;

function setStatus(text) {
  statusMsg.textContent = text;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function renderSession() {
  chrome.storage.local.get(['apiBaseUrl', 'authToken', 'userEmail'], async (res) => {
    if (res.apiBaseUrl) {
      const apiBaseInput = document.getElementById('apiBase');
      if (apiBaseInput) apiBaseInput.value = res.apiBaseUrl;
    }
    if (res.authToken) {
      authBox.style.display = 'none';
      workspaceBox.style.display = 'block';
      userBadge.textContent = `Connected: ${res.userEmail || 'Candidate'}`;
      await inspectCurrentTab();
    } else {
      authBox.style.display = 'block';
      workspaceBox.style.display = 'none';
    }
  });
}

async function inspectCurrentTab() {
  const tab = await getActiveTab();
  if (!tab?.id) {
    atsStatus.textContent = 'No active browser tab detected.';
    return;
  }
  chrome.tabs.sendMessage(tab.id, { type: 'HIRVANTA_INSPECT_PAGE' }, (resp) => {
    if (chrome.runtime.lastError || !resp?.ok) {
      atsStatus.textContent =
        'Open a supported Greenhouse or Lever job application tab to enable ATS autofill.';
      return;
    }
    currentTabInfo = resp;
    atsStatus.textContent = resp.blocked
      ? `Paused: ${resp.blockedReason}`
      : `ATS: ${resp.provider.toUpperCase()} • ${resp.inputCount} form fields • File upload: ${
          resp.hasFileInput ? 'Yes' : 'No'
        }`;
  });
}

document.getElementById('loginBtn').addEventListener('click', async () => {
  const apiBaseUrl = document.getElementById('apiBase').value.trim();
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;

  try {
    const parsedUrl = new URL(apiBaseUrl);
    if (!['localhost', '127.0.0.1'].includes(parsedUrl.hostname) && chrome?.permissions?.request) {
      await chrome.permissions.request({ origins: [`${parsedUrl.origin}/*`] });
    }
  } catch {
    setStatus('Please enter a valid API Base URL.');
    return;
  }

  setStatus('Signing in...');
  chrome.runtime.sendMessage(
    { type: 'HIRVANTA_LOGIN', apiBaseUrl, email, password },
    (resp) => {
      if (!resp?.ok) {
        setStatus(`Sign-in error: ${resp?.error || 'Unknown'}`);
        return;
      }
      setStatus('Signed in securely.');
      renderSession();
    }
  );
});

document.getElementById('logoutBtn').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'HIRVANTA_LOGOUT' }, () => {
    setStatus('Signed out.');
    renderSession();
  });
});

document.getElementById('autofillBtn').addEventListener('click', async () => {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  setStatus('Fetching verified Career Twin profile...');
  chrome.runtime.sendMessage({ type: 'HIRVANTA_FETCH_PROFILE' }, (profResp) => {
    if (!profResp?.ok) {
      setStatus(`Failed to load profile: ${profResp?.error}`);
      return;
    }
    cachedAutofill = profResp.autofill;
    chrome.tabs.sendMessage(
      tab.id,
      { type: 'HIRVANTA_AUTOFILL_PAGE', autofill: cachedAutofill },
      (fillResp) => {
        if (chrome.runtime.lastError || !fillResp?.ok) {
          setStatus(fillResp?.reason || 'Could not autofill current page.');
          return;
        }
        setStatus(
          `Filled: ${fillResp.filledFields.join(', ') || 'None'}. ${fillResp.note}`
        );

        if (cachedAutofill.preferredResumeVersionId && currentTabInfo?.hasFileInput) {
          chrome.runtime.sendMessage(
            {
              type: 'HIRVANTA_FETCH_RESUME_PDF',
              versionId: cachedAutofill.preferredResumeVersionId,
            },
            (pdfResp) => {
              if (pdfResp?.ok) {
                chrome.tabs.sendMessage(
                  tab.id,
                  {
                    type: 'HIRVANTA_ATTACH_RESUME',
                    bytes: pdfResp.bytes,
                    filename: pdfResp.filename,
                  },
                  (attachResp) => {
                    if (chrome.runtime.lastError || !attachResp?.ok) {
                      setStatus(
                        `Autofilled form, but resume attach note: ${attachResp?.reason || 'Attach resume PDF manually.'}`
                      );
                    } else {
                      setStatus(
                        `Filled: ${fillResp.filledFields.join(', ') || 'None'} & attached ${attachResp.filename}.`
                      );
                    }
                  }
                );
              }
            }
          );
        }
      }
    );
  });
});

document.getElementById('syncBtn').addEventListener('click', async () => {
  const tab = await getActiveTab();
  const confInput = document.getElementById('confirmationId');
  const rawConf = confInput?.value?.trim();
  const confirmationId = rawConf || `EXT-${Date.now()}`;
  const provider =
    currentTabInfo?.provider === 'greenhouse' || currentTabInfo?.provider === 'lever'
      ? currentTabInfo.provider
      : 'other';

  setStatus('Syncing confirmation receipt...');
  chrome.runtime.sendMessage(
    {
      type: 'HIRVANTA_SYNC_SUBMISSION',
      payload: {
        jobUrl: tab?.url || 'https://boards.greenhouse.io/unknown',
        jobTitle: tab?.title || 'ATS Application',
        atsProvider: provider,
        confirmationId,
        submittedByUser: true,
      },
    },
    (resp) => {
      if (resp?.ok) {
        if (confInput) confInput.value = '';
        setStatus(`Synced! Receipt hash: ${resp.data.receiptHash}`);
      } else {
        setStatus(`Sync error: ${resp?.error}`);
      }
    }
  );
});

renderSession();
