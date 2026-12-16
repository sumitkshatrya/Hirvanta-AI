import { sanitizeHttpUrl } from './url';

/**
 * Formats a job source key into a human-readable platform name.
 */
export function formatJobSourceLabel(source?: string): string {
  if (!source) return 'Unknown Source';
  const map: Record<string, string> = {
    greenhouse: 'Greenhouse ATS',
    lever: 'Lever ATS',
    ashby: 'Ashby ATS',
    workable: 'Workable ATS',
    linkedin: 'LinkedIn',
    remotive: 'Remotive',
    arbeitnow: 'Arbeitnow',
    jobicy: 'Jobicy',
    remoteok: 'RemoteOK',
    weworkremotely: 'WeWorkRemotely',
    ycombinator: 'YC / Hacker News',
    wellfound: 'Wellfound',
    internshala: 'Internshala',
    career_page: 'Company Career Page',
    licensed_api: 'Licensed Partner API',
    manual: 'Manual Entry',
  };
  return map[source] || source.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Resolves the sanitized original job posting URL (where the job was posted).
 */
export function getJobPostUrl(job?: any): string | undefined {
  return sanitizeHttpUrl(job?.applicationUrl);
}

/**
 * Resolves the sanitized direct company career / ATS board URL.
 */
export function getCompanyDirectUrl(job?: any): string | undefined {
  if (!job) return undefined;
  const direct = sanitizeHttpUrl(job.companyCareerPageUrl) || sanitizeHttpUrl(job.companyWebsite);
  if (direct) return direct;

  const appUrl = job.applicationUrl || '';
  if (job.source === 'greenhouse') {
    const m = appUrl.match(/https?:\/\/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/([^/?#]+)/i);
    if (m?.[1]) return sanitizeHttpUrl(`https://boards.greenhouse.io/${m[1]}`);
  }
  if (job.source === 'lever') {
    const m = appUrl.match(/https?:\/\/jobs(?:\.eu)?\.lever\.co\/([^/?#]+)/i);
    if (m?.[1]) return sanitizeHttpUrl(`https://jobs.lever.co/${m[1]}`);
  }
  if (job.source === 'ashby') {
    const m = appUrl.match(/https?:\/\/jobs\.ashbyhq\.com\/([^/?#]+)/i);
    if (m?.[1]) return sanitizeHttpUrl(`https://jobs.ashbyhq.com/${m[1]}`);
  }
  if (job.source === 'workable') {
    const m = appUrl.match(/https?:\/\/apply\.workable\.com\/([^/?#]+)/i);
    if (m?.[1]) return sanitizeHttpUrl(`https://apply.workable.com/${m[1]}`);
  }
  return sanitizeHttpUrl(job.companyLinkedinUrl);
}
