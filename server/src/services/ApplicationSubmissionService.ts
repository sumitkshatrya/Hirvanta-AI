import { randomUUID } from 'node:crypto';
import { ApprovedSnapshot } from '../models/ApprovedSnapshot';
import { inputVersion, reserveAttempt } from './submissionPolicy';
import { assessJobRisk } from './jobRiskScreening';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile, execFileSync } from 'child_process';
import { promisify } from 'util';
import axios from 'axios';
import mongoose from 'mongoose';
import { chromium, Browser, Page } from 'playwright';
import { Application, IApplicationDocument } from '../models/Application';
import { Job, IJobDocument } from '../models/Job';
import { CandidateProfile, ICandidateProfileDocument } from '../models/CandidateProfile';
import { Resume } from '../models/Resume';
import { ResumeVersion } from '../models/ResumeVersion';
import { ResumeIntelligenceService } from './ResumeIntelligenceService';
import { ConnectorConfiguration } from '../models/ConnectorConfiguration';
import { AutomationSettings } from '../models/AutomationSettings';
import { JobVerification } from '../models/JobVerification';
import { User } from '../models/User';
import { PLAN_CATALOG } from './BillingService';
import { config } from '../config';
import { decrypt, hashString } from '../utils/crypto';
import { validateSafeExternalUrl } from '../utils/network';
import { logger } from '../utils/logger';
import { IExecutionLogEntry, SubmissionMethod, type ApplicationStatus } from '@hirvanta/shared';

export interface SubmissionReceipt {
  success: boolean;
  confirmationId?: string;
  submittedAt?: Date;
  details?: string;
  screenshotUrl?: string;
  httpStatus?: number;
  verified?: boolean;
  evidenceType?: 'api_receipt' | 'dom_confirmation' | 'json_response' | 'manual_receipt';
  failureReason?: string;
  requiresManualHandoff?: boolean;
  handoffReason?: string;
  handoffInstructions?: string;
  uncertainOutcome?: boolean;
  logs: IExecutionLogEntry[];
}

export interface SubmissionOptions {
  dryRun?: boolean;
  resumeFilePath?: string;
  forceRetry?: boolean;
  idempotencyKey?: string;
  skipAvailabilityCheck?: boolean;
}

export interface ISubmissionAdapter {
  readonly name: string;
  submit(
    application: IApplicationDocument,
    job: IJobDocument,
    profile: ICandidateProfileDocument,
    options?: SubmissionOptions
  ): Promise<SubmissionReceipt>;
}

function logEntry(
  level: 'info' | 'warn' | 'error',
  step: string,
  message: string
): IExecutionLogEntry {
  return { timestamp: new Date().toISOString(), level, step, message };
}

const execFileAsync = promisify(execFile);
let pendingChromiumInstall: Promise<boolean> | null = null;

function findBinaryInDir(rootDir: string, targets: string[], maxDepth = 3): string | undefined {
  if (!fs.existsSync(rootDir)) return undefined;
  const walk = (dir: string, depth: number): string | undefined => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return undefined;
    }
    for (const entry of entries) {
      if (entry.isFile() && targets.includes(entry.name)) {
        return path.join(dir, entry.name);
      }
    }
    if (depth >= maxDepth) return undefined;
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const found = walk(path.join(dir, entry.name), depth + 1);
        if (found) return found;
      }
    }
    return undefined;
  };
  return walk(rootDir, 0);
}

function getCandidateBrowserExecutables(): string[] {
  const candidates: string[] = [];
  const pushIfValid = (p?: string | null) => {
    if (p && p.trim() && fs.existsSync(p.trim()) && !candidates.includes(p.trim())) {
      candidates.push(p.trim());
    }
  };

  // 1. Explicit configuration & container environment overrides
  pushIfValid(config.playwright.executablePath);
  pushIfValid(process.env.CHROME_BIN);
  pushIfValid(process.env.CHROMIUM_PATH);
  pushIfValid(process.env.PUPPETEER_EXECUTABLE_PATH);
  pushIfValid(process.env.GOOGLE_CHROME_SHIM);

  // 2. Playwright bundled chromium default location
  try {
    pushIfValid(chromium.executablePath());
  } catch {
    // Ignore when no bundled binary exists yet
  }

  // 3. Common OS installation locations
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    [
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(localApp, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      path.join(localApp, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      path.join(localApp, 'Chromium', 'Application', 'chrome.exe'),
    ].forEach(pushIfValid);
  } else if (process.platform === 'darwin') {
    [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    ].forEach(pushIfValid);
  } else {
    [
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/local/bin/chromium',
      '/snap/bin/chromium',
      '/opt/google/chrome/chrome',
    ].forEach(pushIfValid);
  }

  // 4. Playwright cache directories (including Render local workspace cache)
  const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const cacheDirs = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.resolve(process.cwd(), '.playwright-browsers'),
    path.resolve(__dirname, '../../../.playwright-browsers'),
    process.platform === 'win32'
      ? path.join(localApp, 'ms-playwright')
      : path.join(os.homedir(), '.cache', 'ms-playwright'),
    '/ms-playwright',
  ].filter((d): d is string => Boolean(d && d !== '0'));

  const binaryNames =
    process.platform === 'win32'
      ? ['chrome.exe', 'chrome-headless-shell.exe']
      : ['chrome', 'chrome-headless-shell', 'headless_shell'];
  for (const cacheDir of cacheDirs) {
    pushIfValid(findBinaryInDir(cacheDir, binaryNames, 3));
  }

  // 5. PATH binary discovery
  const lookupCmd = process.platform === 'win32' ? 'where.exe' : 'which';
  const lookupBins =
    process.platform === 'win32'
      ? ['chrome.exe', 'msedge.exe']
      : ['google-chrome', 'chromium', 'chromium-browser', 'msedge'];
  for (const bin of lookupBins) {
    try {
      const out = execFileSync(lookupCmd, [bin], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] });
      const firstLine = out.split(/\r?\n/).find((l) => Boolean(l.trim()));
      pushIfValid(firstLine);
    } catch {
      // Binary not on PATH
    }
  }

  return candidates;
}

async function ensurePlaywrightChromiumInstalled(): Promise<boolean> {
  if (process.env.PLAYWRIGHT_AUTO_INSTALL === 'false' || process.env.NODE_ENV === 'test') {
    return false;
  }
  if (!pendingChromiumInstall) {
    pendingChromiumInstall = (async () => {
      try {
        const cliPath = path.join(path.dirname(require.resolve('playwright/package.json')), 'cli.js');
        logger.info('Attempting one-time automatic Playwright Chromium browser installation...');
        await execFileAsync(process.execPath, [cliPath, 'install', 'chromium'], {
          timeout: 120000,
          env: process.env,
        });
        return true;
      } catch (err: any) {
        logger.warn(`Automatic Playwright Chromium install failed: ${err?.message || err}`);
        return false;
      } finally {
        pendingChromiumInstall = null;
      }
    })();
  }
  return pendingChromiumInstall;
}

/**
 * Launches Playwright Chromium using configured path, bundled Chromium, OS Chrome/Edge/Chromium, or auto-install fallback.
 */
