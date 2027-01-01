import axios from 'axios';
import mongoose from 'mongoose';
import {
  ICompanyResearchFact,
  ICompanyResearchProfile,
  IStartupProfile,
  IStartupVacancy,
  JobSource,
  ResearchFactStatus,
  StartupQuerySchema,
} from '@hirvanta/shared';
import { Job } from '../models/Job';
import { Company, ICompanyDocument } from '../models/Company';
import { CompanyNote } from '../models/CompanyNote';
import { JobDiscoveryService } from './JobDiscoveryService';
import { validateSafeExternalUrl } from '../utils/network';
import { resolveCompanyCareerPageUrl, toCompanySlug } from '../utils/companyLinks';
import {
  deriveDirectCompanyWebsite,
  deriveWebsiteFromEmail,
  extractBestContactEmail,
  extractContactsFromHtml,
  extractLinkedinCompanyUrl,
  extractStartupSignals,
  extractVerifiedPhone,
} from '../utils/startupExtraction';
import { logger } from '../utils/logger';

const STARTUP_PRIORITY_SOURCES: JobSource[] = [
  'ycombinator',
  'wellfound',
  'ashby',
  'workable',
  'remotive',
  'remoteok',
  'arbeitnow',
  'greenhouse',
  'lever',
  'career_page',
];

const STARTUP_FEED_SOURCES = new Set<string>([
  'ycombinator',
  'wellfound',
  'ashby',
  'workable',
  'remotive',
  'remoteok',
  'arbeitnow',
  'career_page',
]);

