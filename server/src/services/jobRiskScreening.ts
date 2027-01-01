import { createHash } from 'node:crypto';
import {
  IListingRiskAssessment,
  IListingRiskReason,
  ListingRiskLevel,
} from '@hirvanta/shared';

export const SCAM_ASSESSMENT_VERSION = '1.0.0';
export const SCAN_DISCLAIMER =
  'Automated screening checks common scam patterns only. A clean scan is not a guarantee of legitimacy; verify employer details independently before sharing sensitive information.';

const ESTABLISHED_ATS_HOSTS = new Set([
  'boards.greenhouse.io',
  'job-boards.greenhouse.io',
  'greenhouse.io',
  'jobs.lever.co',
  'lever.co',
  'jobs.ashbyhq.com',
  'ashbyhq.com',
  'apply.workable.com',
  'workable.com',
  'myworkdayjobs.com',
  'smartrecruiters.com',
  'jobs.smartrecruiters.com',
  'icims.com',
  'bamboohr.com',
  'breezy.hr',
  'recruitee.com',
]);

const KNOWN_AGGREGATOR_HOSTS = new Set([
  'remotive.com',
  'arbeitnow.com',
  'jobicy.com',
  'remoteok.com',
  'weworkremotely.com',
  'news.ycombinator.com',
  'ycombinator.com',
  'workatastartup.com',
  'linkedin.com',
  'wellfound.com',
]);

const URL_SHORTENER_HOSTS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'rb.gy',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'buff.ly',
  'cutt.ly',
  'shorturl.at',
]);

const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'protonmail.com',
  'icloud.com',
  'yandex.com',
  'mail.com',
]);

const SUSPICIOUS_TLDS = new Set([
  '.xyz',
  '.top',
  '.tk',
  '.ml',
  '.ga',
  '.cf',
  '.gq',
  '.click',
  '.work',
]);

const ADVANCE_PAYMENT_PATTERNS: RegExp[] = [
  /\b(?:registration|training|onboarding|application|processing|security|refundable)\s+(?:fee|deposit)\b/i,
  /\bpay\s+(?:a\s+)?(?:[a-z]+\s+){0,2}(?:fee|deposit|amount)\s+(?:to|before)\s+(?:apply|interview|start|join|onboarding)\b/i,
  /\b(?:upfront|advance)\s+(?:payment|fee|deposit)\b/i,
  /\b(?:send|transfer)\s+(?:money|funds|inr|rs\.?|usd|\$)\s+(?:via|through|to)\s+(?:upi|gpay|phonepe|paytm|crypto|usdt|bitcoin|wire)\b/i,
];

const CREDENTIAL_REQUEST_PATTERNS: RegExp[] = [
  /\b(?:share|send|provide|enter|submit)\s+(?:your\s+)?(?:otp|one[- ]time\s+password|cvv|atm\s+pin|bank\s+(?:login|password|pin)|netbanking)\b/i,
  /\b(?:credit|debit)\s+card\s+(?:number|details|cvv|pin)\b/i,
  /\b(?:aadhaar|pan\s+card|ssn|social\s+security)\s+(?:copy|number|upload)\s+(?:before|prior\s+to)\s+interview\b/i,
];