export async function launchAutomationBrowser(): Promise<Browser> {
  const launchArgs = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
  ];

  const attempts: string[] = [];

  for (const executablePath of getCandidateBrowserExecutables()) {
    try {
      return await chromium.launch({
        headless: config.playwright.headless,
        executablePath,
        args: launchArgs,
      });
    } catch (err: any) {
      attempts.push(`${executablePath}: ${err?.message || 'launch failed'}`);
    }
  }

  // Fallback to Playwright named channels on host OS
  for (const channel of ['chrome', 'msedge', 'chromium'] as const) {
    try {
      return await chromium.launch({
        headless: config.playwright.headless,
        channel,
        args: launchArgs,
      });
    } catch (err: any) {
      attempts.push(`channel:${channel}: ${err?.message || 'unavailable'}`);
    }
  }

  // One-time auto-install fallback when no browser binary exists yet
  const installed = await ensurePlaywrightChromiumInstalled();
  if (installed) {
    for (const executablePath of getCandidateBrowserExecutables()) {
      try {
        return await chromium.launch({
          headless: config.playwright.headless,
          executablePath,
          args: launchArgs,
        });
      } catch (err: any) {
        attempts.push(`${executablePath} (post-install): ${err?.message || 'launch failed'}`);
      }
    }
  }

  throw new Error(
    `No Chromium/Chrome/Edge browser executable found for Playwright. Run \`npx playwright install chromium\` or set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH.${attempts.length > 0 ? ` (${attempts.slice(0, 3).join(' | ')})` : ''}`
  );
}

/**
 * Ensures a real PDF resume file exists on disk for file-upload inputs.
 */
async function ensureResumePdfPath(
  application: IApplicationDocument,
  profile: ICandidateProfileDocument,
  overridePath?: string
): Promise<string | undefined> {
  if (overridePath && fs.existsSync(overridePath)) {
    return overridePath;
  }

  if (application.tailoredResumeId) {
    const version = await ResumeVersion.findById(application.tailoredResumeId);
    if (version?.formattedPdfStorageKey && fs.existsSync(version.formattedPdfStorageKey)) {
      return version.formattedPdfStorageKey;
    }
    if (version) {
      const resumeService = new ResumeIntelligenceService();
      const { pdfPath } = await resumeService.generateResumeFiles(version, {
        fullName: profile.fullName,
        email: profile.email,
        phone: profile.phone,
        location: profile.currentLocation,
        workHistory: profile.workHistory,
        education: profile.education,
        projects: profile.projects,
      });
      version.formattedPdfStorageKey = pdfPath;
      await version.save();
      return pdfPath;
    }
  }

  const baseResume = await Resume.findOne({ userId: profile.userId, isPrimary: true });
  if (baseResume) {
    const resumeService = new ResumeIntelligenceService();
    const version = await resumeService.tailorResumeForJob(
      profile.userId.toString(),
      baseResume,
      'Application Resume',
      '',
      application.jobId.toString()
    );
    return version.formattedPdfStorageKey;
  }

  return undefined;
}

/**
 * Detects CAPTCHA, anti-bot challenges, or login walls on a loaded page.
 */
async function detectPageBlockers(page: Page): Promise<{ blocked: boolean; reason?: string }> {
  const url = page.url().toLowerCase();
  const content = (await page.content()).toLowerCase();

  if (
    content.includes('g-recaptcha') ||
    content.includes('hcaptcha') ||
    content.includes('cf-turnstile') ||
    content.includes('challenges.cloudflare.com') ||
    content.includes('verify you are human') ||
    content.includes('i am not a robot')
  ) {
    return {
      blocked: true,
      reason: 'CAPTCHA or anti-bot challenge detected on the application page.',
    };
  }

  if (
    (url.includes('/login') || url.includes('/signin') || url.includes('auth')) &&
    (await page.locator('input[type="password"]').count()) > 0
  ) {
    return {
      blocked: true,
      reason: 'Employer portal requires account login or MFA authentication.',
    };
  }

  return { blocked: false };
}

/**
 * Discovers, maps, and fills application form fields strictly from verified candidate facts.
 */
