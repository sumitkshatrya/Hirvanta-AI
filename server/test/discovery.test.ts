import http from 'http';
import axios from 'axios';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { JobDiscoveryService } from '../src/services/JobDiscoveryService';
import { Job } from '../src/models/Job';

describe('Autonomous Job Discovery Connectors & Listing Verification', () => {
  const service = new JobDiscoveryService();

  it('keeps missing terms unknown for a London designer and an unlocated listing', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({ data: { jobs: ['London', undefined].map((name, id) => ({
      id: id + 1, title: 'Designer', location: { name }, content: 'Create illustrations.',
      absolute_url: 'https://boards.greenhouse.io/acme/jobs/' + (id + 1),
    })) } });
    const jobs = await service.fetchGreenhouseSampleJobs('acme');
    expect(jobs.map(job => job.location)).toEqual(['London', 'unknown']);
    for (const job of jobs) {
      expect(job).toMatchObject({ country: 'unknown', workplaceType: 'unknown',
        employmentType: 'unknown', benefits: [], requirements: [], skillsRequired: [] });
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should normalize Greenhouse, Lever, Ashby, and Workable API payloads accurately', async () => {
    const getSpy = vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      if (url.includes('boards-api.greenhouse.io')) {
        return {
          data: {
            jobs: [
              {
                id: 99123,
                title: 'Senior Backend Engineer',
                location: { name: 'Remote - US' },
                absolute_url: 'https://boards.greenhouse.io/acme/jobs/99123',
                updated_at: '2026-03-01T10:00:00Z',
                content: '<p>Build Node.js, TypeScript, and PostgreSQL APIs. 4+ years experience required.</p>',
              },
            ],
          },
        } as any;
      }
      if (url.includes('api.lever.co')) {
        return {
          data: [
            {
              id: 'lev-55',
              text: 'Full Stack Software Engineer',
              categories: { location: 'London, UK', workplaceType: 'remote' },
              descriptionPlain: 'React, Node.js, AWS, Docker',
              applyUrl: 'https://jobs.lever.co/acme/lev-55/apply',
              createdAt: Date.now(),
            },
          ],
        } as any;
      }
      if (url.includes('api.ashbyhq.com')) {
        return {
          data: {
            jobs: [
              {
                id: 'ash-77',
                title: 'Platform Engineer',
                location: 'Remote',
                isRemote: true,
                employmentType: 'FullTime',
                descriptionPlain: 'Kubernetes, Python, TypeScript experience 3-5 years.',
                applyUrl: 'https://jobs.ashbyhq.com/acme/ash-77/application',
                publishedAt: '2026-03-02T09:00:00Z',
              },
            ],
          },
        } as any;
      }
      if (url.includes('remotive.com')) {
        return {
          data: {
            jobs: [
              {
                id: 4041,
                title: 'Senior React Developer',
                company_name: 'Acme Cloud',
                candidate_required_location: 'Worldwide',
                job_type: 'full_time',
                salary: '$120,000 - $150,000',
                tags: ['React', 'TypeScript'],
                url: 'https://remotive.com/remote-jobs/4041',
                publication_date: '2026-03-01',
                description: 'React TypeScript role',
              },
            ],
          },
        } as any;
      }
      return { data: {} } as any;
    });

    const postSpy = vi.spyOn(axios, 'post').mockResolvedValueOnce({
      data: {
        results: [
          {
            shortcode: 'WK900',
            title: 'Software Engineer (Platform)',
            department: 'Engineering',
            city: 'Berlin',
            country: 'Germany',
            remote: false,
            workplace: 'hybrid',
            published: '2026-03-01',
          },
        ],
      },
    } as any);

    const [gh, lv, ash, wk, rem] = await Promise.all([
      service.fetchGreenhouseSampleJobs('acme'),
      service.fetchLeverSampleJobs('acme'),
      service.fetchAshbyJobs('acme'),
      service.fetchWorkableJobs('acme'),
      service.fetchRemotiveJobs('software-dev', 5),
    ]);

    expect(getSpy).toHaveBeenCalled();
    expect(postSpy).toHaveBeenCalled();

    expect(gh).toHaveLength(1);
    expect(gh[0].source).toBe('greenhouse');
    expect(gh[0].applicationMethod).toBe('greenhouse_api');
    expect(gh[0].inferredSkills).toContain('Node.js');
    expect(gh[0].rawData?.boardToken).toBe('acme');

    expect(lv).toHaveLength(1);
    expect(lv[0].source).toBe('lever');
    expect(lv[0].applicationMethod).toBe('lever_api');
    expect(lv[0].rawData?.companySlug).toBe('acme');

    expect(ash).toHaveLength(1);
    expect(ash[0].source).toBe('ashby');
    expect(ash[0].applicationMethod).toBe('ashby_api');
    expect(ash[0].workplaceType).toBe('remote');

    expect(wk).toHaveLength(1);
    expect(wk[0].source).toBe('workable');
    expect(wk[0].applicationMethod).toBe('workable_api');
    expect(wk[0].applicationUrl).toBe('https://apply.workable.com/acme/j/WK900/');

    expect(rem).toHaveLength(1);
    expect(rem[0].salaryMin).toBe(120000);
    expect(rem[0].salaryMax).toBe(150000);
  });

  it('should verify real HTTP job listing status and detect expired / removed postings', async () => {
    const server = http.createServer((req, res) => {
      if (req.url === '/active-job') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><body><h1>Senior TypeScript Engineer</h1><button>Apply Now</button></body></html>');
        return;
      }
      if (req.url === '/closed-text') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><body><p>Sorry, we are no longer accepting applications for this role.</p></body></html>');
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as any;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const makeJobDoc = (url: string) => ({
        applicationUrl: url,
        isExpired: false,
        listingStatus: 'unverified',
        save: vi.fn().mockResolvedValue(undefined),
      });

      const activeDoc = makeJobDoc(`${baseUrl}/active-job`);
      const activeRes = await service.verifyJobListing(activeDoc as any);
      expect(activeRes.isActive).toBe(true);
      expect(activeDoc.listingStatus).toBe('active');
      expect(activeDoc.verificationHttpStatus).toBe(200);

      const closedDoc = makeJobDoc(`${baseUrl}/closed-text`);
      const closedRes = await service.verifyJobListing(closedDoc as any);
      expect(closedRes.isActive).toBe(false);
      expect(closedDoc.listingStatus).toBe('expired');

      const missingDoc = makeJobDoc(`${baseUrl}/gone-role`);
      const missingRes = await service.verifyJobListing(missingDoc as any);
      expect(missingRes.isActive).toBe(false);
      expect(missingDoc.listingStatus).toBe('expired');
      expect(missingDoc.verificationHttpStatus).toBe(404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('should adhere to strict zero-seed policy and never return hardcoded fake jobs', async () => {
    vi.spyOn(axios, 'get').mockRejectedValue(new Error('Network disabled in strict zero-seed check'));

    const linkedInJobs = await service.fetchLinkedInJobs();
    expect(linkedInJobs).toEqual([]);

    const naukriJobs = await service.fetchNaukriJobs();
    expect(naukriJobs).toEqual([]);

    await expect(service.fetchRemotiveJobs()).rejects.toThrow('Provider unavailable');
  });

  it('never requests the LinkedIn guest feed', async () => {
    const get = vi.spyOn(axios, 'get').mockRejectedValue(new Error('offline'));
    expect(await service.fetchLinkedInJobs('Designer', 'London')).toEqual([]);
    expect(get).not.toHaveBeenCalled();
  });

  it('should deduplicate and batch-save discovered jobs in a single MongoDB bulkWrite', async () => {
    const findChain = {
      select: vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue([
          {
            source: 'remotive',
            sourceId: 'existing-1',
            duplicateHash: 'hash-existing',
            applicationUrl: 'https://remotive.com/existing-1',
          },
        ]),
      }),
    };
    const findSpy = vi.spyOn(Job, 'find').mockReturnValue(findChain as any);
    const bulkSpy = vi.spyOn(Job, 'bulkWrite').mockResolvedValue({ ok: 1 } as any);

    const stats = await service.bulkSaveOrUpdateJobs([
      {
        sourceId: 'existing-1',
        source: 'remotive',
        title: 'Existing Engineer',
        company: 'Existing Co',
        location: 'Remote',
        country: 'Worldwide',
        workplaceType: 'remote',
        employmentType: 'full_time',
        experienceLevel: 'mid',
        description: 'Desc',
        requirements: [],
        skillsRequired: ['React'],
        benefits: [],
        applicationUrl: 'https://remotive.com/existing-1',
      },
      {
        sourceId: 'new-2',
        source: 'greenhouse',
        title: 'New Platform Engineer',
        company: 'New Co',
        location: 'Remote',
        country: 'United States',
        workplaceType: 'remote',
        employmentType: 'full_time',
        experienceLevel: 'senior',
        description: 'Build TypeScript APIs',
        requirements: [],
        skillsRequired: ['TypeScript'],
        benefits: [],
        applicationUrl: 'https://boards.greenhouse.io/newco/jobs/2',
      },
    ]);

    expect(findSpy).toHaveBeenCalledTimes(1);
    expect(bulkSpy).toHaveBeenCalledTimes(1);
    expect(stats.updated).toBe(1);
    expect(stats.inserted).toBe(1);
    expect(stats.insertedBySource.greenhouse).toBe(1);
  });
});
