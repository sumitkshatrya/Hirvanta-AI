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
      currentTabInfo = null;
      atsStatus.textContent =
        'Open a supported Greenhouse or Lever job application tab to enable ATS autofill.';
      return;
    }
    currentTabInfo = resp;
    atsStatus.textContent = resp.blocked
      ? `Paused: ${resp.blockedReason}`
      : `ATS: ${resp.provider.toUpperCase()} • ${resp.inputCount} form fields • Resume upload: ${
          resp.hasFileInput ? 'Yes' : 'No'
        }`;
  });
}

document.getElementById('loginBtn').addEventListener('click', async () => {
  const apiBaseUrl = document.getElementById('apiBase').value.trim();
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;

  if (!email || !password) {
    setStatus('Please enter both your email and password.');
    return;
  }

  try {
    const parsedUrl = new URL(apiBaseUrl);
    if (!['localhost', '127.0.0.1'].includes(parsedUrl.hostname) && chrome?.permissions?.request) {
      const granted = await chrome.permissions.request({ origins: [`${parsedUrl.origin}/*`] });
      if (!granted) {
        setStatus(`Permission denied for ${parsedUrl.origin}.`);
        return;
      }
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
      setStatus(`Failed to load profile: ${profResp?.error || 'Unknown error'}`);
      if (/session expired/i.test(profResp?.error || '')) renderSession();
      return;
    }
    cachedAutofill = profResp.autofill;
    chrome.tabs.sendMessage(
      tab.id,
      { type: 'HIRVANTA_AUTOFILL_PAGE', autofill: cachedAutofill },
      (fillResp) => {
        if (chrome.runtime.lastError) {
          setStatus('This tab does not have the Hirvanta ATS helper loaded (open a Greenhouse/Lever page and refresh).');
          return;
        }
        if (!fillResp?.ok) {
          setStatus(fillResp?.reason || 'Could not autofill current page.');
          return;
        }
        const filledSummary = `Filled: ${fillResp.filledFields.join(', ') || 'None'}.`;
        setStatus(`${filledSummary} ${fillResp.note}`);

        if (cachedAutofill.preferredResumeVersionId && currentTabInfo?.hasFileInput) {
          chrome.runtime.sendMessage(
            {
              type: 'HIRVANTA_FETCH_RESUME_PDF',
              versionId: cachedAutofill.preferredResumeVersionId,
            },
            (pdfResp) => {
              if (!pdfResp?.ok) {
                setStatus(
                  `${filledSummary} Resume PDF attach failed: ${pdfResp?.error || 'Attach manually.'}`
                );
                if (/session expired/i.test(pdfResp?.error || '')) renderSession();
                return;
              }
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
                      `${filledSummary} Resume attach note: ${attachResp?.reason || 'Attach resume PDF manually.'}`
                    );
                  } else {
                    setStatus(`${filledSummary} Attached ${attachResp.filename}.`);
                  }
                }
              );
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
  const confirmationId = confInput?.value?.trim();
  if (!confirmationId) {
    setStatus('Please enter the employer confirmation reference after submitting manually.');
    return;
  }
  const jobUrl = tab?.url || '';
  if (!/^https?:\/\//i.test(jobUrl)) {
    setStatus('Open the submitted job application page (http/https) before syncing.');
    return;
  }
  const provider =
    currentTabInfo?.provider === 'greenhouse' || currentTabInfo?.provider === 'lever'
      ? currentTabInfo.provider
      : 'other';

  setStatus('Syncing confirmation receipt...');
  chrome.runtime.sendMessage(
    {
      type: 'HIRVANTA_SYNC_SUBMISSION',
      payload: {
        jobUrl,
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
        setStatus(`Sync error: ${resp?.error || 'Unknown error'}`);
        if (/session expired/i.test(resp?.error || '')) renderSession();
      }
    }
  );
});

renderSession();