export async function fillVerifiedApplicationForm(
  page: Page,
  profile: ICandidateProfileDocument,
  application: IApplicationDocument,
  resumePdfPath?: string
): Promise<{
  filledFields: string[];
  unansweredRequiredFields: string[];
  resumeUploaded: boolean;
}> {
  const nameParts = (profile.fullName || '').trim().split(/\s+/);
  const firstName = nameParts[0] || '';
  const lastName = nameParts.slice(1).join(' ') || nameParts[0] || '';

  const fieldMappings: Array<{ pattern: RegExp; value: string; label: string }> = [
    { pattern: /first[\s_-]*name|given[\s_-]*name|fname/i, value: firstName, label: 'firstName' },
    { pattern: /last[\s_-]*name|family[\s_-]*name|surname|lname/i, value: lastName, label: 'lastName' },
    { pattern: /full[\s_-]*name|^name$/i, value: profile.fullName || '', label: 'fullName' },
    { pattern: /e-?mail/i, value: profile.email || '', label: 'email' },
    { pattern: /phone|mobile|tel/i, value: profile.phone || '', label: 'phone' },
    { pattern: /location|city|address/i, value: profile.currentLocation || '', label: 'location' },
    { pattern: /country/i, value: profile.country || '', label: 'country' },
    { pattern: /cover[\s_-]*letter|why.*join|additional[\s_-]*info|summary/i, value: application.coverLetter || '', label: 'coverLetter' },
    { pattern: /years?.*experience|yoe/i, value: String(profile.yearsOfExperience ?? ''), label: 'yearsOfExperience' },
    { pattern: /notice[\s_-]*period|availability|start[\s_-]*date/i, value: profile.preferences?.noticePeriodDays == null ? '' : profile.preferences.noticePeriodDays + ' days', label: 'noticePeriod' },
    { pattern: /salary|compensation|expectation/i, value: profile.preferences?.minSalary ? `${profile.preferences.currency || 'USD'} ${profile.preferences.minSalary}` : '', label: 'salary' },
    {
      pattern: /linkedin/i,
      value: profile.projects?.find((p) => p.liveUrl?.includes('linkedin'))?.liveUrl || '',
      label: 'linkedin',
    },
    {
      pattern: /github/i,
      value: profile.projects?.find((p) => p.repoUrl?.includes('github'))?.repoUrl || '',
      label: 'github',
    },
  ];

  const filledFields: string[] = [];
  const unansweredRequiredFields: string[] = [];
  let resumeUploaded = false;

  // 1. Handle file upload inputs (Resume / CV)
  const fileInputs = page.locator('input[type="file"]');
  const fileCount = await fileInputs.count();
  for (let i = 0; i < fileCount; i++) {
    const input = fileInputs.nth(i);
    const meta = await input.evaluate((el) => {
      const id = el.getAttribute('id') || '';
      const name = el.getAttribute('name') || '';
      const aria = el.getAttribute('aria-label') || '';
      const labelEl = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
      return `${id} ${name} ${aria} ${labelEl?.textContent || ''}`.toLowerCase();
    });

    if ((!meta || /resume|cv|document|file/i.test(meta)) && resumePdfPath && fs.existsSync(resumePdfPath)) {
      await input.setInputFiles(resumePdfPath);
      resumeUploaded = true;
      filledFields.push('resumeFile');
      break;
    }
  }

  // 2. Inspect text, email, tel, number, url, and textarea fields
  const textInputs = page.locator(
    'input:not([type="hidden"]):not([type="file"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]), textarea'
  );
  const count = await textInputs.count();

  for (let i = 0; i < count; i++) {
    const el = textInputs.nth(i);
    if (!(await el.isVisible())) continue;

    const info = await el.evaluate((node) => {
      const id = node.getAttribute('id') || '';
      const name = node.getAttribute('name') || '';
      const placeholder = node.getAttribute('placeholder') || '';
      const aria = node.getAttribute('aria-label') || '';
      const required = node.hasAttribute('required') || node.getAttribute('aria-required') === 'true';
      const type = node.getAttribute('type') || node.tagName.toLowerCase();
      const labelEl = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : node.closest('label');
      const labelText = labelEl?.textContent?.trim() || '';
      const currentValue = (node as HTMLInputElement | HTMLTextAreaElement).value || '';
      return { id, name, placeholder, aria, required, type, labelText, currentValue };
    });

    if (info.currentValue.trim().length > 0) continue; // Already populated

    const descriptor = `${info.labelText} ${info.name} ${info.id} ${info.placeholder} ${info.aria}`.trim();
    let matchedValue = '';
    let matchedLabel = '';

    for (const mapping of fieldMappings) {
      if (mapping.pattern.test(descriptor) && mapping.value) {
        matchedValue = mapping.value;
        matchedLabel = mapping.label;
        break;
      }
    }

    // Check application screening answers if no direct profile field matched
    if (!matchedValue && application.answers?.length) {
      const ans = application.answers.find((a) =>
        descriptor.toLowerCase().includes(a.question.toLowerCase().slice(0, 20))
      );
      if (ans?.answer && ans.confidence > 0 && ans.answer !== 'Review required') {
        matchedValue = ans.answer;
        matchedLabel = 'screeningAnswer';
      }
    }

    if (matchedValue) {
      await el.fill(matchedValue);
      filledFields.push(matchedLabel || info.name || info.id || `field_${i}`);
    } else if (info.required) {
      unansweredRequiredFields.push(descriptor || `required_field_${i}`);
    }
  }

  // 3. Check required select elements that have empty default value
  const selects = page.locator('select');
  const selectCount = await selects.count();
  for (let i = 0; i < selectCount; i++) {
    const sel = selects.nth(i);
    if (!(await sel.isVisible())) continue;
    const sInfo = await sel.evaluate((node) => {
      const select = node as HTMLSelectElement;
      const id = select.getAttribute('id') || '';
      const name = select.getAttribute('name') || '';
      const required = select.hasAttribute('required') || select.getAttribute('aria-required') === 'true';
      const labelEl = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : select.closest('label');
      const labelText = labelEl?.textContent?.trim() || '';
      const options = Array.from(select.options).map((o) => ({ value: o.value, text: o.text.trim() }));
      return { id, name, required, labelText, value: select.value, options };
    });

    if (sInfo.value) continue;
    if (sInfo.required && !sInfo.value) {
      unansweredRequiredFields.push(sInfo.labelText || sInfo.name || `select_${i}`);
    }
  }

  return { filledFields, unansweredRequiredFields, resumeUploaded };
}

/**
 * Real Playwright Browser Automation Adapter with Anti-Bot, Mandatory Field, & Confirmation Safeguards
 */
export class PlaywrightBrowserAdapter implements ISubmissionAdapter {
  public readonly name = 'playwright_browser';

  async submit(
    application: IApplicationDocument,
    job: IJobDocument,
    profile: ICandidateProfileDocument,
    options: SubmissionOptions = {}
  ): Promise<SubmissionReceipt> {
    const logs: IExecutionLogEntry[] = [
      logEntry('info', 'adapter_init', `Initializing Playwright browser submission for ${job.applicationUrl}`),
    ];

    const url = (job.applicationUrl || '').toLowerCase();
    const restrictedDomains = [
      'linkedin.com',
      'indeed.com',
      'glassdoor.com',
      'workday.com',
      'myworkdayjobs.com',
      'naukri.com',
      'internshala.com',
      'workindia.in',
      'instahyre.com',
      'wellfound.com',
    ];

    const urlCheck = await validateSafeExternalUrl(job.applicationUrl, {
      allowLoopbackInTest: true,
      resolveDns: true,
    });
    if (!urlCheck.safe) {
      const reason = urlCheck.reason || 'Unsafe or restricted application URL blocked.';
      logs.push(logEntry('error', 'ssrf_guard', reason));
      return {
        success: false,
        failureReason: reason,
        logs,
      };
    }

    const hostname = urlCheck.parsed?.hostname.toLowerCase() || '';
    if (restrictedDomains.some((d) => hostname === d || hostname.endsWith(`.${d}`))) {
      const reason = `Domain (${hostname}) enforces strict anti-bot/authenticated session controls. Automated submission is prohibited to protect candidate account.`;
      logs.push(logEntry('warn', 'policy_guard', reason));
      return {
        success: false,
        requiresManualHandoff: true,
        handoffReason: reason,
        handoffInstructions: `Open ${job.applicationUrl} directly in your signed-in browser, attach your tailored resume, and mark completed once submitted.`,
        failureReason: 'Platform anti-bot / authentication policy requires manual handoff.',
        logs,
      };
    }

    const resumePdfPath = await ensureResumePdfPath(application, profile, options.resumeFilePath);
    if (resumePdfPath) {
      logs.push(logEntry('info', 'resume_ready', `Prepared tailored PDF resume at ${path.basename(resumePdfPath)}`));
    }

    let browser: Browser | null = null;
    let submissionStarted = false;
    try {
      browser = await launchAutomationBrowser();
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      });
      const page = await context.newPage();

      // Track POST responses from application form submissions (ignore third-party analytics beacons)
      let lastPostStatus: number | undefined;
      let lastPostBody = '';
      const targetOrigin = (() => {
        try {
          return new URL(job.applicationUrl).origin.toLowerCase();
        } catch {
          return '';
        }
      })();
      page.on('response', async (res) => {
        if (submissionStarted && res.request().method() === 'POST' && res.status() >= 200 && res.status() < 500) {
          const resUrl = res.url().toLowerCase();
          const isAnalytics =
            /google-analytics|googletagmanager|doubleclick|segment\.io|sentry\.io|mixpanel|amplitude|hotjar|facebook\.com\/tr/i.test(
              resUrl
            );
          if (isAnalytics) return;
          if (!targetOrigin || new URL(res.url()).origin.toLowerCase() !== targetOrigin) {
            return;
          }
          lastPostStatus = res.status();
          try {
            const ct = res.headers()['content-type'] || '';
            if (ct.includes('json') || ct.includes('text')) {
              lastPostBody = (await res.text()).slice(0, 1000);
            }
          } catch {
            // Ignore unreadable response body
          }
        }
      });

