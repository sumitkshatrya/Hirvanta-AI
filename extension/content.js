(function () {
  if (window.__hirvantaExtensionLoaded) return;
  window.__hirvantaExtensionLoaded = true;

  function detectAtsProvider(url) {
    const lower = (url || '').toLowerCase();
    if (lower.includes('greenhouse.io')) return 'greenhouse';
    if (lower.includes('lever.co')) return 'lever';
    return 'unsupported';
  }

  function detectVerificationChallenge() {
    const html = document.body ? document.body.innerHTML.toLowerCase() : '';
    const hasCaptchaIframe = Boolean(
      document.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"]')
    );
    const hasOtpInput = Boolean(
      document.querySelector('input[autocomplete="one-time-code"], input[name*="otp" i], input[name*="verification_code" i]')
    );
    if (hasCaptchaIframe || html.includes('g-recaptcha') || html.includes('h-captcha')) {
      return { blocked: true, reason: 'CAPTCHA challenge detected — user must solve manually (never bypassed).' };
    }
    if (hasOtpInput) {
      return { blocked: true, reason: 'OTP/MFA prompt detected — user verification required.' };
    }
    return { blocked: false };
  }

  function setInputValue(el, value) {
    if (!el || value === undefined || value === null) return false;
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, String(value));
    } else {
      el.value = String(value);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  function mapAndFillForm(autofill, screeningAnswers = []) {
    const challenge = detectVerificationChallenge();
    if (challenge.blocked) {
      return { ok: false, blocked: true, reason: challenge.reason, filledFields: [] };
    }

    const filledFields = [];
    const provider = detectAtsProvider(window.location.href);

    if (provider === 'greenhouse') {
      const ghMap = [
        ['#first_name, input[name="job_application[first_name]"]', autofill.firstName, 'First Name'],
        ['#last_name, input[name="job_application[last_name]"]', autofill.lastName, 'Last Name'],
        ['#email, input[name="job_application[email]"]', autofill.email, 'Email'],
        ['#phone, input[name="job_application[phone]"]', autofill.phone, 'Phone'],
        ['input[name*="location" i]', autofill.location, 'Location'],
      ];
      for (const [sel, val, label] of ghMap) {
        const el = document.querySelector(sel);
        if (el && val && setInputValue(el, val)) filledFields.push(label);
      }
    } else if (provider === 'lever') {
      const leverMap = [
        ['input[name="name"]', autofill.fullName, 'Full Name'],
        ['input[name="email"]', autofill.email, 'Email'],
        ['input[name="phone"]', autofill.phone, 'Phone'],
        ['input[name="org"]', autofill.headline, 'Current Role'],
        ['input[name*="location" i]', autofill.location, 'Location'],
      ];
      for (const [sel, val, label] of leverMap) {
        const el = document.querySelector(sel);
        if (el && val && setInputValue(el, val)) filledFields.push(label);
      }
    }

    // Fill matching cover letter / summary textareas (never clicks final submit)
    const coverEl = document.querySelector(
      'textarea[name*="cover" i], textarea[name="comments"], textarea#cover_letter_text'
    );
    if (coverEl && autofill.defaultSummary) {
      setInputValue(coverEl, autofill.defaultSummary);
      filledFields.push('Cover Summary');
    }

    // Fill screening answers matched by question label text
    if (Array.isArray(screeningAnswers) && screeningAnswers.length > 0) {
      const labels = Array.from(document.querySelectorAll('label'));
      for (const item of screeningAnswers) {
        const qLower = (item.question || '').toLowerCase();
        if (!qLower || !item.answer) continue;
        const matchLabel = labels.find((lbl) => lbl.textContent.toLowerCase().includes(qLower.slice(0, 24)));
        if (matchLabel) {
          const input =
            (matchLabel.htmlFor && document.getElementById(matchLabel.htmlFor)) ||
            matchLabel.querySelector('input, textarea');
          if (input && setInputValue(input, item.answer)) {
            filledFields.push(`Screening: ${item.question.slice(0, 30)}`);
          }
        }
      }
    }

    return {
      ok: true,
      provider,
      filledFields,
      note: 'Fields autofilled for your preview. Please review and click Submit manually.',
    };
  }

  function attachResumeBytes(bytes, filename) {
    const fileInput = document.querySelector('input[type="file"]');
    if (!fileInput || !Array.isArray(bytes)) {
      return { ok: false, reason: 'No resume file upload input found on page.' };
    }
    const u8 = new Uint8Array(bytes);
    const file = new File([u8], filename || 'tailored-resume.pdf', { type: 'application/pdf' });
    const dt = new DataTransfer();
    dt.items.add(file);
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, filename: file.name };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return false;
    if (msg.type === 'HIRVANTA_INSPECT_PAGE') {
      const provider = detectAtsProvider(window.location.href);
      const challenge = detectVerificationChallenge();
      const hasFileInput = Boolean(document.querySelector('input[type="file"]'));
      const inputCount = document.querySelectorAll('form input, form textarea, form select').length;
      sendResponse({
        ok: true,
        provider,
        url: window.location.href,
        title: document.title,
        hasFileInput,
        inputCount,
        blocked: challenge.blocked,
        blockedReason: challenge.reason,
      });
      return true;
    }
    if (msg.type === 'HIRVANTA_AUTOFILL_PAGE') {
      const result = mapAndFillForm(msg.autofill || {}, msg.screeningAnswers || []);
      sendResponse(result);
      return true;
    }
    if (msg.type === 'HIRVANTA_ATTACH_RESUME') {
      const result = attachResumeBytes(msg.bytes, msg.filename);
      sendResponse(result);
      return true;
    }
    return false;
  });
})();
