const NON_COMPANY_HOSTS = [
  'greenhouse.io',
  'lever.co',
  'ashbyhq.com',
  'workable.com',
  'wellfound.com',
  'angel.co',
  'linkedin.com',
  'ycombinator.com',
  'workatastartup.com',
  'news.ycombinator.com',
  'himalayas.app',
  'remotive.com',
  'arbeitnow.com',
  'jobicy.com',
  'remoteok.com',
  'weworkremotely.com',
  'internshala.com',
  'naukri.com',
  'indeed.com',
  'glassdoor.com',
  'github.com',
  'twitter.com',
  'x.com',
  'youtube.com',
  'facebook.com',
  'instagram.com',
  'forms.gle',
  'docs.google.com',
  'drive.google.com',
  'notion.so',
  'notion.site',
  'typeform.com',
  'airtable.com',
  'tally.so',
];

const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.in',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
  'aol.com',
  'zoho.com',
]);

const IGNORED_EMAIL_PATTERNS = [
  /example\.com$/i,
  /example\.org$/i,
  /sentry\.io$/i,
  /w3\.org$/i,
  /schema\.org$/i,
  /wixpress\.com$/i,
  /cloudflare\.com$/i,
  /googleapis\.com$/i,
  /googletagmanager\.com$/i,
  /\.(png|jpe?g|gif|svg|webp|ico|css|js|woff2?)$/i,
  /^(noreply|no-reply|donotreply|do-not-reply|mailer-daemon|postmaster)@/i,
];

export interface StartupSignals {
  isStartup: boolean;
  isRecentlyFounded: boolean;
  foundedYear?: number;
  fundingStage?: string;
  batch?: string;
}

export interface ExtractedWebsiteContacts {
  website?: string;
  linkedinUrl?: string;
  careerPageUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  tagline?: string;
  contactPageUrl?: string;
  signals: StartupSignals;
}

/**
 * Checks if a hostname belongs to a third-party ATS, job board, or form tool rather than a company's own site.
 */
export function isThirdPartyJobOrFormHost(rawUrl?: string): boolean {
  if (!rawUrl) return true;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
    return NON_COMPANY_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
  } catch {
    return true;
  }
}

/**
 * Derives a company's root website URL if the URL is a direct company domain (not an ATS or job board).
 */
export function deriveDirectCompanyWebsite(rawUrl?: string): string | undefined {
  if (!rawUrl || isThirdPartyJobOrFormHost(rawUrl)) return undefined;
  try {
    const parsed = new URL(rawUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) return undefined;
    return `${parsed.protocol}//${parsed.hostname}`;
  } catch {
    return undefined;
  }
}

/**
 * Derives a company website URL from a corporate contact email if it uses a custom domain.
 */
export function deriveWebsiteFromEmail(email?: string): string | undefined {
  if (!email || !email.includes('@')) return undefined;
  const domain = email.split('@')[1]?.trim().toLowerCase();
  if (!domain || FREE_EMAIL_DOMAINS.has(domain)) return undefined;
  if (IGNORED_EMAIL_PATTERNS.some((p) => p.test(email))) return undefined;
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) return undefined;
  return `https://${domain}`;
}

/**
 * Extracts a canonical LinkedIn company page URL from text or HTML.
 */
export function extractLinkedinCompanyUrl(textOrHtml?: string): string | undefined {
  if (!textOrHtml) return undefined;
  const matches = textOrHtml.match(
    /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/company\/([a-zA-Z0-9._%-]+)/gi
  );
  if (!matches) return undefined;

  for (const raw of matches) {
    const slugMatch = raw.match(/linkedin\.com\/company\/([a-zA-Z0-9_-]+)/i);
    const slug = slugMatch?.[1]?.toLowerCase();
    if (!slug || slug === 'linkedin' || slug === 'about' || slug === 'jobs') continue;
    return `https://www.linkedin.com/company/${slugMatch![1]}`;
  }
  return undefined;
}

/**
 * Extracts and ranks the highest-signal public hiring/contact email from text or HTML.
 */
