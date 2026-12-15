# Hirvanta AI — Chrome Extension (Manifest V3)

This Manifest V3 extension empowers candidates with **user-controlled** ATS form autofill, verified resume PDF attachment, in-page preview, and submission receipt synchronization without ever automating final clicks silently or bypassing CAPTCHA/MFA/anti-bot checks.

## Supported ATS Workflows
- **Permitted out-of-the-box:** Greenhouse (`boards.greenhouse.io`, `job-boards.greenhouse.io`) and Lever (`jobs.lever.co`).
- **Compliance Notice:** LinkedIn, Indeed, and Naukri integrations remain subject to provider authorization and terms of service. The extension never scrapes restricted portals or clicks past CAPTCHA/OTP challenges.

## Architecture
- `manifest.json`: MV3 permissions (`storage`, `activeTab`, `scripting`) and restricted ATS host permissions.
- `background.js`: Service worker authenticating via `/api/auth/login`, fetching verified autofill payloads from `/api/applications/extension/autofill-profile`, downloading PDFs from `/api/profile/resume-versions/:id/export`, and posting confirmed user submissions to `/api/applications/extension/sync`.
- `content.js`: Detects ATS form fields, checks for CAPTCHA/OTP guards first (halting immediately if found), populates verified fields & file input for user preview, and never auto-submits.
- `popup.html` / `popup.js`: Candidate authentication and action UI.

## Local Installation (Developer Mode)
1. Start the Hirvanta AI backend on `http://localhost:5000`.
2. Open `chrome://extensions` in Chrome and enable **Developer mode**.
3. Click **Load unpacked** and select this `extension/` folder.
4. Open a Greenhouse or Lever application page, sign in via the popup, and click **Autofill & Preview Form**.