      logs.push(logEntry('info', 'navigate', `Navigating to ${job.applicationUrl}`));
      const navResponse = await page.goto(job.applicationUrl, {
        waitUntil: 'domcontentloaded',
        timeout: config.playwright.timeoutMs,
      });

      const httpStatus = navResponse?.status();
      if (httpStatus && (httpStatus === 404 || httpStatus === 410)) {
        const reason = `Job application URL returned HTTP ${httpStatus} (listing expired or removed).`;
        logs.push(logEntry('error', 'http_check', reason));
        return {
          success: false,
          httpStatus,
          failureReason: reason,
          logs,
        };
      }

      // Check for CAPTCHA / login wall
      const blocker = await detectPageBlockers(page);
      if (blocker.blocked) {
        logs.push(logEntry('warn', 'blocker_detected', blocker.reason || 'Blocked by security control'));
        return {
          success: false,
          requiresManualHandoff: true,
          handoffReason: blocker.reason,
          handoffInstructions: `Complete the verification/login challenge at ${job.applicationUrl} manually.`,
          failureReason: blocker.reason,
          logs,
        };
      }

      // Fill verified form fields
      const fillResult = await fillVerifiedApplicationForm(page, profile, application, resumePdfPath);
      logs.push(
        logEntry(
          'info',
          'form_mapping',
          `Mapped fields: [${fillResult.filledFields.join(', ') || 'none'}], resumeUploaded=${fillResult.resumeUploaded}`
        )
      );

      if (fillResult.unansweredRequiredFields.length > 0) {
        const reason = `Missing verified candidate facts for mandatory fields: ${fillResult.unansweredRequiredFields.slice(0, 5).join(', ')}`;
        logs.push(logEntry('warn', 'validation_blocked', reason));
        return {
          success: false,
          requiresManualHandoff: true,
          handoffReason: reason,
          handoffInstructions:
            'Review the unanswered required questions on the employer form and submit manually or update your verified profile.',
          failureReason: reason,
          logs,
        };
      }

      if (fillResult.filledFields.length === 0) {
        const reason = 'No fillable standard application form inputs detected on page (possible multi-step external portal).';
        logs.push(logEntry('warn', 'form_discovery', reason));
        return {
          success: false,
          requiresManualHandoff: true,
          handoffReason: reason,
          handoffInstructions: `Open ${job.applicationUrl} directly to complete the application.`,
          failureReason: reason,
          logs,
        };
      }

      if (options.dryRun) {
        logs.push(logEntry('info', 'dry_run', 'Dry run mode active: form filled & validated without clicking submit.'));
        return {
          success: false,
          requiresManualHandoff: false,
          failureReason: 'Dry-run validation completed (submission skipped by dryRun flag).',
          logs,
        };
      }

      // Locate submit button
      const submitBtn = page
        .locator(
          'button[type="submit"], input[type="submit"], button:has-text("Submit Application"), button:has-text("Submit"), button:has-text("Apply")'
        )
        .first();

      if ((await submitBtn.count()) === 0) {
        const reason = 'Could not locate a submit button on the application form.';
        logs.push(logEntry('warn', 'submit_lookup', reason));
        return {
          success: false,
          requiresManualHandoff: true,
          handoffReason: reason,
          failureReason: reason,
          logs,
        };
      }

      submissionStarted = true;
      logs.push(logEntry('info', 'submit_click', 'Submitting verified application form...'));
      await Promise.all([
        page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {}),
        submitBtn.click(),
      ]);

      // Allow DOM / XHR confirmation state to settle
      await page.waitForTimeout(800);

      // Re-check for CAPTCHA triggered on submit
      const postSubmitBlocker = await detectPageBlockers(page);
      if (postSubmitBlocker.blocked) {
        logs.push(logEntry('warn', 'post_submit_blocker', postSubmitBlocker.reason || 'CAPTCHA triggered on submit'));
        return {
          success: false,
          requiresManualHandoff: true,
          uncertainOutcome: true,
          handoffReason: postSubmitBlocker.reason,
          failureReason: postSubmitBlocker.reason,
          logs,
        };
      }

      // Verify genuine submission confirmation
      let realConfirmationId: string | undefined;
      let hasJsonSuccess = false;
      let rejected = lastPostStatus !== undefined && lastPostStatus >= 400;
      try {
        const body = JSON.parse(lastPostBody);
        rejected ||= body?.success === false || body?.ok === false || Boolean(body?.error);
        if (!rejected && lastPostStatus && lastPostStatus >= 200 && lastPostStatus < 300) {
          const id = body?.confirmationId || body?.applicationId || body?.reference;
          if (typeof id === 'string' || typeof id === 'number') realConfirmationId = String(id);
          hasJsonSuccess = Boolean(realConfirmationId?.trim());
        }
      } catch {
        // HTML confirmations are verified against the rendered page below.
      }

      if (!rejected && hasJsonSuccess && realConfirmationId) {
        // Save screenshot evidence
        const screenshotDir = path.resolve(config.storage.uploadDir, 'screenshots');
        fs.mkdirSync(screenshotDir, { recursive: true });
        const screenshotPath = path.join(screenshotDir, `app-${application._id.toString()}.png`);
        await page.screenshot({ path: screenshotPath, fullPage: false }).catch(() => {});

        logs.push(logEntry('info', 'verified_confirmation', 'Employer confirmation verified.'));

        return {
          success: true,
          confirmationId: realConfirmationId,
          submittedAt: new Date(),
          httpStatus: lastPostStatus,
          verified: true,
          evidenceType: 'json_response',
          screenshotUrl: screenshotPath,
          details: `Verified employer submission confirmation at ${page.url()}.`,
          logs,
        };
      }

      // Uncertain outcome — DO NOT assume success or auto-retry blindly
      const uncertainReason =
        'Submission click executed but employer confirmation signal could not be verified. Marked for manual handoff to prevent duplicate submissions.';
      logs.push(logEntry('warn', 'uncertain_outcome', uncertainReason));
      return {
        success: false,
        uncertainOutcome: true,
        requiresManualHandoff: true,
        handoffReason: uncertainReason,
        handoffInstructions: `Check your email inbox or visit ${job.applicationUrl} to verify if the submission went through.`,
        failureReason: uncertainReason,
        logs,
      };
    } catch (err: any) {
      logs.push(logEntry('error', 'browser_error', err.message));
      return {
        success: false,
        requiresManualHandoff: true,
        uncertainOutcome: submissionStarted,
        handoffReason: `Playwright automation error: ${err.message}`,
        failureReason: `Playwright submission error: ${err.message}`,
        logs,
      };
    } finally {
      if (browser) {
        await browser.close().catch(() => {});
      }
    }
  }
}

function unconfirmedApiSubmission(provider: string, logs: IExecutionLogEntry[], status?: number): SubmissionReceipt {
  const reason = provider + ' did not confirm receipt. Check the employer portal before retrying.';
  logs.push(logEntry('warn', 'unconfirmed_api_submission', reason));
  return {
    success: false, verified: false, requiresManualHandoff: true, uncertainOutcome: true,
    httpStatus: status, handoffReason: reason, failureReason: reason, logs,
  };
}