export function extractBestContactEmail(textOrHtml?: string): string | undefined {
  if (!textOrHtml) return undefined;

  const candidates = new Set<string>();
  const mailtoRegex = /mailto:([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,10})/gi;
  let m: RegExpExecArray | null;
  while ((m = mailtoRegex.exec(textOrHtml)) !== null) {
    candidates.add(m[1].toLowerCase().trim());
  }

  const emailRegex = /\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,10})\b/g;
  while ((m = emailRegex.exec(textOrHtml)) !== null) {
    candidates.add(m[1].toLowerCase().trim());
  }

  const valid = Array.from(candidates).filter(
    (email) => !IGNORED_EMAIL_PATTERNS.some((pattern) => pattern.test(email))
  );
  if (valid.length === 0) return undefined;

  const priorityPrefixes = [
    'founders@',
    'founder@',
    'hiring@',
    'jobs@',
    'careers@',
    'career@',
    'talent@',
    'recruit@',
    'recruiting@',
    'hr@',
    'people@',
    'team@',
    'hello@',
    'hi@',
    'contact@',
    'info@',
  ];

  valid.sort((a, b) => {
    const aIdx = priorityPrefixes.findIndex((p) => a.startsWith(p));
    const bIdx = priorityPrefixes.findIndex((p) => b.startsWith(p));
    const aScore = aIdx === -1 ? 999 : aIdx;
    const bScore = bIdx === -1 ? 999 : bIdx;
    return aScore - bScore;
  });

  return valid[0];
}

function normalizeCandidatePhone(raw: string): string | undefined {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return undefined;
  // Reject obvious fake sequences like 0000000000 or 1234567890
  if (/^(\d)\1{7,}$/.test(digits) || digits === '1234567890') return undefined;
  // Reject pure 10-13 digit Unix timestamps (16xxxxxxxx / 17xxxxxxxx)
  if (!trimmed.startsWith('+') && !/[()\-\s]/.test(trimmed) && /^(16|17|18)\d{8,11}$/.test(digits)) {
    return undefined;
  }
  return trimmed;
}

/**
 * Extracts a genuine public phone number from HTML/text (prefers tel: links and explicitly labeled numbers).
 */
export function extractVerifiedPhone(textOrHtml?: string): string | undefined {
  if (!textOrHtml) return undefined;

  // 1. Explicit tel: href is highest confidence
  const telMatch = textOrHtml.match(/href=["']tel:([^"']+)["']/i);
  if (telMatch?.[1]) {
    const normalized = normalizeCandidatePhone(decodeURIComponent(telMatch[1]));
    if (normalized) return normalized;
  }

  // Strip scripts, styles, and tags before scanning visible text
  const visible = textOrHtml
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

  // 2. Explicit phone label or international +country code formatting
  const labeledRegex =
    /(?:(?:phone|tel|telephone|mobile|call|whatsapp|contact)\s*[:\-]?\s*)(\+?\d[\d\s().-]{8,18}\d)/gi;
  let m: RegExpExecArray | null;
  while ((m = labeledRegex.exec(visible)) !== null) {
    const normalized = normalizeCandidatePhone(m[1]);
    if (normalized) return normalized;
  }

  // 3. International prefix (+91, +1, +44, etc.) with separators
  const intlRegex = /(\+\d{1,3}[\s.-](?:\(?\d{2,5}\)?[\s.-]?){2,4}\d{2,5})/g;
  while ((m = intlRegex.exec(visible)) !== null) {
    const normalized = normalizeCandidatePhone(m[1]);
    if (normalized) return normalized;
  }

  return undefined;
}

/**
 * Detects startup status, founding year, YC batch, and funding stage from text/source.
 */
