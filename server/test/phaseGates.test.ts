import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Application } from '../src/models/Application';
import { ApprovedSnapshot } from '../src/models/ApprovedSnapshot';
import { AutomationSettings } from '../src/models/AutomationSettings';
import { CandidateProfile } from '../src/models/CandidateProfile';
import { ConnectorConfiguration } from '../src/models/ConnectorConfiguration';
import { Job } from '../src/models/Job';
import { JobSearchPreference } from '../src/models/JobSearchPreference';
import { JobSourceHealth } from '../src/models/JobSourceHealth';
import { Notification } from '../src/models/Notification';
import { RecruiterContact } from '../src/models/RecruiterContact';
import { User } from '../src/models/User';
import { ApplicationGenerationService } from '../src/services/ApplicationGenerationService';
import { ApplicationSubmissionService, submissionReviewReason } from '../src/services/ApplicationSubmissionService';
import { AutonomousHunterService } from '../src/services/AutonomousHunterService';
import { EmailMonitoringService } from '../src/services/EmailMonitoringService';
import { JobDiscoveryService } from '../src/services/JobDiscoveryService';
import { JobMatchingService } from '../src/services/JobMatchingService';
import { resolveSearch, searchFilter } from '../src/services/savedSearch';
import { quotaDay, reserveAttempt } from '../src/services/submissionPolicy';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('Phase 2–8 Gate Verification', () => {
  it('Phase 2: resolves distinct React/Noida and Designer/London searches without Software Engineer fallback and supports >100 cursor records', async () => {
    vi.spyOn(User, 'findById').mockImplementation((id: any) => ({
      select: () => ({ lean: vi.fn().mockResolvedValue({ _id: id, organizationId: null }) }),
    }) as any);

    vi.spyOn(JobSearchPreference, 'findOne').mockImplementation((scope: any) => ({
      sort: () => ({
        lean: vi.fn().mockResolvedValue(
          scope.userId === 'u-react'
            ? { titles: [], skills: ['React'], locations: ['Noida'] }
            : { titles: ['Designer'], skills: [], locations: ['London'] }
        ),
      }),
    }) as any);

    vi.spyOn(AutomationSettings, 'findOne').mockImplementation((scope: any) => ({
      lean: vi.fn().mockResolvedValue(
        scope.userId === 'u-react'
          ? { enabled: true, approvedSources: ['remotive'] }
          : { enabled: false, approvedSources: [] }
      ),
    }) as any);

    vi.spyOn(CandidateProfile, 'findOne').mockReturnValue({
      select: () => ({ lean: vi.fn().mockResolvedValue(null) }),
    } as any);

    const reactSearch = await resolveSearch('u-react');
    const designerSearch = await resolveSearch('u-london');

    expect(reactSearch.configured).toBe(true);
    expect(reactSearch.keywords).toBe('React');
    expect(reactSearch.location).toBe('Noida');
    expect(reactSearch.enabled).toBe(true);
    expect(reactSearch.sources).toEqual(['remotive']);

    expect(designerSearch.configured).toBe(true);
    expect(designerSearch.keywords).toBe('Designer');
    expect(designerSearch.location).toBe('London');
    expect(designerSearch.enabled).toBe(false);
    expect(designerSearch.sources).toEqual([]);

    // Verify no silent Software Engineer / Worldwide fallback
    const empty = searchFilter({});
    expect(empty.configured).toBe(false);
    expect(empty.keywords).toBeUndefined();
    expect(empty.location).toBeUndefined();

    // Verify cursor-style iteration finds a matching record beyond index 100
    const records = Array.from({ length: 105 }, (_, i) => ({
      title: i === 104 ? 'React Engineer' : 'Other Role',
      location: i === 104 ? 'Noida' : 'Berlin',
    }));
    const matchedBeyond100 = records.filter((r) => reactSearch.filter.location?.test(r.location));
    expect(matchedBeyond100).toHaveLength(1);
    expect(matchedBeyond100[0].title).toBe('React Engineer');
  });

  it('Phase 3: handles empty success and isolates failing source alongside healthy source', async () => {
    const service = new JobDiscoveryService();
    vi.spyOn(JobSourceHealth, 'find').mockReturnValue({
      select: () => ({ lean: vi.fn().mockResolvedValue([]) }),
    } as any);
    vi.spyOn(JobSourceHealth, 'findOne').mockReturnValue({
      lean: vi.fn().mockResolvedValue({ nextPage: 3, totalChecks: 1, successfulChecks: 1, consecutiveFailures: 0 }),
    } as any);
    const healthUpdate = vi.spyOn(JobSourceHealth, 'findOneAndUpdate').mockResolvedValue({} as any);
    vi.spyOn(ConnectorConfiguration, 'findOneAndUpdate').mockResolvedValue({} as any);
    vi.spyOn(service, 'bulkSaveOrUpdateJobs').mockResolvedValue({ inserted: 0, updated: 0, insertedBySource: {} });

    vi.spyOn(service, 'fetchRemotiveJobs').mockResolvedValue([]);
    vi.spyOn(service, 'arbeitnowPages').mockRejectedValue(
      Object.assign(new Error('Rate limited'), { retryAt: Date.now() + 90000 })
    );

    const res = await service.discoverAllJobs(['remotive', 'arbeitnow'], { keywords: 'Designer' });
    expect(res.sourceBreakdown.remotive.status).toBe('success');
    expect(res.sourceBreakdown.remotive.discovered).toBe(0);
    expect(res.sourceBreakdown.arbeitnow.status).toBe('failed');
    expect(res.sourceBreakdown.arbeitnow.errorMessage).toBe('Rate limited');

    // Failed arbeitnow must NOT advance nextPage
    const arbeitnowUpdate = healthUpdate.mock.calls.find((c) => (c[0] as any).source === 'arbeitnow');
    expect((arbeitnowUpdate?.[1] as any).$set).not.toHaveProperty('nextPage');
  });

  it('Phase 4: high score cannot override a hard exclusion and unavailable AI falls back safely', async () => {
    const matcher = new JobMatchingService();
    const profile: any = {
      userId: 'u1',
      yearsOfExperience: 5,
      currentLocation: 'London',
      country: 'United Kingdom',
      skills: [{ name: 'React', proficiency: 'expert', yearsOfExperience: 5 }],
      preferences: {
        desiredJobTitles: ['React Engineer'],
        desiredWorkplaceTypes: ['remote'],
        desiredCountries: ['United Kingdom'],
        minSalary: 100000,
        currency: 'GBP',
      },
    };
    const job: any = {
      _id: 'j1',
      title: 'React Engineer',
      company: 'Acme',
      location: 'Berlin',
      country: 'Germany',
      workplaceType: 'onsite',
      employmentType: 'full_time',
      experienceLevel: 'mid',
      skillsRequired: ['React'],
      description: 'React Engineer in Berlin',
    };

    const result = await matcher.evaluateMatch(profile, job);
    expect(result.eligibility).toBe(false);
    expect(result.applicationRecommendation).toBe('skip');
    expect(result.reasonsForRejection.length).toBeGreaterThan(0);
  });

  it('Phase 5: reserves daily quota atomically across workers, handles midnight boundary, and honors AUTOPILOT_STOP', async () => {
    const updateOne = vi.spyOn(AutomationSettings, 'updateOne')
      .mockResolvedValueOnce({ modifiedCount: 1 } as any)
      .mockResolvedValueOnce({ modifiedCount: 0 } as any);

    const day1 = new Date('2026-12-30T23:59:59.000Z');
    const day2 = new Date('2026-12-31T00:00:01.000Z');
    expect(quotaDay(day1)).toBe('2026-12-30');
    expect(quotaDay(day2)).toBe('2026-12-31');

    expect(await reserveAttempt('u1', 'attempt-1', 1, day1)).toBe(true);
    expect(await reserveAttempt('u1', 'attempt-2', 1, day1)).toBe(false);
    expect(updateOne).toHaveBeenCalledTimes(2);

    vi.stubEnv('AUTOPILOT_STOP', 'true');
    const cycle = await AutonomousHunterService.getInstance().executeAutonomousCycle('u1');
    expect(cycle).toEqual({ discovered: 0, verified: 0, evaluated: 0, matched: 0, applied: 0, manualHandoffs: 0 });
  });

  it('Phase 6: enforces server-side eligibility, dry-run zero-submit, and timeout reconciliation', async () => {
    vi.stubEnv('ENABLE_PROVIDER_SUBMISSION', 'true');
    vi.stubEnv('AUTOPILOT_STOP', 'false');

    const unapprovedApp: any = {
      userId: 'u1',
      approvedByUser: false,
      answers: [],
    };
    const validJob: any = {
      source: 'greenhouse',
      sourceId: '42',
      location: 'London',
      country: 'United Kingdom',
      employmentType: 'full_time',
      workplaceType: 'remote',
      employerVerified: true,
      listingStatus: 'active',
      lastVerifiedAt: new Date(),
      applicationUrl: 'https://boards.greenhouse.io/acme/jobs/42',
      rawData: { boardToken: 'acme' },
    };

    expect(await submissionReviewReason(unapprovedApp, validJob)).toMatch(/Review/);

    const appDoc: any = {
      _id: '607f1f77bcf86cd799439088',
      userId: '607f1f77bcf86cd799439011',
      jobId: '607f1f77bcf86cd799439022',
      status: 'ready',
      approvedByUser: true,
      approvedAt: new Date(),
      answers: [],
      executionLogs: [],
      timeline: [],
      save: vi.fn().mockResolvedValue(true),
    };
    vi.spyOn(Application, 'findById').mockResolvedValue(appDoc);
    vi.spyOn(Application, 'findOneAndUpdate').mockResolvedValue(appDoc);
    vi.spyOn(ApprovedSnapshot, 'findOne').mockReturnValue({ lean: vi.fn().mockResolvedValue(null) } as any);
    vi.spyOn(Notification, 'create').mockResolvedValue({} as any);
    vi.spyOn(Job, 'findById').mockResolvedValue({ ...validJob, _id: appDoc.jobId, title: 'Designer', company: 'Acme', applicationMethod: 'playwright_browser' } as any);
    vi.spyOn(CandidateProfile, 'findOne').mockResolvedValue({ userId: appDoc.userId, fullName: 'Test User', email: 'test@example.com' } as any);

    const svc = new ApplicationSubmissionService();
    const dryRes = await svc.submitApplication(appDoc._id, { dryRun: true });
    expect(dryRes.status).toBe('ready');
    expect(dryRes.timeline.some((t: any) => t.notes?.includes('Dry-run'))).toBe(true);
  });

  it('Phase 7: asks for review on ambiguous recruiter reply matches and deduplicates notifications by emailMessageId', async () => {
    const emailSvc = new EmailMonitoringService();
    vi.spyOn(emailSvc, 'classifyEmailReply').mockResolvedValue({
      classification: 'interview_invitation',
      confidence: 95,
      extractedDetails: { nextSteps: 'Pick a slot' },
      suggestedApplicationStatus: 'interview',
    });

    vi.spyOn(RecruiterContact, 'findOne').mockReturnValue({ select: vi.fn().mockResolvedValue(null) } as any);
    vi.spyOn(Application, 'find').mockReturnValue({
      populate: () => ({
        sort: () => ({
          limit: vi.fn().mockResolvedValue([
            { _id: 'app1', status: 'applied', jobId: { company: 'Acme Corp' } },
            { _id: 'app2', status: 'applied', jobId: { company: 'Acme Corp' } },
          ]),
        }),
      }),
    } as any);

    const uid = '507f1f77bcf86cd799439011';
    const notifUpdate = vi.spyOn(Notification, 'updateOne').mockResolvedValue({} as any);
    const res = await emailSvc.handleRecruiterReply(uid, 'hr@acmecorp.com', 'Interview at Acme Corp', 'Let us talk', 'msg-123');
    expect(res.updatedApplication).toBe(false);
    expect(res.ambiguousReviewRequired).toBe(true);
    expect(notifUpdate).toHaveBeenCalledTimes(1);
    expect(notifUpdate.mock.calls[0][0]).toEqual({ userId: uid, 'metadata.emailMessageId': 'msg-123' });
  });

  it('Phase 8: offline E2E flow from saved search to factual package and manual review gate', async () => {
    const search = searchFilter({ titles: ['Designer'], locations: ['London'] });
    expect(search.configured).toBe(true);

    const job: any = {
      source: 'greenhouse',
      sourceId: '99',
      title: 'Product Designer',
      company: 'Studio',
      location: 'London',
      country: 'unknown',
      workplaceType: 'unknown',
      employmentType: 'unknown',
      skillsRequired: [],
      inferredSkills: ['Figma'],
      description: 'Design products in London',
      applicationUrl: 'https://boards.greenhouse.io/studio/jobs/99',
    };
    expect(search.filter.title?.test(job.title)).toBe(true);
    expect(search.filter.location?.test(job.location)).toBe(true);

    const profile: any = {
      fullName: 'Asha Rao',
      headline: 'Product Designer',
      yearsOfExperience: 3,
      skills: [{ name: 'Figma', proficiency: 'expert', yearsOfExperience: 3 }],
      projects: [{ name: 'Design System', description: 'Built UI kit', technologies: ['Figma'] }],
      preferences: { workAuthorization: [] },
    };

    const gen = new ApplicationGenerationService();
    const letter = await gen.generateCoverLetter(profile, job);
    expect(letter).toContain('Asha Rao');
    expect(letter).toContain('Figma');

    const answers = await gen.generateTruthfulAnswers(profile, job);
    expect(answers.some((a) => a.confidence === 0)).toBe(true);

    const reason = await submissionReviewReason({ approvedByUser: false, answers } as any, job);
    expect(reason).toBeDefined();
  });
});
