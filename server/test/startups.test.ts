import http from 'http';
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  deriveDirectCompanyWebsite,
  deriveWebsiteFromEmail,
  extractBestContactEmail,
  extractContactsFromHtml,
  extractLinkedinCompanyUrl,
  extractStartupSignals,
  extractVerifiedPhone,
} from '../src/utils/startupExtraction';
import { StartupIntelligenceService } from '../src/services/StartupIntelligenceService';
import { Job } from '../src/models/Job';
import { Company } from '../src/models/Company';

describe('Startup Extraction & StartupIntelligenceService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('extracts LinkedIn URL, prioritized hiring email, verified phone, and startup signals from HTML', () => {
    const html = `
      <html>
        <head>
          <meta name="description" content="AI copilot founded in 2025, YC W25 Seed startup building developer workflows." />
        </head>
        <body>
          <p>Contact us at <a href="mailto:info@novastack.ai">info@novastack.ai</a> or reach our founders directly at founders@novastack.ai</p>
          <p>Phone: +91 98765-43210</p>
          <a href="https://www.linkedin.com/company/novastack-ai/">LinkedIn</a>
          <a href="/careers">Careers</a>
          <a href="/contact">Contact Us</a>
        </body>
      </html>
    `;

    const extracted = extractContactsFromHtml(html, 'https://novastack.ai');
    expect(extracted.website).toBe('https://novastack.ai');
    expect(extracted.linkedinUrl).toBe('https://www.linkedin.com/company/novastack-ai');
    expect(extracted.contactEmail).toBe('founders@novastack.ai');
    expect(extracted.contactPhone).toBe('+91 98765-43210');
    expect(extracted.careerPageUrl).toBe('https://novastack.ai/careers');
    expect(extracted.contactPageUrl).toBe('https://novastack.ai/contact');
    expect(extracted.signals.isStartup).toBe(true);
    expect(extracted.signals.isRecentlyFounded).toBe(true);
    expect(extracted.signals.foundedYear).toBe(2025);
    expect(extracted.signals.batch).toBe('YC W25');
  });

  it('distinguishes real startup domains from ATS/job board hosts and free emails', () => {
    expect(deriveDirectCompanyWebsite('https://boards.greenhouse.io/acme/jobs/1')).toBeUndefined();
    expect(deriveDirectCompanyWebsite('https://jobs.lever.co/acme/123')).toBeUndefined();
    expect(deriveDirectCompanyWebsite('https://acme.ai/careers/engineer')).toBe('https://acme.ai');

    expect(deriveWebsiteFromEmail('founder@gmail.com')).toBeUndefined();
    expect(deriveWebsiteFromEmail('hiring@orbitlabs.dev')).toBe('https://orbitlabs.dev');

    expect(extractLinkedinCompanyUrl('Follow https://in.linkedin.com/company/orbit-labs/jobs')).toBe(
      'https://www.linkedin.com/company/orbit-labs'
    );
    expect(extractBestContactEmail('support@example.com noreply@orbitlabs.dev jobs@orbitlabs.dev')).toBe(
      'jobs@orbitlabs.dev'
    );
    expect(extractVerifiedPhone('Tel: +1 (415) 555-0192')).toBe('+1 (415) 555-0192');
    expect(extractStartupSignals('Founding Engineer at pre-seed startup', 'ycombinator').isRecentlyFounded).toBe(true);
  });

  it('crawls a startup homepage + same-origin /contact page and blocks SSRF metadata targets', async () => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      if (req.url === '/contact') {
        res.end(`
          <html>
            <body>
              <a href="mailto:hiring@pulsegrid.io">Email Us</a>
              <a href="tel:+919811122233">Call</a>
              <a href="https://linkedin.com/company/pulsegrid-io">LinkedIn</a>
            </body>
          </html>
        `);
        return;
      }
      res.end(`
        <html>
          <head><meta name="description" content="Seed startup founded in 2026 building real-time observability." /></head>
          <body>
            <h1>PulseGrid</h1>
            <a href="/contact">Contact</a>
          </body>
        </html>
      `);
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as any;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const service = new StartupIntelligenceService();
      const enriched = await service.enrichWebsiteContacts(baseUrl);
      expect(enriched).not.toBeNull();
      expect(enriched?.contactEmail).toBe('hiring@pulsegrid.io');
      expect(enriched?.contactPhone).toBe('+919811122233');
      expect(enriched?.linkedinUrl).toBe('https://www.linkedin.com/company/pulsegrid-io');
      expect(enriched?.signals.foundedYear).toBe(2026);
      expect(enriched?.signals.isRecentlyFounded).toBe(true);

      const blocked = await service.enrichWebsiteContacts('http://169.254.169.254/latest/meta-data');
      expect(blocked).toBeNull();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('groups active startup jobs by company and applies recentlyFoundedOnly and hasContactOnly filters', async () => {
    const fakeJobs = [
      {
        _id: 'j1',
        title: 'Founding Full Stack Engineer',
        company: 'NovaStack AI',
        location: 'Bengaluru, India',
        country: 'India',
        workplaceType: 'hybrid',
        employmentType: 'full_time',
        experienceLevel: 'junior',
        skillsRequired: ['React', 'Node.js'],
        applicationUrl: 'https://novastack.ai/jobs/1',
        applicationMethod: 'playwright_browser',
        source: 'ycombinator',
        discoveredAt: new Date('2026-12-16T10:00:00Z'),
        description: 'Founded in 2025. Seed startup. Email founders@novastack.ai',
        companyWebsite: 'https://novastack.ai',
        companyLinkedinUrl: 'https://www.linkedin.com/company/novastack-ai',
        contactEmail: 'founders@novastack.ai',
        contactPhone: '+91 9876543210',
      },
      {
        _id: 'j2',
        title: 'Backend Engineer',
        company: 'LegacyCorp',
        location: 'New York, US',
        country: 'United States',
        workplaceType: 'onsite',
        employmentType: 'full_time',
        experienceLevel: 'senior',
        skillsRequired: ['Java'],
        applicationUrl: 'https://boards.greenhouse.io/legacycorp/jobs/2',
        applicationMethod: 'greenhouse_api',
        source: 'greenhouse',
        discoveredAt: new Date('2026-12-15T10:00:00Z'),
        description: 'Enterprise bank engineering role.',
      },
      {
        _id: 'j3',
        title: 'Frontend Engineer',
        company: 'StealthSeed',
        location: 'Remote',
        country: 'Worldwide',
        workplaceType: 'remote',
        employmentType: 'full_time',
        experienceLevel: 'mid',
        skillsRequired: ['TypeScript'],
        applicationUrl: 'https://wellfound.com/jobs/99',
        applicationMethod: 'playwright_browser',
        source: 'wellfound',
        discoveredAt: new Date('2026-12-14T10:00:00Z'),
        description: 'Early stage startup.',
      },
    ];

    vi.spyOn(Job, 'find').mockReturnValue({
      select: () => ({
        sort: () => ({
          limit: () => ({
            lean: async () => fakeJobs,
          }),
        }),
      }),
    } as any);

    vi.spyOn(Company, 'find').mockReturnValue({
      lean: async () => [],
    } as any);

    const service = new StartupIntelligenceService();
    const allResult = await service.listStartupsWithVacancies({});
    expect(allResult.startups.map((s) => s.name)).toEqual(['NovaStack AI', 'StealthSeed']);
    expect(allResult.stats.totalStartups).toBe(2);
    expect(allResult.stats.withEmailCount).toBe(1);
    expect(allResult.stats.withPhoneCount).toBe(1);

    const contactFiltered = await service.listStartupsWithVacancies({
      recentlyFoundedOnly: true,
      hasContactOnly: true,
    });
    expect(contactFiltered.startups).toHaveLength(1);
    expect(contactFiltered.startups[0].name).toBe('NovaStack AI');
    expect(contactFiltered.startups[0].website).toBe('https://novastack.ai');
    expect(contactFiltered.startups[0].linkedinUrl).toBe('https://www.linkedin.com/company/novastack-ai');
  });

  it('filters startup vacancies by experienceYears and fresherOnly and updates open role counts', async () => {
    const fakeJobs = [
      {
        _id: 'y1',
        title: 'Founding Junior Full Stack Engineer',
        company: 'NovaStack AI',
        location: 'Bengaluru, India',
        country: 'India',
        workplaceType: 'hybrid',
        employmentType: 'full_time',
        experienceLevel: 'junior',
        minExperienceYears: 0,
        maxExperienceYears: 2,
        isFresherFriendly: true,
        skillsRequired: ['React', 'Node.js'],
        applicationUrl: 'https://novastack.ai/jobs/junior',
        applicationMethod: 'playwright_browser',
        source: 'ycombinator',
        discoveredAt: new Date('2026-12-17T10:00:00Z'),
        description: '0-2 years experience. Seed startup.',
      },
      {
        _id: 'y2',
        title: 'Principal Systems Architect',
        company: 'NovaStack AI',
        location: 'Bengaluru, India',
        country: 'India',
        workplaceType: 'hybrid',
        employmentType: 'full_time',
        experienceLevel: 'senior',
        minExperienceYears: 7,
        maxExperienceYears: 12,
        isFresherFriendly: false,
        skillsRequired: ['Rust', 'Kubernetes'],
        applicationUrl: 'https://novastack.ai/jobs/principal',
        applicationMethod: 'playwright_browser',
        source: 'ycombinator',
        discoveredAt: new Date('2026-12-16T10:00:00Z'),
        description: '7+ years experience required.',
      },
    ];

    vi.spyOn(Job, 'find').mockReturnValue({
      select: () => ({
        sort: () => ({
          limit: () => ({
            lean: async () => fakeJobs,
          }),
        }),
      }),
    } as any);

    vi.spyOn(Company, 'find').mockReturnValue({
      lean: async () => [],
    } as any);

    const service = new StartupIntelligenceService();

    const juniorRes = await service.listStartupsWithVacancies({ experienceYears: 1 });
    expect(juniorRes.startups).toHaveLength(1);
    expect(juniorRes.startups[0].activeJobCount).toBe(1);
    expect(juniorRes.startups[0].vacancies.map((v) => v._id)).toEqual(['y1']);
    expect(juniorRes.stats.totalOpenRoles).toBe(1);

    const seniorRes = await service.listStartupsWithVacancies({ experienceYears: 8 });
    expect(seniorRes.startups).toHaveLength(1);
    expect(seniorRes.startups[0].activeJobCount).toBe(1);
    expect(seniorRes.startups[0].vacancies.map((v) => v._id)).toEqual(['y2']);

    const fresherRes = await service.listStartupsWithVacancies({ fresherOnly: true });
    expect(fresherRes.startups[0].vacancies.map((v) => v._id)).toEqual(['y1']);
  });
});