export interface StartupListResponse {
  startups: IStartupProfile[];
  stats: {
    totalStartups: number;
    totalOpenRoles: number;
    withEmailCount: number;
    withPhoneCount: number;
    withLinkedinCount: number;
    recentlyFoundedCount: number;
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

function matchesVacancyExperience(
  vacancy: IStartupVacancy,
  fresherOnly?: boolean,
  experienceYears?: number
): boolean {
  if (fresherOnly) {
    const isFresher =
      Boolean(vacancy.isFresherFriendly) ||
      ['fresher', 'internship', 'junior'].includes(vacancy.experienceLevel) ||
      (vacancy.minExperienceYears !== undefined && vacancy.minExperienceYears <= 1);
    if (!isFresher) return false;
  }

  if (experienceYears !== undefined) {
    const yoe = experienceYears;
    const fallbackLevels =
      yoe <= 1
        ? ['fresher', 'internship', 'junior']
        : yoe <= 4
        ? ['junior', 'mid']
        : yoe <= 8
        ? ['mid', 'senior']
        : ['senior', 'lead', 'executive'];

    if (yoe <= 1 && vacancy.isFresherFriendly) return true;
    if (vacancy.minExperienceYears !== undefined) {
      const withinMax =
        vacancy.maxExperienceYears === undefined ||
        vacancy.maxExperienceYears === null ||
        vacancy.maxExperienceYears >= yoe;
      return vacancy.minExperienceYears <= yoe && withinMax;
    }
    return fallbackLevels.includes(vacancy.experienceLevel);
  }

  return true;
}

const RESEARCH_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const inFlightResearch = new Map<string, Promise<ICompanyResearchProfile>>();

function normalizeDomainHost(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const u = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return undefined;
  }
}

function stripTags(text: string): string {
  return text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

export class StartupIntelligenceService {
  private discoveryService: JobDiscoveryService;

  constructor(discoveryService?: JobDiscoveryService) {
    this.discoveryService = discoveryService || new JobDiscoveryService();
  }

  /**
   * Fetches a public startup website (and optionally its /contact or /about page)
   * using SSRF-safe external URL checks and extracts verified public contact details.
   */
  public async enrichWebsiteContacts(websiteUrl: string): Promise<{
    website: string;
    linkedinUrl?: string;
    careerPageUrl?: string;
    contactEmail?: string;
    contactPhone?: string;
    tagline?: string;
    signals: ReturnType<typeof extractStartupSignals>;
  } | null> {
    const validation = await validateSafeExternalUrl(websiteUrl, {
      allowLoopbackInTest: true,
      resolveDns: true,
    });
    if (!validation.safe || !validation.parsed) {
      logger.debug(`Blocked unsafe startup website URL (${websiteUrl}): ${validation.reason}`);
      return null;
    }

    const fetchPage = async (targetUrl: string): Promise<string | null> => {
      try {
        const res = await axios.get<string>(targetUrl, {
          timeout: 6000,
          maxRedirects: 3,
          maxContentLength: 512 * 1024,
          responseType: 'text',
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; HirvantaBot/1.0; +https://hirvanta.ai)',
            Accept: 'text/html,application/xhtml+xml',
          },
          validateStatus: (status) => status >= 200 && status < 400,
        });
        return typeof res.data === 'string' ? res.data : null;
      } catch {
        return null;
      }
    };

    const html = await fetchPage(validation.parsed.href);
    if (!html) return null;

    const primary = extractContactsFromHtml(html, validation.parsed.href);
    let linkedinUrl = primary.linkedinUrl;
    let careerPageUrl = primary.careerPageUrl;
    let contactEmail = primary.contactEmail;
    let contactPhone = primary.contactPhone;
    const tagline = primary.tagline;
    let signals = primary.signals;

    // Follow up to 1 same-origin /contact or /about page if key contact details are still missing
    if ((!contactEmail || !contactPhone || !linkedinUrl) && primary.contactPageUrl) {
      const contactCheck = await validateSafeExternalUrl(primary.contactPageUrl, {
        allowLoopbackInTest: true,
        resolveDns: true,
      });
      if (contactCheck.safe && contactCheck.parsed) {
        const contactHtml = await fetchPage(contactCheck.parsed.href);
        if (contactHtml) {
          const secondary = extractContactsFromHtml(contactHtml, contactCheck.parsed.href);
          linkedinUrl = linkedinUrl || secondary.linkedinUrl;
          careerPageUrl = careerPageUrl || secondary.careerPageUrl;
          contactEmail = contactEmail || secondary.contactEmail;
          contactPhone = contactPhone || secondary.contactPhone;
          signals = {
            isStartup: signals.isStartup || secondary.signals.isStartup,
            isRecentlyFounded: signals.isRecentlyFounded || secondary.signals.isRecentlyFounded,
            foundedYear: signals.foundedYear || secondary.signals.foundedYear,
            fundingStage: signals.fundingStage || secondary.signals.fundingStage,
            batch: signals.batch || secondary.signals.batch,
          };
        }
      }
    }

    return {
      website: primary.website || `${validation.parsed.protocol}//${validation.parsed.hostname}`,
      linkedinUrl,
      careerPageUrl,
      contactEmail,
      contactPhone,
      tagline,
      signals,
    };
  }

  /**
   * Synchronizes optional public YC company metadata onto existing active Company records
   * without creating fabricated jobs.
   */
  public async syncYcCompanyMetadata(): Promise<number> {
    if (mongoose.connection.readyState !== 1) return 0;
    try {
      const response = await axios.get<any[]>('https://yc-oss.github.io/api/companies/hiring.json', {
        timeout: 6000,
        maxContentLength: 4 * 1024 * 1024,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HirvantaBot/1.0)' },
      });
      if (!Array.isArray(response.data)) return 0;

      const bySlug = new Map<string, any>();
      for (const item of response.data) {
        if (!item?.name) continue;
        const slug = toCompanySlug(String(item.name));
        if (slug) bySlug.set(slug, item);
      }

      const existingCompanies = await Company.find({ slug: { $in: Array.from(bySlug.keys()) } })
        .select('slug website tagline batch foundedYear')
        .lean();

      const ops: any[] = [];
      for (const comp of existingCompanies) {
        const yc = bySlug.get(comp.slug);
        if (!yc) continue;
        const batchLabel = yc.batch ? `YC ${String(yc.batch).toUpperCase()}` : undefined;
        const signals = extractStartupSignals(`${batchLabel || ''} ${yc.one_liner || ''}`, 'ycombinator');
        const ycWebsite = deriveDirectCompanyWebsite(yc.website);
        ops.push({
          updateOne: {
            filter: { slug: comp.slug },
            update: {
              $set: {
                isStartup: true,
                ...(signals.isRecentlyFounded ? { isRecentlyFounded: true } : {}),
                ...(signals.foundedYear && !comp.foundedYear ? { foundedYear: signals.foundedYear } : {}),
                ...(batchLabel && !comp.batch ? { batch: batchLabel } : {}),
                ...(yc.one_liner && !comp.tagline ? { tagline: String(yc.one_liner).slice(0, 220) } : {}),
                ...(ycWebsite && !comp.website ? { website: ycWebsite } : {}),
                ...(yc.stage ? { fundingStage: String(yc.stage) } : { fundingStage: 'YC Backed' }),
              },
              $addToSet: { contactSources: 'yc_oss' },
            },
          },
        });
      }

      if (ops.length > 0) {
        await Company.bulkWrite(ops, { ordered: false }).catch(() => {});
      }
      return ops.length;
    } catch (err: any) {
      logger.debug(`YC company metadata sync notice: ${err.message}`);
      return 0;
    }
  }

  /**
   * Runs live discovery across startup-friendly connectors, syncs metadata, and enriches
   * top startup websites with missing LinkedIn, email, or phone details.
   */
  public async discoverAndEnrichStartups(searchPrefs?: { keywords?: string; location?: string }): Promise<{
    totalDiscovered: number;
    totalNew: number;
    enrichedCount: number;
    ycMetadataMatched: number;
  }> {
    const discovery = await this.discoveryService.discoverAllJobs(STARTUP_PRIORITY_SOURCES, searchPrefs);
    const ycMetadataMatched = await this.syncYcCompanyMetadata();
    const enrichedCount = await this.enrichPendingStartups(8);

    return {
      totalDiscovered: discovery.totalDiscovered,
      totalNew: discovery.totalNew,
      enrichedCount,
      ycMetadataMatched,
    };
  }