/**
 * Greenhouse Submission Adapter:
 * Uses official Greenhouse Job Board API when board API credentials are configured,
 * otherwise executes real Playwright form inspection/submission on Greenhouse hosted board.
 */
export class GreenhouseSubmissionAdapter implements ISubmissionAdapter {
  public readonly name = 'greenhouse_api';
  private browserAdapter = new PlaywrightBrowserAdapter();

  async submit(
    application: IApplicationDocument,
    job: IJobDocument,
    profile: ICandidateProfileDocument,
    options: SubmissionOptions = {}
  ): Promise<SubmissionReceipt> {
    const logs: IExecutionLogEntry[] = [
      logEntry('info', 'greenhouse_init', `Preparing Greenhouse submission for ${job.company} (${job.sourceId})`),
    ];

    const connector = await ConnectorConfiguration.findOne({ source: 'greenhouse' }).catch(() => null);
    let apiKey = process.env.GREENHOUSE_JOB_BOARD_API_KEY;
    if (connector?.apiKeyEncrypted) {
      try {
        apiKey = decrypt(connector.apiKeyEncrypted);
      } catch (err: any) {
        logs.push(logEntry('warn', 'greenhouse_key_decrypt', `Could not decrypt stored Greenhouse API key: ${err.message}`));
      }
    }

    // Official Greenhouse Job Board API submission (only when a real board API key is configured)
    if (apiKey && job.rawData?.boardToken && !options.dryRun) {
      try {
        const nameParts = (profile.fullName || '').trim().split(/\s+/);
        const firstName = nameParts[0] || '';
        const lastName = nameParts.slice(1).join(' ') || nameParts[0] || '';
        const endpoint = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(job.rawData.boardToken)}/jobs/${encodeURIComponent(job.sourceId)}`;

        const form = new FormData();
        form.append('first_name', firstName);
        form.append('last_name', lastName);
        form.append('email', profile.email);
        if (profile.phone) form.append('phone', profile.phone);
        if (application.coverLetter) form.append('cover_letter_text', application.coverLetter);

        const resumePdfPath = await ensureResumePdfPath(application, profile, options.resumeFilePath);
        if (resumePdfPath && fs.existsSync(resumePdfPath)) {
          const buf = fs.readFileSync(resumePdfPath);
          form.append('resume', new Blob([buf], { type: 'application/pdf' }), 'resume.pdf');
        }

        const authHeader = `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}`;
        const res = await axios.post(endpoint, form, {
          headers: { Authorization: authHeader },
          maxRedirects: 0,
          timeout: 15000,
        });

        if (res.data?.success === false || res.data?.error || !res.data?.id) {
          return unconfirmedApiSubmission('Greenhouse', logs, res.status);
        }
        const confirmationId = res.data.id ? String(res.data.id) : undefined;
        logs.push(logEntry('info', 'greenhouse_api_ok', 'Greenhouse API accepted application.'));

        return {
          success: true,
          confirmationId,
          submittedAt: new Date(),
          httpStatus: res.status,
          verified: true,
          evidenceType: 'api_receipt',
          details: `Official Greenhouse API response (${res.status}): ${res.data?.success || 'Application received'}.`,
          logs,
        };
      } catch (err: any) {
        return unconfirmedApiSubmission('Greenhouse', logs, err.response?.status);
      }
    }

    logs.push(logEntry('info', 'greenhouse_browser', 'Delegating to Playwright browser adapter for Greenhouse application page.'));
    if (!options.dryRun) return {
      success: false, verified: false, requiresManualHandoff: true,
      handoffReason: 'Provider credentials unavailable. Apply manually.', logs,
    };
    const browserReceipt = await this.browserAdapter.submit(application, job, profile, options);
    return { ...browserReceipt, logs: [...logs, ...browserReceipt.logs] };
  }
}

/**
 * Lever Submission Adapter:
 * Uses official Lever Postings API when API key is configured, otherwise Playwright form adapter.
 */
export class LeverSubmissionAdapter implements ISubmissionAdapter {
  public readonly name = 'lever_api';
  private browserAdapter = new PlaywrightBrowserAdapter();

  async submit(
    application: IApplicationDocument,
    job: IJobDocument,
    profile: ICandidateProfileDocument,
    options: SubmissionOptions = {}
  ): Promise<SubmissionReceipt> {
    const logs: IExecutionLogEntry[] = [
      logEntry('info', 'lever_init', `Preparing Lever submission for ${job.company} (${job.sourceId})`),
    ];

    const connector = await ConnectorConfiguration.findOne({ source: 'lever' }).catch(() => null);
    let apiKey = process.env.LEVER_POSTINGS_API_KEY;
    if (connector?.apiKeyEncrypted) {
      try {
        apiKey = decrypt(connector.apiKeyEncrypted);
      } catch (err: any) {
        logs.push(logEntry('warn', 'lever_key_decrypt', `Could not decrypt stored Lever API key: ${err.message}`));
      }
    }

    if (apiKey && job.rawData?.companySlug && !options.dryRun) {
      try {
        const endpoint = `https://api.lever.co/v0/postings/${encodeURIComponent(job.rawData.companySlug)}/${encodeURIComponent(job.sourceId)}?key=${encodeURIComponent(apiKey)}`;
        const form = new FormData();
        form.append('name', profile.fullName);
        form.append('email', profile.email);
        if (profile.phone) form.append('phone', profile.phone);
        if (profile.currentLocation) form.append('location', profile.currentLocation);
        if (application.coverLetter) form.append('comments', application.coverLetter);

        const resumePdfPath = await ensureResumePdfPath(application, profile, options.resumeFilePath);
        if (resumePdfPath && fs.existsSync(resumePdfPath)) {
          const buf = fs.readFileSync(resumePdfPath);
          form.append('resume', new Blob([buf], { type: 'application/pdf' }), 'resume.pdf');
        }

        const res = await axios.post(endpoint, form, { timeout: 15000, maxRedirects: 0 });
        if (res.data?.ok && res.data?.applicationId) {
          logs.push(logEntry('info', 'lever_api_ok', `Lever API confirmed applicationId: ${res.data.applicationId}`));
          return {
            success: true,
            confirmationId: String(res.data.applicationId),
            submittedAt: new Date(),
            httpStatus: res.status,
            verified: true,
            evidenceType: 'api_receipt',
            details: `Official Lever API confirmation ID: ${res.data.applicationId}`,
            logs,
          };
        }
        return unconfirmedApiSubmission('Lever', logs, res.status);
      } catch (err: any) {
        return unconfirmedApiSubmission('Lever', logs, err.response?.status);
      }
    }

    if (!options.dryRun) return {
      success: false, verified: false, requiresManualHandoff: true,
      handoffReason: 'Provider credentials unavailable. Apply manually.', logs,
    };
    const browserReceipt = await this.browserAdapter.submit(application, job, profile, options);
    return { ...browserReceipt, logs: [...logs, ...browserReceipt.logs] };
  }
}

