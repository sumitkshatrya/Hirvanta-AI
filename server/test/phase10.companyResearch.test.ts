import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Company } from '../src/models/Company';
import { CompanyNote } from '../src/models/CompanyNote';
import { Job } from '../src/models/Job';
import { StartupIntelligenceService } from '../src/services/StartupIntelligenceService';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 10 — Company Research Gate', () => {
  it('keeps two employers with identical names separate by domain and stable ID', async () => {
    const acmeCloud: any = {
      _id: '607f1f77bcf86cd799439011',
      name: 'Acme',
      slug: 'acme-io',
      domain: 'acme.io',
      website: 'https://acme.io',
      tagline: 'Cloud developer infrastructure',
      verificationStatus: 'verified',
      isStartup: true,
    };
    const acmeHealth: any = {
      _id: '607f1f77bcf86cd799439022',
      name: 'Acme',
      slug: 'acme-health',
      domain: 'acme-health.com',
      website: 'https://acme-health.com',
      tagline: 'Clinical diagnostics platform',
      verificationStatus: 'verified',
      isStartup: false,
    };

    vi.spyOn(Company, 'findOne').mockImplementation((query: any) => {
      if (query?.domain === 'acme.io') return Promise.resolve(acmeCloud) as any;
      if (query?.domain === 'acme-health.com') return Promise.resolve(acmeHealth) as any;
      return Promise.resolve(null) as any;
    });

    vi.spyOn(Job, 'find').mockImplementation((filter: any) => {
      const isCloud = filter?.$or?.[0]?.companyId === '607f1f77bcf86cd799439011';
      return {
        sort: () => ({
          limit: () => ({
            select: () => ({
              lean: vi.fn().mockResolvedValue([
                {
                  _id: isCloud ? 'job-cloud-1' : 'job-health-1',
                  title: isCloud ? 'Distributed Systems Engineer' : 'Clinical Data Engineer',
                  location: 'Bengaluru',
                  source: 'greenhouse',
                  applicationUrl: isCloud ? 'https://acme.io/jobs/1' : 'https://acme-health.com/jobs/1',
                  discoveredAt: new Date('2026-12-30T00:00:00Z'),
                },
              ]),
            }),
          }),
        }),
      } as any;
    });

    vi.spyOn(Company, 'updateOne').mockResolvedValue({ modifiedCount: 1 } as any);
    vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      if (url.includes('acme.io')) {
        return { data: '<title>Acme Cloud</title><meta name="description" content="Cloud developer infrastructure">' };
      }
      return { data: '<title>Acme Health</title><meta name="description" content="Clinical diagnostics platform">' };
    });

    const service = new StartupIntelligenceService();
    const resA = await service.getCompanyResearch({ domain: 'acme.io' });
    const resB = await service.getCompanyResearch({ domain: 'acme-health.com' });

    expect(resA?.companyId).toBe('607f1f77bcf86cd799439011');
    expect(resB?.companyId).toBe('607f1f77bcf86cd799439022');
    expect(resA?.openings[0].title).toBe('Distributed Systems Engineer');
    expect(resB?.openings[0].title).toBe('Clinical Data Engineer');
  });

  it('deduplicates concurrent refreshes and handles expired cache + unavailable provider + conflicting facts', async () => {
    const expiredDate = new Date('2026-12-01T00:00:00Z');
    const company: any = {
      _id: '607f1f77bcf86cd799439033',
      name: 'NovaLabs',
      slug: 'novalabs',
      domain: 'novalabs.ai',
      website: 'https://novalabs.ai',
      tagline: 'Enterprise robotics platform',
      verificationStatus: 'verified',
      isStartup: true,
      updatedAt: new Date('2026-12-20T00:00:00Z'),
      researchCache: {
        cachedAt: expiredDate,
        expiresAt: expiredDate,
        data: {
          companyId: '607f1f77bcf86cd799439033',
          name: 'NovaLabs',
          slug: 'novalabs',
          overview: { key: 'overview', label: 'Company Overview', value: 'Cached overview', status: 'verified', sourceUrl: 'https://novalabs.ai', retrievedAt: expiredDate.toISOString() },
          industry: { key: 'industry', label: 'Industry & Focus', value: 'Robotics', status: 'verified', sourceUrl: 'https://novalabs.ai', retrievedAt: expiredDate.toISOString() },
          products: { key: 'products', label: 'Products & Services', value: 'NovaOS', status: 'verified', sourceUrl: 'https://novalabs.ai', retrievedAt: expiredDate.toISOString() },
          recentDevelopments: [],
          interviewQuestions: [],
          openings: [],
          cacheStatus: 'fresh',
        },
      },
    };

    vi.spyOn(Company, 'findById').mockResolvedValue(company);
    vi.spyOn(Company, 'updateOne').mockResolvedValue({ modifiedCount: 1 } as any);
    vi.spyOn(Job, 'find').mockReturnValue({
      sort: () => ({ limit: () => ({ select: () => ({ lean: vi.fn().mockResolvedValue([]) }) }) }),
    } as any);

    // 1. Concurrent refresh deduplication + conflicting facts detection
    const axiosSpy = vi.spyOn(axios, 'get').mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 15));
      return {
        data: '<title>NovaLabs AI</title><meta name="description" content="Consumer fintech wallet app">',
      };
    });

    const service = new StartupIntelligenceService();
    const [r1, r2] = await Promise.all([
      service.getCompanyResearch({ companyId: '607f1f77bcf86cd799439033' }, { forceRefresh: true }),
      service.getCompanyResearch({ companyId: '607f1f77bcf86cd799439033' }, { forceRefresh: true }),
    ]);

    expect(axiosSpy).toHaveBeenCalledTimes(1);
    expect(r1?.overview.status).toBe('conflicting');
    expect(r1?.overview.conflictingValues?.length).toBe(2);
    expect(r2?.overview.status).toBe('conflicting');

    // 2. Unavailable provider falls back to stale cache without inventing citations
    axiosSpy.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const staleRes = await service.getCompanyResearch({ companyId: '607f1f77bcf86cd799439033' }, { forceRefresh: true });
    expect(staleRes?.cacheStatus).toBe('stale');
    expect(staleRes?.overview.status).toBe('stale');
    expect(staleRes?.providerUnavailableReason).toContain('ECONNREFUSED');
  });

  it('keeps private candidate notes isolated per userId', async () => {
    const store = new Map<string, string>();
    vi.spyOn(CompanyNote, 'findOneAndUpdate').mockImplementation((filter: any, update: any) => {
      store.set(`${filter.companyId}:${filter.userId}`, update.$set.content);
      return Promise.resolve({ content: update.$set.content, updatedAt: new Date() }) as any;
    });
    vi.spyOn(CompanyNote, 'findOne').mockImplementation((filter: any) => ({
      lean: vi.fn().mockResolvedValue(
        store.has(`${filter.companyId}:${filter.userId}`)
          ? { content: store.get(`${filter.companyId}:${filter.userId}`) }
          : null
      ),
    }) as any);

    const service = new StartupIntelligenceService();
    await service.saveCandidateNote('comp-1', 'user-a', 'org-1', 'Ask about Series B runway');
    const noteA = await service.getCandidateNote('comp-1', 'user-a');
    const noteB = await service.getCandidateNote('comp-1', 'user-b');

    expect(noteA).toBe('Ask about Series B runway');
    expect(noteB).toBe('');
  });
});