  /**
   * Enriches up to `limit` startup Company records that have a website (or resolvable domain)
   * and have not yet been website-crawled for contacts.
   */
  public async enrichPendingStartups(limit = 8): Promise<number> {
    if (mongoose.connection.readyState !== 1) return 0;

    const candidates = await Company.find({
      isStartup: true,
      contactEnrichedAt: { $exists: false },
      $or: [
        { website: { $exists: true, $ne: '' } },
        { contactEmail: { $exists: true, $ne: '' } },
      ],
    })
      .sort({ latestJobDiscoveredAt: -1, activeJobCount: -1 })
      .limit(limit)
      .lean();

    let enriched = 0;
    for (const comp of candidates) {
      try {
        const result = await this.enrichStartupBySlug(comp.slug);
        if (result) enriched++;
      } catch {
        // Continue enriching remaining candidates
      }
    }
    return enriched;
  }

  /**
   * Enriches a single startup (by slug) from its public website and active job postings,
   * persisting verified LinkedIn URL, email, phone, and startup metadata.
   */
  public async enrichStartupBySlug(slug: string): Promise<IStartupProfile | null> {
    const normalizedSlug = toCompanySlug(slug);
    if (!normalizedSlug) return null;

    const activeJobs = await Job.find({ isExpired: false })
      .select(
        'title company location country workplaceType employmentType experienceLevel salaryMin salaryMax salaryCurrency salaryLpaMin salaryLpaMax skillsRequired applicationUrl applicationMethod source postingDate discoveredAt employerVerified isFresherFriendly description companyWebsite companyLinkedinUrl contactEmail contactPhone companyPhone'
      )
      .sort({ discoveredAt: -1 })
      .limit(1500)
      .lean();

    const matchedJobs = activeJobs.filter((j) => toCompanySlug(j.company) === normalizedSlug);
    const existingCompany = await Company.findOne({ slug: normalizedSlug }).lean();

    if (!existingCompany && matchedJobs.length === 0) {
      return null;
    }

    const companyName = existingCompany?.name || matchedJobs[0]?.company || normalizedSlug;
    let website = existingCompany?.website;
    let linkedinUrl = existingCompany?.linkedinUrl;
    let careerPageUrl = existingCompany?.careerPageUrl;
    let contactEmail = existingCompany?.contactEmail;
    let contactPhone = existingCompany?.contactPhone;
    let tagline = existingCompany?.tagline;
    let foundedYear = existingCompany?.foundedYear;
    let fundingStage = existingCompany?.fundingStage;
    let batch = existingCompany?.batch;
    let isStartup = Boolean(existingCompany?.isStartup);
    let isRecentlyFounded = Boolean(existingCompany?.isRecentlyFounded);

    for (const job of matchedJobs) {
      if (!website) {
        website =
          deriveDirectCompanyWebsite(job.companyWebsite) ||
          deriveDirectCompanyWebsite(job.applicationUrl) ||
          deriveWebsiteFromEmail(job.contactEmail);
      }
      if (!linkedinUrl) {
        linkedinUrl = job.companyLinkedinUrl || extractLinkedinCompanyUrl(job.description);
      }
      if (!contactEmail) {
        contactEmail = job.contactEmail || extractBestContactEmail(job.description);
      }
      if (!contactPhone) {
        contactPhone = job.contactPhone || job.companyPhone || extractVerifiedPhone(job.description);
      }
      if (!careerPageUrl) {
        careerPageUrl = resolveCompanyCareerPageUrl(job, existingCompany);
      }
      const sig = extractStartupSignals(`${job.title} ${job.description}`, job.source);
      if (sig.isStartup) isStartup = true;
      if (sig.isRecentlyFounded) isRecentlyFounded = true;
      if (!foundedYear && sig.foundedYear) foundedYear = sig.foundedYear;
      if (!fundingStage && sig.fundingStage) fundingStage = sig.fundingStage;
      if (!batch && sig.batch) batch = sig.batch;
    }

    const contactSources = new Set<string>(existingCompany?.contactSources || []);
    if (website) {
      const crawled = await this.enrichWebsiteContacts(website);
      if (crawled) {
        contactSources.add('company_website');
        website = crawled.website || website;
        linkedinUrl = linkedinUrl || crawled.linkedinUrl;
        careerPageUrl = careerPageUrl || crawled.careerPageUrl;
        contactEmail = contactEmail || crawled.contactEmail;
        contactPhone = contactPhone || crawled.contactPhone;
        tagline = tagline || crawled.tagline;
        if (crawled.signals.isStartup) isStartup = true;
        if (crawled.signals.isRecentlyFounded) isRecentlyFounded = true;
        if (!foundedYear && crawled.signals.foundedYear) foundedYear = crawled.signals.foundedYear;
        if (!fundingStage && crawled.signals.fundingStage) fundingStage = crawled.signals.fundingStage;
        if (!batch && crawled.signals.batch) batch = crawled.signals.batch;
      }
    }

    if (mongoose.connection.readyState === 1) {
      await Company.findOneAndUpdate(
        { slug: normalizedSlug },
        {
          $set: {
            name: companyName,
            ...(website ? { website } : {}),
            ...(linkedinUrl ? { linkedinUrl } : {}),
            ...(careerPageUrl ? { careerPageUrl } : {}),
            ...(contactEmail ? { contactEmail } : {}),
            ...(contactPhone ? { contactPhone } : {}),
            ...(tagline ? { tagline } : {}),
            ...(foundedYear ? { foundedYear } : {}),
            ...(fundingStage ? { fundingStage } : {}),
            ...(batch ? { batch } : {}),
            isStartup,
            isRecentlyFounded,
            contactEnrichedAt: new Date(),
            contactSources: Array.from(contactSources),
            activeJobCount: matchedJobs.length,
          },
        },
        { upsert: true, new: true }
      );

      // Propagate verified contacts back to active Job documents for this startup
      if (matchedJobs.length > 0 && (website || linkedinUrl || contactEmail || contactPhone)) {
        const jobIds = matchedJobs.map((j) => j._id);
        await Job.updateMany(
          { _id: { $in: jobIds } },
          {
            $set: {
              ...(website ? { companyWebsite: website } : {}),
              ...(linkedinUrl ? { companyLinkedinUrl: linkedinUrl } : {}),
              ...(contactEmail ? { contactEmail } : {}),
              ...(contactPhone ? { contactPhone } : {}),
            },
          }
        ).catch(() => {});
      }
    }

    const listResult = await this.listStartupsWithVacancies({ query: companyName, limit: 60 });
    return listResult.startups.find((s) => s.slug === normalizedSlug) || null;
  }