export class ApplicationSubmissionService {
  private greenhouseAdapter = new GreenhouseSubmissionAdapter();
  private leverAdapter = new LeverSubmissionAdapter();
  private browserAdapter = new PlaywrightBrowserAdapter();
  private static readonly MAX_DOMAIN_SUBMISSIONS_PER_HOUR = 10;

  /**
   * Validates candidate eligibility against job availability, core contact facts, and skills.
   */
  public validateEligibility(
    profile: ICandidateProfileDocument,
    job: IJobDocument
  ): { eligible: boolean; warnings: string[]; blockers: string[] } {
    const blockers: string[] = [];
    const warnings: string[] = [];

    if (!profile.fullName || !profile.email) {
      blockers.push('Verified candidate name and primary email are required before submitting.');
    }
    if (job.isExpired || job.listingStatus === 'expired') {
      blockers.push('Job listing is marked expired and cannot accept applications.');
    }

    const reqSkills = (job.skillsRequired || []).map((s) => s.toLowerCase());
    const userSkills = new Set((profile.skills || []).map((s) => s.name.toLowerCase()));
    if (reqSkills.length > 0) {
      const matched = reqSkills.filter((s) => userSkills.has(s));
      if (matched.length === 0) {
        warnings.push('No direct overlap detected between verified profile skills and job requiredSkills.');
      }
    }

    if (
      typeof job.minExperienceYears === 'number' &&
      profile.yearsOfExperience < Math.max(0, job.minExperienceYears - 1)
    ) {
      warnings.push(
        `Role requests ${job.minExperienceYears}+ years while verified profile lists ${profile.yearsOfExperience} years.`
      );
    }

    return {
      eligible: blockers.length === 0,
      warnings,
      blockers,
    };
  }

  /**
   * Performs live URL availability check prior to launching submission automation (skipping localhost test harnesses).
   */
  public async revalidateJobAvailability(
    job: IJobDocument
  ): Promise<{ available: boolean; statusCode?: number; reason?: string }> {
    if (job.isExpired || job.listingStatus === 'expired') {
      return { available: false, reason: 'Job is already marked expired.' };
    }

    const urlCheck = await validateSafeExternalUrl(job.applicationUrl, {
      allowLoopbackInTest: true,
      resolveDns: true,
    });
    if (!urlCheck.safe || !urlCheck.parsed) {
      return { available: false, reason: urlCheck.reason || 'Restricted or malformed job application URL.' };
    }
    const hostname = urlCheck.parsed.hostname.toLowerCase();

    if (hostname === '127.0.0.1' || hostname === 'localhost' || hostname.endsWith('.local')) {
      return { available: true, statusCode: 200 };
    }

    if (process.env.NODE_ENV === 'test') {
      return { available: true, statusCode: 200 };
    }

    try {
      let currentUrl = job.applicationUrl;
      let resp: any;
      for (let hop = 0; hop <= 3; hop++) {
        const hopCheck = await validateSafeExternalUrl(currentUrl, {
          allowLoopbackInTest: true,
          resolveDns: true,
        });
        if (!hopCheck.safe) {
          return { available: false, reason: hopCheck.reason || 'Restricted redirect URL blocked.' };
        }
        resp = await axios.head(currentUrl, {
          timeout: 4500,
          maxRedirects: 0,
          validateStatus: () => true,
        });
        if (resp.status >= 300 && resp.status < 400 && resp.headers?.location) {
          currentUrl = new URL(resp.headers.location, currentUrl).toString();
          continue;
        }
        break;
      }

      if (resp.status === 404 || resp.status === 410) {
        await Job.updateOne(
          { _id: job._id },
          {
            $set: {
              isExpired: true,
              listingStatus: 'expired',
              lastVerifiedAt: new Date(),
              verificationHttpStatus: resp.status,
            },
          }
        );
        await JobVerification.create({
          jobId: job._id,
          checkedAt: new Date(),
          isActive: false,
          httpStatus: resp.status,
          verificationMethod: 'http_get',
          reason: `Job returned HTTP ${resp.status} (expired).`,
        }).catch(() => {});
        return { available: false, statusCode: resp.status, reason: `Job returned HTTP ${resp.status} (expired).` };
      }

      if (resp.status < 200 || resp.status >= 300 || currentUrl !== job.applicationUrl)
        return { available: false, reason: 'Review the employer destination before submitting.' };
      return { available: true, statusCode: resp.status };
    } catch (err: any) {
      // Network timeout or HEAD rejection should not falsely kill active listings
      logger.warn(`Availability revalidation warning for ${job.applicationUrl}: ${err.message}`);
      return { available: false, reason: 'Employer availability could not be confirmed.' };
    }
  }

