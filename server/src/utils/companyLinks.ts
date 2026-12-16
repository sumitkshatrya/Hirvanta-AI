/**
 * Resolves the direct company career / official ATS board URL from job and company records.
 * Never fabricates external domains; derives only from stored URLs, ATS board tokens, or company websites.
 */
export function resolveCompanyCareerPageUrl(
  job: {
    source?: string;
    applicationUrl?: string;
    companyWebsite?: string;
    companyLinkedinUrl?: string;
    rawData?: Record<string, any>;
  } | null | undefined,
  company?: {
    careerPageUrl?: string;
    website?: string;
    atsProvider?: string;
    atsBoardSlug?: string;
  } | null
): string | undefined {
  if (company?.careerPageUrl) {
    return company.careerPageUrl;
  }

  const appUrl = job?.applicationUrl || '';
  const source = job?.source || company?.atsProvider || '';
  const slugFromRaw = job?.rawData?.boardToken || job?.rawData?.companySlug || company?.atsBoardSlug;

  if (source === 'greenhouse') {
    const match = appUrl.match(/https?:\/\/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/([^/?#]+)/i);
    const slug = match?.[1] || slugFromRaw;
    if (slug) return `https://boards.greenhouse.io/${slug}`;
  }

  if (source === 'lever') {
    const match = appUrl.match(/https?:\/\/jobs(?:\.eu)?\.lever\.co\/([^/?#]+)/i);
    const slug = match?.[1] || slugFromRaw;
    if (slug) return `https://jobs.lever.co/${slug}`;
  }

  if (source === 'ashby') {
    const match = appUrl.match(/https?:\/\/jobs\.ashbyhq\.com\/([^/?#]+)/i);
    const slug = match?.[1] || slugFromRaw;
    if (slug) return `https://jobs.ashbyhq.com/${slug}`;
  }

  if (source === 'workable') {
    const match = appUrl.match(/https?:\/\/apply\.workable\.com\/([^/?#]+)/i);
    const slug = match?.[1] || slugFromRaw;
    if (slug) return `https://apply.workable.com/${slug}`;
  }

  if (source === 'ycombinator') {
    const match = appUrl.match(/https?:\/\/(?:www\.)?(?:workatastartup\.com|ycombinator\.com)\/companies\/([^/?#]+)/i);
    if (match?.[1]) {
      return `https://www.workatastartup.com/companies/${match[1]}`;
    }
  }

  if (company?.website) return company.website;
  if (job?.companyWebsite) return job.companyWebsite;

  if (source === 'career_page' && appUrl) {
    try {
      const parsed = new URL(appUrl);
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      // Ignore malformed URL
    }
  }

  if (job?.companyLinkedinUrl) return job.companyLinkedinUrl;
  return undefined;
}

export function toCompanySlug(name?: string): string {
  if (!name) return '';
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