  /**
   * Lists startups with active open vacancies, grouped by company, with direct Website,
   * LinkedIn, Career URL, Email, Phone, and quick-apply vacancy metadata.
   */
  public async listStartupsWithVacancies(rawQuery: Record<string, any> = {}): Promise<StartupListResponse> {
    const query = StartupQuerySchema.parse(rawQuery);

    const activeJobs = await Job.find({ isExpired: false })
      .select(
        'title company location country workplaceType employmentType experienceLevel experienceRequirement minExperienceYears maxExperienceYears salaryMin salaryMax salaryCurrency salaryLpaMin salaryLpaMax skillsRequired applicationUrl applicationMethod source postingDate discoveredAt employerVerified isFresherFriendly description companyId companyWebsite companyLinkedinUrl companyPhone contactPhone contactEmail'
      )
      .sort({ discoveredAt: -1 })
      .limit(2000)
      .lean();

    const slugs = Array.from(new Set(activeJobs.map((j) => toCompanySlug(j.company)).filter(Boolean)));
    const companies =
      slugs.length > 0 && mongoose.connection.readyState === 1
        ? await Company.find({ slug: { $in: slugs } }).lean().catch(() => [])
        : [];
    const companyBySlug = new Map<string, any>();
    for (const c of companies) {
      if (c.slug) companyBySlug.set(c.slug, c);
    }

    const grouped = new Map<string, { companyDoc?: any; jobs: any[] }>();
    for (const job of activeJobs) {
      const slug = toCompanySlug(job.company);
      if (!slug) continue;
      const bucket = grouped.get(slug) || { companyDoc: companyBySlug.get(slug), jobs: [] };
      bucket.jobs.push(job);
      grouped.set(slug, bucket);
    }

    const allStartups: IStartupProfile[] = [];
    for (const [slug, { companyDoc, jobs }] of grouped.entries()) {
      let website = companyDoc?.website;
      let linkedinUrl = companyDoc?.linkedinUrl;
      let careerPageUrl = companyDoc?.careerPageUrl;
      let contactEmail = companyDoc?.contactEmail;
      let contactPhone = companyDoc?.contactPhone;
      let foundedYear = companyDoc?.foundedYear;
      let fundingStage = companyDoc?.fundingStage;
      let batch = companyDoc?.batch;
      let isStartup = Boolean(companyDoc?.isStartup);
      let isRecentlyFounded = Boolean(companyDoc?.isRecentlyFounded);
      let isIndiaHiring = Boolean(companyDoc?.isIndiaHiring);

      const locationsSet = new Set<string>();
      const sourcesSet = new Set<string>();
      let latestDiscovered: Date | undefined = companyDoc?.latestJobDiscoveredAt
        ? new Date(companyDoc.latestJobDiscoveredAt)
        : undefined;

      const vacancies: IStartupVacancy[] = [];
      for (const j of jobs) {
        sourcesSet.add(j.source);
        if (j.location) locationsSet.add(j.location);
        if (j.country === 'India' || /india|bengaluru|bangalore|hyderabad|pune|mumbai|delhi|noida|gurgaon/i.test(j.location || '')) {
          isIndiaHiring = true;
        }
        const discDate = j.discoveredAt ? new Date(j.discoveredAt) : undefined;
        if (discDate && (!latestDiscovered || discDate > latestDiscovered)) {
          latestDiscovered = discDate;
        }

        if (!website) {
          website =
            deriveDirectCompanyWebsite(j.companyWebsite) ||
            deriveDirectCompanyWebsite(j.applicationUrl) ||
            deriveWebsiteFromEmail(j.contactEmail);
        }
        if (!linkedinUrl) {
          linkedinUrl = j.companyLinkedinUrl || extractLinkedinCompanyUrl(j.description);
        }
        if (!contactEmail) {
          contactEmail = j.contactEmail || extractBestContactEmail(j.description);
        }
        if (!contactPhone) {
          contactPhone = j.contactPhone || j.companyPhone || extractVerifiedPhone(j.description);
        }
        if (!careerPageUrl) {
          careerPageUrl = resolveCompanyCareerPageUrl(j, companyDoc);
        }

        const sig = extractStartupSignals(`${j.title} ${j.description}`, j.source);
        if (sig.isStartup || STARTUP_FEED_SOURCES.has(j.source)) {
          isStartup = true;
        }
        if (sig.isRecentlyFounded) isRecentlyFounded = true;
        if (!foundedYear && sig.foundedYear) foundedYear = sig.foundedYear;
        if (!fundingStage && sig.fundingStage) fundingStage = sig.fundingStage;
        if (!batch && sig.batch) batch = sig.batch;

        vacancies.push({
          _id: String(j._id),
          title: j.title,
          location: j.location,
          country: j.country,
          workplaceType: j.workplaceType,
          employmentType: j.employmentType,
          experienceLevel: j.experienceLevel,
          experienceRequirement: j.experienceRequirement,
          minExperienceYears: j.minExperienceYears,
          maxExperienceYears: j.maxExperienceYears,
          salaryMin: j.salaryMin,
          salaryMax: j.salaryMax,
          salaryCurrency: j.salaryCurrency,
          salaryLpaMin: j.salaryLpaMin,
          salaryLpaMax: j.salaryLpaMax,
          skillsRequired: Array.isArray(j.skillsRequired) ? j.skillsRequired : [],
          applicationUrl: j.applicationUrl,
          applicationMethod: j.applicationMethod || 'playwright_browser',
          source: j.source,
          postingDate: j.postingDate ? new Date(j.postingDate).toISOString() : undefined,
          discoveredAt: discDate ? discDate.toISOString() : new Date().toISOString(),
          employerVerified: j.employerVerified,
          isFresherFriendly: j.isFresherFriendly,
        });
      }

      if (!isStartup) continue;

      allStartups.push({
        slug,
        name: companyDoc?.name || jobs[0]?.company || slug,
        tagline: companyDoc?.tagline,
        website,
        linkedinUrl,
        careerPageUrl,
        contactEmail,
        contactPhone,
        foundedYear,
        fundingStage,
        batch,
        isStartup,
        isRecentlyFounded,
        isIndiaHiring,
        headquarters: companyDoc?.headquarters,
        locations: Array.from(locationsSet).slice(0, 6),
        sources: Array.from(sourcesSet),
        contactSources: Array.isArray(companyDoc?.contactSources) ? companyDoc.contactSources : [],
        contactEnrichedAt: companyDoc?.contactEnrichedAt
          ? new Date(companyDoc.contactEnrichedAt).toISOString()
          : undefined,
        latestJobDiscoveredAt: latestDiscovered ? latestDiscovered.toISOString() : undefined,
        activeJobCount: vacancies.length,
        vacancies,
      });
    }

    // Apply user filters (including vacancy-level YOE & workplace filtering)
    const hasVacancyFilter =
      Boolean(query.fresherOnly) ||
      query.experienceYears !== undefined ||
      Boolean(query.workplaceType && query.workplaceType !== 'any');

    const filtered: IStartupProfile[] = [];
    for (const s of allStartups) {
      if (query.recentlyFoundedOnly && !s.isRecentlyFounded) continue;
      if (query.hasContactOnly && !s.contactEmail && !s.contactPhone) continue;
      if (
        query.indiaFirst &&
        !s.isIndiaHiring &&
        !s.vacancies.some((v) => v.workplaceType === 'remote' && v.country === 'Worldwide')
      ) {
        continue;
      }
      if (query.stage) {
        const st = query.stage.toLowerCase();
        const combinedStage = `${s.fundingStage || ''} ${s.batch || ''}`.toLowerCase();
        if (!combinedStage.includes(st)) continue;
      }

      const matchingVacancies = hasVacancyFilter
        ? s.vacancies.filter((v) => {
            if (query.workplaceType && query.workplaceType !== 'any' && v.workplaceType !== query.workplaceType) {
              return false;
            }
            return matchesVacancyExperience(v, query.fresherOnly, query.experienceYears);
          })
        : s.vacancies;

      if (matchingVacancies.length === 0) continue;

      if (query.query) {
        const q = query.query.toLowerCase();
        const matchesCompany =
          s.name.toLowerCase().includes(q) ||
          (s.tagline || '').toLowerCase().includes(q) ||
          (s.batch || '').toLowerCase().includes(q) ||
          (s.fundingStage || '').toLowerCase().includes(q) ||
          s.locations.some((l) => l.toLowerCase().includes(q));
        const matchesVacancy = matchingVacancies.some(
          (v) =>
            v.title.toLowerCase().includes(q) ||
            v.skillsRequired.some((sk) => sk.toLowerCase().includes(q))
        );
        if (!matchesCompany && !matchesVacancy) continue;
      }

      filtered.push({
        ...s,
        activeJobCount: matchingVacancies.length,
        vacancies: matchingVacancies,
      });
    }

    // Sort according to user preference
    filtered.sort((a, b) => {
      if (query.sortBy === 'recently_founded') {
        if (a.isRecentlyFounded !== b.isRecentlyFounded) return a.isRecentlyFounded ? -1 : 1;
        const yrDiff = (b.foundedYear || 0) - (a.foundedYear || 0);
        if (yrDiff !== 0) return yrDiff;
      } else if (query.sortBy === 'most_openings') {
        const countDiff = b.activeJobCount - a.activeJobCount;
        if (countDiff !== 0) return countDiff;
      }
      const aTime = a.latestJobDiscoveredAt ? new Date(a.latestJobDiscoveredAt).getTime() : 0;
      const bTime = b.latestJobDiscoveredAt ? new Date(b.latestJobDiscoveredAt).getTime() : 0;
      return bTime - aTime;
    });

    const stats = {
      totalStartups: filtered.length,
      totalOpenRoles: filtered.reduce((acc, s) => acc + s.activeJobCount, 0),
      withEmailCount: filtered.filter((s) => Boolean(s.contactEmail)).length,
      withPhoneCount: filtered.filter((s) => Boolean(s.contactPhone)).length,
      withLinkedinCount: filtered.filter((s) => Boolean(s.linkedinUrl)).length,
      recentlyFoundedCount: filtered.filter((s) => s.isRecentlyFounded).length,
    };

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / query.limit));
    const safePage = Math.min(query.page, totalPages);
    const startIdx = (safePage - 1) * query.limit;
    const startups = filtered.slice(startIdx, startIdx + query.limit);

    return {
      startups,
      stats,
      pagination: {
        page: safePage,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  }

  public async resolveCompanyForResearch(params: {
    companyId?: string;
    jobId?: string;
    domain?: string;
    slug?: string;
  }): Promise<ICompanyDocument | null> {
    if (params.companyId && mongoose.Types.ObjectId.isValid(params.companyId)) {
      const byId = await Company.findById(params.companyId);
      if (byId) return byId;
    }

    if (params.jobId && mongoose.Types.ObjectId.isValid(params.jobId)) {
      const job = await Job.findById(params.jobId).lean();
      if (job) {
        if (job.companyId) {
          const byJobCompanyId = await Company.findById(job.companyId);
          if (byJobCompanyId) return byJobCompanyId;
        }
        const jobDomain = normalizeDomainHost(job.companyWebsite);
        if (jobDomain) {
          const byDomain = await Company.findOne({ domain: jobDomain });
          if (byDomain) return byDomain;
        }
        const slug = toCompanySlug(job.company);
        if (slug) {
          const bySlug = await Company.findOne({ slug });
          if (bySlug) return bySlug;
        }
      }
    }

    const normDomain = normalizeDomainHost(params.domain);
    if (normDomain) {
      const byDomain = await Company.findOne({ domain: normDomain });
      if (byDomain) return byDomain;
    }

    if (params.slug) {
      return Company.findOne({ slug: toCompanySlug(params.slug) });
    }

    return null;
  }

  public async getCompanyResearch(
    params: { companyId?: string; jobId?: string; domain?: string; slug?: string },
    options: { forceRefresh?: boolean; now?: Date } = {}
  ): Promise<ICompanyResearchProfile | null> {
    const company = await this.resolveCompanyForResearch(params);
    if (!company) return null;

    const now = options.now || new Date();
    const cache = company.researchCache;
    if (
      !options.forceRefresh &&
      cache?.data &&
      cache.expiresAt &&
      new Date(cache.expiresAt).getTime() > now.getTime()
    ) {
      return {
        ...(cache.data as ICompanyResearchProfile),
        cacheStatus: 'fresh',
      };
    }

    const key = company._id.toString();
    const existingInFlight = inFlightResearch.get(key);
    if (existingInFlight) {
      return existingInFlight;
    }

    const work = this.computeCompanyResearch(company, now, cache)
      .finally(() => {
        inFlightResearch.delete(key);
      });

    inFlightResearch.set(key, work);
    return work;
  }

  private async computeCompanyResearch(
    company: ICompanyDocument,
    now: Date,
    staleCache?: ICompanyDocument['researchCache']
  ): Promise<ICompanyResearchProfile> {
    const retrievedAt = now.toISOString();
    const companyIdStr = company._id.toString();

    // Query openings scoped strictly to this company identity (companyId or verified domain/slug)
    const openingFilter: Record<string, any> = { isExpired: { $ne: true } };
    if (company.domain) {
      openingFilter.$or = [
        { companyId: company._id },
        { companyWebsite: { $regex: company.domain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } },
      ];
    } else {
      openingFilter.$or = [
        { companyId: company._id },
        { company: company.name },
      ];
    }

    const openingDocs = await Job.find(openingFilter)
      .sort({ discoveredAt: -1 })
      .limit(10)
      .select('_id title location source applicationUrl discoveredAt')
      .lean();

    const openings = openingDocs.map((j: any) => ({
      _id: j._id.toString(),
      title: j.title,
      location: j.location || 'Not specified',
      source: j.source,
      applicationUrl: j.applicationUrl,
      discoveredAt: j.discoveredAt ? new Date(j.discoveredAt).toISOString() : retrievedAt,
    }));

    // Attempt permitted public fetch from official website if available
    let fetchedMeta: { title?: string; description?: string; keywords?: string; sourceUrl?: string } | null = null;
    let providerUnavailableReason: string | undefined;

    if (company.website) {
      try {
        const urlCheck = await validateSafeExternalUrl(company.website, {
          allowLoopbackInTest: true,
          resolveDns: process.env.NODE_ENV !== 'test',
        });
        if (!urlCheck.safe) {
          providerUnavailableReason = urlCheck.reason || 'Company website URL failed safety validation.';
        } else {
          const resp = await axios.get(company.website, {
            timeout: 4500,
            maxContentLength: 512 * 1024,
            responseType: 'text',
            validateStatus: (s) => s >= 200 && s < 400,
          });
          const html = typeof resp.data === 'string' ? resp.data : '';
          const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
          const descMatch =
            html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
            html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);
          const kwMatch =
            html.match(/<meta[^>]+name=["']keywords["'][^>]+content=["']([^"']+)["']/i);
          fetchedMeta = {
            title: titleMatch ? stripTags(titleMatch[1]).slice(0, 140) : undefined,
            description: descMatch ? stripTags(descMatch[1]).slice(0, 400) : undefined,
            keywords: kwMatch ? stripTags(kwMatch[1]).slice(0, 200) : undefined,
            sourceUrl: company.website,
          };
        }
      } catch (err: any) {
        providerUnavailableReason = `Public company connector unavailable (${err?.message || 'network error'}).`;
      }
    } else {
      providerUnavailableReason = 'No official company website URL on file.';
    }

    // If provider failed and we have a stale cache, return stale cache with explicit stale markers
    if (providerUnavailableReason && staleCache?.data) {
      const staleData = staleCache.data as ICompanyResearchProfile;
      const markStale = (fact: ICompanyResearchFact): ICompanyResearchFact =>
        fact.status === 'verified' ? { ...fact, status: 'stale' } : fact;

      return {
        ...staleData,
        openings,
        overview: markStale(staleData.overview),
        industry: markStale(staleData.industry),
        products: markStale(staleData.products),
        cacheStatus: 'stale',
        providerUnavailableReason,
      };
    }

    // Build facts with sourceUrl + retrievedAt + conflict detection
    const storedOverview = company.tagline?.trim();
    const fetchedOverview = fetchedMeta?.description?.trim();
    const primarySourceUrl = company.website || company.careerPageUrl || company.linkedinUrl;

    let overviewFact: ICompanyResearchFact;
    if (storedOverview && fetchedOverview && storedOverview.toLowerCase() !== fetchedOverview.toLowerCase()) {
      overviewFact = {
        key: 'overview',
        label: 'Company Overview',
        value: fetchedOverview,
        status: 'conflicting',
        sourceUrl: fetchedMeta?.sourceUrl,
        retrievedAt,
        conflictingValues: [
          { value: fetchedOverview, sourceUrl: fetchedMeta?.sourceUrl, retrievedAt },
          { value: storedOverview, sourceUrl: primarySourceUrl, retrievedAt: company.updatedAt?.toISOString() || retrievedAt },
        ],
      };
    } else if (fetchedOverview || storedOverview) {
      overviewFact = {
        key: 'overview',
        label: 'Company Overview',
        value: fetchedOverview || storedOverview || null,
        status: 'verified',
        sourceUrl: fetchedOverview ? fetchedMeta?.sourceUrl : primarySourceUrl,
        retrievedAt,
      };
    } else {
      overviewFact = {
        key: 'overview',
        label: 'Company Overview',
        value: null,
        status: 'unknown',
      };
    }

    const industryVal = fetchedMeta?.keywords || (company.isStartup ? 'Technology / Startup' : null);
    const industryFact: ICompanyResearchFact = industryVal
      ? {
          key: 'industry',
          label: 'Industry & Focus',
          value: industryVal,
          status: fetchedMeta?.keywords ? 'verified' : 'stale',
          sourceUrl: fetchedMeta?.keywords ? fetchedMeta.sourceUrl : primarySourceUrl,
          retrievedAt,
        }
      : {
          key: 'industry',
          label: 'Industry & Focus',
          value: null,
          status: 'unknown',
        };

    const productsVal = fetchedMeta?.title || (company.tagline ? `${company.name}: ${company.tagline}` : null);
    const productsFact: ICompanyResearchFact = productsVal
      ? {
          key: 'products',
          label: 'Products & Services',
          value: productsVal,
          status: fetchedMeta?.title ? 'verified' : 'stale',
          sourceUrl: fetchedMeta?.title ? fetchedMeta.sourceUrl : primarySourceUrl,
          retrievedAt,
        }
      : {
          key: 'products',
          label: 'Products & Services',
          value: null,
          status: 'unknown',
        };

    const recentDevelopments: ICompanyResearchProfile['recentDevelopments'] = [];
    if (company.batch) {
      recentDevelopments.push({
        title: `Accelerator / Cohort: ${company.batch}`,
        summary: `Listed in ${company.batch} cohort.`,
        sourceUrl: primarySourceUrl,
        retrievedAt,
        status: primarySourceUrl ? 'verified' : 'stale',
      });
    }
    if (openings.length > 0) {
      recentDevelopments.push({
        title: `Active hiring (${openings.length} verified open role${openings.length === 1 ? '' : 's'})`,
        summary: `Latest role discovered: ${openings[0].title}.`,
        sourceUrl: openings[0].applicationUrl,
        retrievedAt: openings[0].discoveredAt,
        status: 'verified',
      });
    }

    const interviewQuestions: ICompanyResearchProfile['interviewQuestions'] = [
      {
        question: `Why are you interested in ${company.name}'s current product and engineering direction?`,
        category: 'company_motivation',
        sourceUrl: primarySourceUrl,
        retrievedAt,
      },
      ...(openings[0]
        ? [
            {
              question: `Walk through a system or project relevant to the ${openings[0].title} role.`,
              category: 'role_specific',
              sourceUrl: openings[0].applicationUrl,
              retrievedAt: openings[0].discoveredAt,
            },
          ]
        : []),
    ];

    const expiresAt = new Date(now.getTime() + RESEARCH_CACHE_TTL_MS);
    const profile: ICompanyResearchProfile = {
      companyId: companyIdStr,
      name: company.name,
      slug: company.slug,
      domain: company.domain,
      verificationStatus: company.verificationStatus,
      overview: overviewFact,
      industry: industryFact,
      products: productsFact,
      recentDevelopments,
      interviewQuestions,
      openings,
      cacheStatus: providerUnavailableReason && !fetchedMeta ? 'unavailable' : 'fresh',
      cachedAt: retrievedAt,
      expiresAt: expiresAt.toISOString(),
      ...(providerUnavailableReason ? { providerUnavailableReason } : {}),
    };

    await Company.updateOne(
      { _id: company._id },
      {
        $set: {
          researchCache: {
            data: profile,
            cachedAt: now,
            expiresAt,
            lastError: providerUnavailableReason,
          },
        },
      }
    ).catch(() => {});

    return profile;
  }

  public async getCandidateNote(companyId: string, userId: string): Promise<string> {
    const doc = await CompanyNote.findOne({ companyId, userId }).lean();
    return doc?.content || '';
  }

  public async saveCandidateNote(
    companyId: string,
    userId: string,
    organizationId: string | undefined,
    content: string
  ): Promise<{ content: string; updatedAt: string }> {
    const doc = await CompanyNote.findOneAndUpdate(
      { companyId, userId },
      {
        $set: {
          organizationId:
            organizationId && mongoose.Types.ObjectId.isValid(organizationId)
              ? new mongoose.Types.ObjectId(organizationId)
              : undefined,
          content: content.slice(0, 4000),
        },
      },
      { upsert: true, new: true }
    );
    return {
      content: doc.content,
      updatedAt: doc.updatedAt.toISOString(),
    };
  }
}