export function extractStartupSignals(text?: string, source?: string): StartupSignals {
  const combined = text || '';
  const currentYear = new Date().getFullYear();

  let foundedYear: number | undefined;
  const foundedMatch = combined.match(
    /\b(?:founded|established|started|launched|incorporated)\s+(?:in\s+)?(20[12]\d)\b/i
  );
  if (foundedMatch?.[1]) {
    const yr = parseInt(foundedMatch[1], 10);
    if (yr >= 2015 && yr <= currentYear) {
      foundedYear = yr;
    }
  }

  let batch: string | undefined;
  const batchMatch = combined.match(/\b(?:YC|Y\s*Combinator)\s*([WSF]\d{2})\b/i);
  if (batchMatch?.[1]) {
    batch = `YC ${batchMatch[1].toUpperCase()}`;
    const shortYr = parseInt(batchMatch[1].slice(1), 10);
    const fullYr = 2000 + shortYr;
    if (!foundedYear && fullYr >= 2015 && fullYr <= currentYear) {
      foundedYear = fullYr;
    }
  }

  let fundingStage: string | undefined;
  if (/\bpre[\s-]?seed\b/i.test(combined)) fundingStage = 'Pre-Seed';
  else if (/\bseed[\s-]?(?:stage|round|funded|backed)\b|\bseed\s+startup\b/i.test(combined)) fundingStage = 'Seed';
  else if (/\bseries\s*a\b/i.test(combined)) fundingStage = 'Series A';
  else if (/\bseries\s*b\b/i.test(combined)) fundingStage = 'Series B';
  else if (/\bbootstrapped\b/i.test(combined)) fundingStage = 'Bootstrapped';
  else if (batch || /\by\s*combinator\b|\byc\s+backed\b/i.test(combined)) fundingStage = 'YC Backed';

  const startupSource = ['ycombinator', 'wellfound', 'ashby', 'workable'].includes(source || '');
  const startupKeyword =
    /\b(startup|early[\s-]stage|founding\s+engineer|pre[\s-]?seed|seed[\s-]stage|seed[\s-]round|yc\s*[wsf]\d{2}|y\s*combinator|newly\s+founded|recently\s+founded|angel[\s-]?backed)\b/i.test(
      combined
    );

  const isStartup = Boolean(startupSource || startupKeyword || batch || fundingStage);
  const isRecentlyFounded = Boolean(
    (foundedYear && foundedYear >= currentYear - 3) ||
      fundingStage === 'Pre-Seed' ||
      fundingStage === 'Seed' ||
      Boolean(batch) ||
      /\b(recently\s+founded|newly\s+founded|just\s+launched|founding\s+engineer|0\s*to\s*1|first\s+engineer)\b/i.test(
        combined
      )
  );

  return {
    isStartup,
    isRecentlyFounded,
    foundedYear,
    fundingStage,
    batch,
  };
}

/**
 * Extracts public LinkedIn, email, phone, career page, contact page, and startup signals from HTML.
 */
export function extractContactsFromHtml(html: string, baseUrl: string): ExtractedWebsiteContacts {
  const safeHtml = html || '';
  const linkedinUrl = extractLinkedinCompanyUrl(safeHtml);
  const contactEmail = extractBestContactEmail(safeHtml);
  const contactPhone = extractVerifiedPhone(safeHtml);

  // Extract meta description as clean tagline
  let tagline: string | undefined;
  const metaDesc =
    safeHtml.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{15,240})["']/i)?.[1] ||
    safeHtml.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']{15,240})["']/i)?.[1];
  if (metaDesc) {
    tagline = metaDesc.replace(/\s+/g, ' ').trim();
  }

  let careerPageUrl: string | undefined;
  let contactPageUrl: string | undefined;

  const linkRegex = /href=["']([^"'#]+)["']/gi;
  let m: RegExpExecArray | null;
  let originHost = '';
  try {
    originHost = new URL(baseUrl).hostname.toLowerCase();
  } catch {
    originHost = '';
  }

  while ((m = linkRegex.exec(safeHtml)) !== null) {
    const rawHref = m[1].trim();
    if (!rawHref || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:') || rawHref.startsWith('javascript:')) {
      continue;
    }

    let resolved: URL;
    try {
      resolved = new URL(rawHref, baseUrl);
    } catch {
      continue;
    }
    if (!['http:', 'https:'].includes(resolved.protocol)) continue;

    const lowerHref = resolved.href.toLowerCase();
    const isSameHost = originHost && resolved.hostname.toLowerCase() === originHost;

    if (
      !careerPageUrl &&
      (/\/(careers|jobs|join-us|hiring)\b/i.test(resolved.pathname) ||
        /boards(?:\.eu)?\.greenhouse\.io|jobs(?:\.eu)?\.lever\.co|jobs\.ashbyhq\.com|apply\.workable\.com/i.test(
          lowerHref
        ))
    ) {
      careerPageUrl = resolved.href;
    }

    if (!contactPageUrl && isSameHost && /\/(contact|contact-us|about|about-us)\b/i.test(resolved.pathname)) {
      contactPageUrl = resolved.href;
    }
  }

  const visibleText = safeHtml
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 6000);

  const signals = extractStartupSignals(`${tagline || ''} ${visibleText}`);

  return {
    website: deriveDirectCompanyWebsite(baseUrl),
    linkedinUrl,
    careerPageUrl,
    contactEmail,
    contactPhone,
    tagline,
    contactPageUrl,
    signals,
  };
}