  /**
   * Enforces per-domain submission rate limits to protect user accounts and respect ATS limits.
   */
  public async checkDomainRateLimit(
    applicationUrl: string,
    excludeApplicationId?: string
  ): Promise<{ allowed: boolean; domain: string; recentCount: number; limitPerHour: number }> {
    let domain = 'unknown';
    try {
      domain = new URL(applicationUrl).hostname.toLowerCase();
    } catch {
      return {
        allowed: true,
        domain,
        recentCount: 0,
        limitPerHour: ApplicationSubmissionService.MAX_DOMAIN_SUBMISSIONS_PER_HOUR,
      };
    }

    if (domain === '127.0.0.1' || domain === 'localhost') {
      return {
        allowed: true,
        domain,
        recentCount: 0,
        limitPerHour: ApplicationSubmissionService.MAX_DOMAIN_SUBMISSIONS_PER_HOUR,
      };
    }

    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const matchingJobs = await Job.find({
      applicationUrl: { $regex: domain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' },
    })
      .select('_id')
      .lean();

    const jobIds = matchingJobs.map((j) => j._id);
    const recentCount =
      jobIds.length === 0
        ? 0
        : await Application.countDocuments({
            ...(excludeApplicationId ? { _id: { $ne: excludeApplicationId } } : {}),
            jobId: { $in: jobIds },
            lastAttemptAt: { $gte: oneHourAgo },
            status: { $in: ['applied', 'submitting', 'under_review', 'interview'] },
          });

    return {
      allowed: recentCount < ApplicationSubmissionService.MAX_DOMAIN_SUBMISSIONS_PER_HOUR,
      domain,
      recentCount,
      limitPerHour: ApplicationSubmissionService.MAX_DOMAIN_SUBMISSIONS_PER_HOUR,
    };
  }

  /**
   * Classifies whether a non-confirmed failure should be scheduled for retry vs manual handoff.
   */
  public classifyRetryPolicy(
    receipt: SubmissionReceipt,
    attemptCount: number
  ): { retryable: boolean; nextRetryAt?: Date; policyNote: string } {
    if (receipt.requiresManualHandoff || receipt.uncertainOutcome) {
      return {
        retryable: false,
        policyNote: 'Escalated to manual handoff queue (no blind retries on CAPTCHA/uncertain outcome).',
      };
    }
    const status = receipt.httpStatus || 0;
    const isTransient = status >= 500 || status === 429 || status === 0;
    if (isTransient && attemptCount < 3) {
      const backoffMs = attemptCount * 5 * 60 * 1000;
      return {
        retryable: true,
        nextRetryAt: new Date(Date.now() + backoffMs),
        policyNote: `Transient failure (attempt ${attemptCount}/3); eligible for delayed retry.`,
      };
    }
    return {
      retryable: false,
      policyNote: `Terminal failure or retry cap reached (attempt ${attemptCount}/3).`,
    };
  }

  /**
   * Executes idempotent, audited, verified application submission.
   * Never generates fake confirmation IDs and prevents duplicate submissions via atomic locking.
   */
  public async submitApplication(
    applicationId: string,
    options: SubmissionOptions = {}
  ): Promise<IApplicationDocument> {
    const existing = await Application.findById(applicationId);
    if (!existing) {
      throw new Error(`Application ${applicationId} not found`);
    }

    const terminalSubmittedStatuses = ['applied', 'under_review', 'interview', 'offer'];
    if (terminalSubmittedStatuses.includes(existing.status)) {
      logger.info(`Application ${applicationId} is already in '${existing.status}' state (idempotency guard).`);
      return existing;
    }

    if (
      options.idempotencyKey &&
      existing.submissionIdempotencyKey &&
      existing.submissionIdempotencyKey === options.idempotencyKey &&
      existing.status === 'submitting'
    ) {
      throw new Error(`Duplicate submission request suppressed by idempotency key for ${applicationId}.`);
    }

    if (existing.submissionResult?.uncertainOutcome) {
      logger.warn(
        `Application ${applicationId} previously had an uncertain submission outcome; requiring manual reconciliation.`
      );
      return existing;
    }

    if (existing.status === 'submitting') {
      throw new Error('Submission already in progress or awaiting reconciliation.');
    }

    // Check cross-job duplicate submission across same user & job duplicateHash
    const targetJob = await Job.findById(existing.jobId);
    if (targetJob?.duplicateHash && !options.dryRun) {
      const siblingJobs = await Job.find({ duplicateHash: targetJob.duplicateHash }).select('_id').lean();
      const siblingJobIds = siblingJobs.map((j) => j._id);
      if (siblingJobIds.length > 1) {
        const duplicateSubmitted = await Application.findOne({
          _id: { $ne: existing._id },
          userId: existing.userId,
          jobId: { $in: siblingJobIds },
          status: { $in: ['applied', 'submitting', 'under_review', 'interview', 'offer'] },
        });
        if (duplicateSubmitted) {
          throw new Error('Duplicate application prevented: you already submitted to this job listing.');
        }
      }
    }

    // A stale submitting state may represent an accepted POST. Never reclaim it blindly.
    const attempt = randomUUID();
    const allowedStartStatuses: ApplicationStatus[] = options.dryRun
      ? ['ready', 'failed', 'draft', 'manual_handoff']
      : ['ready', 'failed', 'manual_handoff'];

    const previousStatus = existing.status;
    const application = await Application.findOneAndUpdate(
      {
        _id: applicationId,
        status: { $in: allowedStartStatuses },
        'submissionResult.uncertainOutcome': { $ne: true },
      },
      {
        $set: {
          status: 'submitting',
          submittingStartedAt: new Date(),
          ...(options.dryRun ? {} : { submissionIdempotencyKey: options.idempotencyKey || attempt }),
        },
        $push: {
          timeline: {
            status: 'submitting',
            changedAt: new Date(),
            notes: options.dryRun
              ? `Dry-run validation started via ${existing.submissionMethod}`
              : `Acquired atomic submission lock via ${existing.submissionMethod}`,
          },
        },
      },
      { new: true }
    );

    if (!application) {
      const latest = await Application.findById(applicationId);
      if (latest && terminalSubmittedStatuses.includes(latest.status)) return latest;
      throw new Error(`Could not acquire submission lock for application ${applicationId}`);
    }

    const job = targetJob || (await Job.findById(application.jobId));
    if (!job) {
      application.status = 'failed';
      application.submittingStartedAt = undefined;
      application.failureReason = 'Associated job record no longer exists.';
      await application.save();
      throw new Error(`Job not found for application ${applicationId}`);
    }

    if (job.isExpired) {
      application.status = 'failed';
      application.submittingStartedAt = undefined;
      application.failureReason = 'Job listing has expired prior to submission.';
      application.timeline.push({
        status: 'failed',
        changedAt: new Date(),
        notes: 'Aborted submission: job listing is expired.',
      });
      await application.save();
      return application;
    }

    if (!options.dryRun) {
      const risk = assessJobRisk(job);
      if (risk.status === 'high_risk') {
        const codes = risk.reasons.filter((r) => r.severity === 'high').map((r) => r.code).join(', ');
        const riskMsg = `Blocked by scam screening (high_risk${codes ? `: ${codes}` : ''}). Held for manual review.`;
        application.status = 'manual_handoff';
        application.submittingStartedAt = undefined;
        application.handoffReason = riskMsg;
        application.timeline.push({ status: 'manual_handoff', changedAt: new Date(), notes: riskMsg });
        await application.save();
        return application;
      }

      const reason = await submissionReviewReason(application, job);
      if (reason) {
        application.status = 'manual_handoff';
        application.submittingStartedAt = undefined;
        application.handoffReason = reason;
        application.timeline.push({ status: 'manual_handoff', changedAt: new Date(), notes: reason });
        await application.save();
        return application;
      }
    }

    if (!options.dryRun) {
      const avail = await this.revalidateJobAvailability(job);
      if (!avail.available) {
        application.status = 'failed';
        application.submittingStartedAt = undefined;
        application.failureReason = avail.reason || 'Job listing is no longer available.';
        application.timeline.push({
          status: 'failed',
          changedAt: new Date(),
          notes: `Aborted before submit: ${application.failureReason}`,
        });
        await application.save();
        return application;
      }

      const domainRate = await this.checkDomainRateLimit(job.applicationUrl, application._id.toString());
      if (!domainRate.allowed) {
        application.status = 'manual_handoff';
        application.submittingStartedAt = undefined;
        application.handoffReason = `Per-domain hourly rate limit reached for ${domainRate.domain} (${domainRate.recentCount}/${domainRate.limitPerHour}).`;
        application.timeline.push({
          status: 'manual_handoff',
          changedAt: new Date(),
          notes: application.handoffReason,
        });
        await application.save();
        return application;
      }
    }

    const profile = await CandidateProfile.findOne({ userId: application.userId });
    if (!profile) {
      application.status = 'failed';
      application.submittingStartedAt = undefined;
      application.failureReason = 'Candidate profile not found.';
      await application.save();
      throw new Error(`Candidate profile not found for user ${application.userId}`);
    }

    // Select adapter
    let adapter: ISubmissionAdapter;
    if (job.source === 'greenhouse' || application.submissionMethod === 'greenhouse_api') {
      adapter = this.greenhouseAdapter;
    } else if (job.source === 'lever' || application.submissionMethod === 'lever_api') {
      adapter = this.leverAdapter;
    } else {
      adapter = this.browserAdapter;
    }

    if (!options.dryRun) {
      const [current, listing, candidate, snapshot, user] = await Promise.all([
        Application.findById(application._id),
        Job.findById(job._id),
        CandidateProfile.findOne({ userId: application.userId }),
        ApprovedSnapshot.findOne({ userId: application.userId, applicationId: application._id, consentGiven: true })
          .sort({ consentTimestamp: -1 }).lean(),
        User.findById(application.userId).select('subscriptionTier').lean(),
      ]);
      if (!current || current.status !== 'submitting') throw new Error('Application lock lost.');
      const cap = user && PLAN_CATALOG[user.subscriptionTier as keyof typeof PLAN_CATALOG]?.limits.maxDailyApplications;
      let reason = !listing || !candidate || !snapshot?.inputVersion ||
        snapshot.inputVersion !== inputVersion(candidate, listing, current) ||
        snapshot.inputVersion !== inputVersion(profile, job, application)
        ? 'Application inputs changed. Review the current package.'
        : await submissionReviewReason(current, listing);
      if (!reason && (!cap || !await reserveAttempt(String(application.userId), attempt, cap)))
        reason = 'Daily quota reached or automation paused.';
      if (reason) {
        application.status = 'manual_handoff';
        application.submittingStartedAt = undefined;
        application.handoffReason = reason;
        application.timeline.push({ status: 'manual_handoff', changedAt: new Date(), notes: reason });
        await application.save();
        return application;
      }
      application.lastAttemptAt = new Date();
      application.attemptCount = (application.attemptCount || 0) + 1;
      await application.save();
    }
    let receipt: SubmissionReceipt;
    try {
      receipt = await adapter.submit(application, job, profile, options);
    } catch {
      receipt = {
        success: false, verified: false, requiresManualHandoff: true, uncertainOutcome: !options.dryRun,
        handoffReason: 'Unable to confirm dispatch. Check the employer portal before taking further action.', logs: [],
      };
    }
    application.executionLogs = [...(application.executionLogs || []), ...receipt.logs].slice(-100);
    application.submittingStartedAt = undefined;

    if (options.dryRun) {
      application.status = previousStatus;
      application.timeline.push({
        status: application.status,
        changedAt: new Date(),
        notes: receipt.requiresManualHandoff
          ? `Dry-run noticed manual handoff condition: ${receipt.handoffReason}`
          : 'Dry-run form validation completed (application not submitted).',
      });
      await application.save();
      return application;
    }

    if (receipt.success && receipt.verified && receipt.confirmationId) {
      const submittedAt = receipt.submittedAt || new Date();
      const confirmationId = receipt.confirmationId;
      application.status = 'applied';
      application.failureReason = undefined;
      application.handoffReason = undefined;
      application.submissionResult = {
        success: true,
        confirmationId,
        submittedAt,
        details: receipt.details,
        screenshotUrl: receipt.screenshotUrl,
        httpStatus: receipt.httpStatus,
        verified: true,
        uncertainOutcome: false,
        evidenceType: receipt.evidenceType || 'dom_confirmation',
        receiptHash: hashString(`${application._id.toString()}:${confirmationId}:${submittedAt.toISOString()}`),
      };
      application.timeline.push({
        status: 'applied',
        changedAt: new Date(),
        notes: receipt.details || 'Application submitted and confirmed.',
      });
    } else if (receipt.requiresManualHandoff || receipt.uncertainOutcome) {
      application.status = 'manual_handoff';
      application.submissionMethod = 'manual_handoff';
      application.failureReason = receipt.failureReason;
      application.handoffReason = receipt.handoffReason || receipt.failureReason;
      application.handoffInstructions = receipt.handoffInstructions;
      if (receipt.uncertainOutcome) {
        application.submissionResult = {
          success: false,
          verified: false,
          uncertainOutcome: true,
          details: receipt.failureReason,
        };
      }
      application.timeline.push({
        status: 'manual_handoff',
        changedAt: new Date(),
        notes: receipt.handoffReason || 'Manual handoff required.',
      });
    } else {
      const retryMeta = this.classifyRetryPolicy(receipt, application.attemptCount || 1);
      application.status = 'failed';
      application.failureReason = receipt.failureReason || 'Submission failed without confirmation.';
      application.timeline.push({
        status: 'failed',
        changedAt: new Date(),
        notes: `${application.failureReason} — ${retryMeta.policyNote}`,
      });
    }

    await application.save();
    return application;
  }
}

export async function submissionReviewReason(application: IApplicationDocument, job: IJobDocument) {
  const risk = assessJobRisk(job);
  if (risk.status === 'high_risk' || risk.status === 'review_required') {
    const codes = risk.reasons.filter((r) => r.severity !== 'info').map((r) => r.code).join(', ');
    return `Listing flagged by scam screening (${risk.status}${codes ? `: ${codes}` : ''}). Review before applying.`;
  }
  if (job.source === 'linkedin') return 'LinkedIn requires manual submission.';
  if (process.env.AUTOPILOT_STOP === 'true' || process.env.ENABLE_PROVIDER_SUBMISSION !== 'true')
    return 'Provider submission is disabled. Review and apply on the employer site.';
  if (!application.approvedByUser || !application.approvedAt || application.approvedAt.getTime() > Date.now()) return 'Review the application package first.';
  if (application.answers.some(answer => !answer.confidence || answer.answer === 'Review required'))
    return 'Screening answers need review.';
  if (job.isExpired || !job.employerVerified || job.listingStatus !== 'active' || !job.lastVerifiedAt ||
      Date.now() - job.lastVerifiedAt.getTime() > 86400000 ||
      [job.location, job.country, job.employmentType, job.workplaceType].some(value => !value || value === 'unknown' || value === 'any'))
    return 'Listing evidence is incomplete or stale.';
  const [settings, user, connector] = await Promise.all([
    AutomationSettings.findOne({ userId: application.userId, organizationId: application.organizationId ?? null }).lean(),
    User.findById(application.userId).lean(),
    ConnectorConfiguration.findOne({ source: job.source }).lean(),
  ]);
  if (!settings?.enabled || !settings.approvedSources.includes(job.source)) return 'Automation or source disabled.';
  if (!user || !PLAN_CATALOG[user.subscriptionTier as keyof typeof PLAN_CATALOG]?.limits.allowAutonomousSubmission)
    return 'Plan requires manual submission.';
  const board = job.source === 'greenhouse' ? job.rawData?.boardToken : job.rawData?.companySlug;
  const hosts = job.source === 'greenhouse' ? ['boards.greenhouse.io', 'job-boards.greenhouse.io'] : ['jobs.lever.co'];
  if (!['greenhouse', 'lever'].includes(job.source) || !connector?.isEnabled || !connector.apiKeyEncrypted ||
      !board || !Array.isArray(connector.settings?.submissionBoards) || !connector.settings.submissionBoards.includes(board))
    return 'Employer submission permission is missing.';
  const url = new URL(job.applicationUrl);
  const path = '/' + board + (job.source === 'greenhouse' ? '/jobs/' : '/') + job.sourceId;
  if (url.protocol !== 'https:' || !hosts.includes(url.host) || ![path, path + '/apply'].includes(url.pathname))
    return 'Employer destination does not match the listing.';
  return undefined;
}