function sanitizeEvidence(raw: string, maxLen = 160): string {
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function registrableDomain(hostname: string): string {
  const parts = hostname.toLowerCase().replace(/^www\./, '').split('.');
  if (parts.length <= 2) return parts.join('.');
  return parts.slice(-2).join('.');
}

function hostMatchesSet(hostname: string, set: Set<string>): boolean {
  const lower = hostname.toLowerCase().replace(/^www\./, '');
  if (set.has(lower)) return true;
  for (const entry of set) {
    if (lower.endsWith(`.${entry}`)) return true;
  }
  return false;
}

export function computeListingRiskHash(job: Record<string, any>): string {
  const payload = {
    title: job.title || '',
    company: job.company || '',
    description: job.description || '',
    requirements: Array.isArray(job.requirements) ? job.requirements : [],
    applicationUrl: job.applicationUrl || '',
    companyWebsite: job.companyWebsite || '',
    contactEmail: job.contactEmail || '',
    contactPhone: job.contactPhone || '',
    location: job.location || '',
    country: job.country || '',
    employmentType: job.employmentType || '',
    workplaceType: job.workplaceType || '',
    salaryMin: job.salaryMin ?? null,
    salaryMax: job.salaryMax ?? null,
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function assessJobRisk(
  job: Record<string, any>,
  now = new Date(),
  existingReportMeta?: { falsePositiveReportCount?: number; lastFalsePositiveReportAt?: string | Date }
): IListingRiskAssessment {
  const reasons: IListingRiskReason[] = [];
  const textBlob = [
    job.title || '',
    job.description || '',
    ...(Array.isArray(job.requirements) ? job.requirements : []),
  ].join('\n');

  // 1. Advance payment demands
  for (const pattern of ADVANCE_PAYMENT_PATTERNS) {
    const match = textBlob.match(pattern);
    if (match) {
      reasons.push({
        code: 'ADVANCE_PAYMENT_DEMAND',
        severity: 'high',
        summary: 'Listing appears to request an upfront fee or payment.',
        evidence: sanitizeEvidence(match[0]),
        action: 'Do not pay registration, training, or security fees to apply. Hold for manual verification.',
      });
      break;
    }
  }

  // 2. Sensitive credential / OTP / banking requests
  for (const pattern of CREDENTIAL_REQUEST_PATTERNS) {
    const match = textBlob.match(pattern);
    if (match) {
      reasons.push({
        code: 'SENSITIVE_CREDENTIAL_REQUEST',
        severity: 'high',
        summary: 'Listing requests OTPs, banking credentials, or sensitive ID documents.',
        evidence: sanitizeEvidence(match[0]),
        action: 'Never share OTPs, card details, or banking credentials with an employer.',
      });
      break;
    }
  }

  // 3. URL, ATS host, redirect & domain impersonation checks
  const appUrlRaw = typeof job.applicationUrl === 'string' ? job.applicationUrl.trim() : '';
  let parsedAppUrl: URL | null = null;
  if (!appUrlRaw) {
    reasons.push({
      code: 'MISSING_APPLICATION_URL',
      severity: 'info',
      summary: 'Application URL is missing.',
      evidence: 'No applicationUrl provided on listing.',
      action: 'Verify the official employer career page before proceeding.',
    });
  } else {
    try {
      parsedAppUrl = new URL(appUrlRaw);
    } catch {
      reasons.push({
        code: 'MALFORMED_APPLICATION_URL',
        severity: 'warning',
        summary: 'Application URL is malformed.',
        evidence: sanitizeEvidence(appUrlRaw),
        action: 'Review the listing destination carefully before applying.',
      });
    }
  }

  if (parsedAppUrl) {
    const hostname = parsedAppUrl.hostname.toLowerCase();
    const isLocalTestHost = hostname === '127.0.0.1' || hostname === 'localhost';
    const isAts = hostMatchesSet(hostname, ESTABLISHED_ATS_HOSTS);
    const isKnownAggregator = hostMatchesSet(hostname, KNOWN_AGGREGATOR_HOSTS);

    if (isAts) {
      reasons.push({
        code: 'ESTABLISHED_ATS_HOST',
        severity: 'info',
        summary: 'Hosted on an established ATS domain.',
        evidence: sanitizeEvidence(hostname),
        action: 'Still confirm the specific company board matches the employer.',
      });
    }

    if (parsedAppUrl.protocol !== 'https:' && !isLocalTestHost) {
      reasons.push({
        code: 'NON_HTTPS_APPLICATION_URL',
        severity: 'warning',
        summary: 'Application URL does not use HTTPS.',
        evidence: sanitizeEvidence(`${parsedAppUrl.protocol}//${hostname}`),
        action: 'Avoid submitting personal details over unencrypted HTTP links.',
      });
    }

    const redirectParamKeys = ['redirect', 'url', 'next', 'target', 'dest', 'destination', 'return_to'];
    const suspiciousRedirectParam = redirectParamKeys.find((k) => {
      const val = parsedAppUrl!.searchParams.get(k);
      return Boolean(val && /^https?:\/\//i.test(val));
    });

    if (hostMatchesSet(hostname, URL_SHORTENER_HOSTS)) {
      reasons.push({
        code: 'SUSPICIOUS_REDIRECT',
        severity: 'high',
        summary: 'Application URL uses a link shortener that hides the final destination.',
        evidence: sanitizeEvidence(hostname),
        action: 'Do not auto-submit through shortened URLs; inspect the final employer domain manually.',
      });
    } else if (suspiciousRedirectParam) {
      reasons.push({
        code: 'SUSPICIOUS_REDIRECT',
        severity: 'warning',
        summary: 'Application URL contains an external redirect parameter.',
        evidence: sanitizeEvidence(`${suspiciousRedirectParam}=${parsedAppUrl.searchParams.get(suspiciousRedirectParam) || ''}`),
        action: 'Verify where the redirect leads before submitting your resume.',
      });
    }

    // Misleading / lookalike domain check (only when not on an established ATS or known job board)
    if (!isAts && !isKnownAggregator && !isLocalTestHost) {
      const companyTokens = String(job.company || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 4 && !['labs', 'tech', 'corp', 'india', 'global', 'solutions', 'services'].includes(t));

      const hasSuspiciousTld = Array.from(SUSPICIOUS_TLDS).some((tld) => hostname.endsWith(tld));
      const looksLikeImpersonation =
        companyTokens.some((tok) => hostname.includes(tok)) &&
        (/(?:-|_)(?:careers?|jobs?|hiring|apply|verify|kyc|portal)\b/i.test(hostname) || hasSuspiciousTld);

      if (looksLikeImpersonation) {
        reasons.push({
          code: 'MISLEADING_DOMAIN',
          severity: 'high',
          summary: 'Application domain appears to impersonate the employer using a lookalike or high-risk TLD.',
          evidence: sanitizeEvidence(hostname),
          action: 'Cross-check the domain against the employer’s official website before applying.',
        });
      } else if (job.companyWebsite) {
        try {
          const officialHost = new URL(job.companyWebsite).hostname.toLowerCase();
          if (registrableDomain(officialHost) !== registrableDomain(hostname)) {
            reasons.push({
              code: 'DOMAIN_MISMATCH',
              severity: 'warning',
              summary: 'Application domain differs from the listed company website.',
              evidence: sanitizeEvidence(`app=${hostname} vs website=${officialHost}`),
              action: 'Confirm this third-party domain is authorized by the employer.',
            });
          }
        } catch {
          // Ignore malformed companyWebsite
        }
      }
    }
  }

  // 4. Personal email & missing salary are informational only (never label fraudulent alone)
  if (typeof job.contactEmail === 'string' && job.contactEmail.includes('@')) {
    const emailDomain = job.contactEmail.split('@')[1]?.toLowerCase().trim();
    if (emailDomain && FREE_EMAIL_DOMAINS.has(emailDomain)) {
      reasons.push({
        code: 'PERSONAL_CONTACT_EMAIL',
        severity: 'info',
        summary: 'Listing uses a personal/free email domain.',
        evidence: sanitizeEvidence(emailDomain),
        action: 'Small teams sometimes use personal email; verify identity on a call before sharing documents.',
      });
    }
  }

  if (job.salaryMin == null && job.salaryMax == null && job.salaryAnnualInrMin == null) {
    reasons.push({
      code: 'MISSING_SALARY',
      severity: 'info',
      summary: 'Compensation range is not disclosed.',
      evidence: 'No salary fields present.',
      action: 'Clarify compensation band during recruiter screening.',
    });
  }

  // 5. Insufficient evidence check
  const descLen = typeof job.description === 'string' ? job.description.trim().length : 0;
  const missingMetaCount = [job.location, job.country, job.employmentType, job.workplaceType].filter(
    (v) => !v || v === 'unknown' || v === 'any'
  ).length;
  const hasInsufficientData = descLen < 40 || !job.company || !appUrlRaw || missingMetaCount >= 2;
  if (hasInsufficientData) {
    reasons.push({
      code: 'INSUFFICIENT_LISTING_DATA',
      severity: 'info',
      summary: 'Listing has limited details to complete a full trust check.',
      evidence: sanitizeEvidence(`descriptionLength=${descLen}, missingMetaFields=${missingMetaCount}`),
      action: 'Inspect the original employer posting before submitting.',
    });
  }

  let status: ListingRiskLevel = 'no_detected_signals';
  if (reasons.some((r) => r.severity === 'high')) {
    status = 'high_risk';
  } else if (reasons.some((r) => r.severity === 'warning')) {
    status = 'review_required';
  } else if (hasInsufficientData) {
    status = 'insufficient_evidence';
  }

  return {
    version: SCAM_ASSESSMENT_VERSION,
    status,
    reasons,
    assessedAt: now.toISOString(),
    listingHash: computeListingRiskHash(job),
    disclaimer: SCAN_DISCLAIMER,
    ...(existingReportMeta?.falsePositiveReportCount
      ? { falsePositiveReportCount: existingReportMeta.falsePositiveReportCount }
      : {}),
    ...(existingReportMeta?.lastFalsePositiveReportAt
      ? {
          lastFalsePositiveReportAt:
            existingReportMeta.lastFalsePositiveReportAt instanceof Date
              ? existingReportMeta.lastFalsePositiveReportAt.toISOString()
              : existingReportMeta.lastFalsePositiveReportAt,
        }
      : {}),
  };
}
