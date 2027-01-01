import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Application } from '../src/models/Application';
import { CandidateFact } from '../src/models/CandidateFact';
import { CandidateProfile } from '../src/models/CandidateProfile';
import { CareerCoachPlan } from '../src/models/CareerCoachPlan';
import { CareerMemory } from '../src/models/CareerMemory';
import { CareerRoadmap } from '../src/models/CareerRoadmap';
import { Company } from '../src/models/Company';
import { InterviewSession } from '../src/models/InterviewSession';
import { Job } from '../src/models/Job';
import { ResumeExperiment } from '../src/models/ResumeExperiment';
import { ResumeVersion } from '../src/models/ResumeVersion';
import { SkillGapReport } from '../src/models/SkillGapReport';
import { AIService } from '../src/services/AIService';
import { computeCohortAnalytics } from '../src/services/ApplicationAnalyticsService';
import { ApplicationSubmissionService } from '../src/services/ApplicationSubmissionService';
import { CareerStudioService } from '../src/services/CareerStudioService';
import { CareerTwinService } from '../src/services/CareerTwinService';
import { assessJobRisk } from '../src/services/jobRiskScreening';
import { ResumeExperimentService } from '../src/services/ResumeExperimentService';
import { SalaryNegotiationService } from '../src/services/SalaryNegotiationService';
import { StartupIntelligenceService } from '../src/services/StartupIntelligenceService';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('Phase 19 — Integrated Release Verification (Offline E2E Journeys)', () => {
  it('Journey 1: Suspicious listing -> visible warning -> queued submission blocked', async () => {
    vi.stubEnv('ENABLE_PROVIDER_SUBMISSION', 'true');
    const job: any = {
      _id: 'j-scam',
      source: 'greenhouse',
      sourceId: '1',
      title: 'Backend Engineer',
      company: 'ScamCo',
      description: 'Pay a registration fee of Rs 2000 before interview.',
      location: 'Delhi',
      country: 'India',
      workplaceType: 'remote',
      employmentType: 'full_time',
      applicationUrl: 'https://boards.greenhouse.io/scamco/jobs/1',
      isExpired: false,
      listingStatus: 'active',
      employerVerified: true,
      lastVerifiedAt: new Date(),
    };
    const risk = assessJobRisk(job);
    expect(risk.status).toBe('high_risk');

    const app: any = {
      _id: 'app-scam',
      userId: 'u1',
      jobId: 'j-scam',
      status: 'ready',
      submissionMethod: 'greenhouse_api',
      approvedByUser: true,
      approvedAt: new Date(),
      answers: [],
      timeline: [],
      save: vi.fn().mockResolvedValue(true),
    };
    vi.spyOn(Application, 'findById').mockResolvedValue(app);
    vi.spyOn(Application, 'findOneAndUpdate').mockResolvedValue(app);
    vi.spyOn(Job, 'findById').mockResolvedValue(job);
    const postSpy = vi.spyOn(axios, 'post');

    const res = await new ApplicationSubmissionService().submitApplication('app-scam');
    expect(res.status).toBe('manual_handoff');
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('Journey 2: Verified listing -> company research -> mock interview -> skill plan -> coach action', async () => {
    const company: any = {
      _id: '607f1f77bcf86cd799439055',
      name: 'Acme',
      slug: 'acme',
      domain: 'acme.io',
      website: 'https://acme.io',
      tagline: 'Developer cloud',
      verificationStatus: 'verified',
      isStartup: true,
    };
    vi.spyOn(Company, 'findById').mockResolvedValue(company);
    vi.spyOn(Company, 'updateOne').mockResolvedValue({ modifiedCount: 1 } as any);
    vi.spyOn(Job, 'find').mockReturnValue({
      sort: () => ({ limit: () => ({ select: () => ({ lean: vi.fn().mockResolvedValue([]) }) }) }),
      select: () => ({ limit: () => ({ lean: vi.fn().mockResolvedValue([{ title: 'Backend', company: 'Acme', duplicateHash: 'd1', skillsRequired: ['TypeScript', 'Redis'], inferredSkills: [] }]) }) }),
    } as any);
    vi.spyOn(axios, 'get').mockResolvedValue({ data: '<title>Acme</title><meta name="description" content="Developer cloud">' } as any);

    const research = await new StartupIntelligenceService().getCompanyResearch({ companyId: '607f1f77bcf86cd799439055' });
    expect(research?.overview.status).toBe('verified');

    vi.spyOn(AIService.getInstance(), 'generateJSON').mockImplementation(async (_s: string, _u: string, fb: () => any) => fb());
    vi.spyOn(CandidateProfile, 'findOne').mockImplementation(() => ({
      lean: vi.fn().mockResolvedValue({ userId: 'u1', skills: [{ name: 'TypeScript' }], projects: [{ name: 'CloudApp' }] }),
      then: (r: any) => r({ userId: 'u1', skills: [{ name: 'TypeScript' }], projects: [{ name: 'CloudApp' }] }),
    }) as any);
    vi.spyOn(CareerMemory, 'findOne').mockResolvedValue({ verifiedSkills: ['TypeScript'], approvedMemoryNotes: [] } as any);
    vi.spyOn(SkillGapReport, 'findOne').mockReturnValue({ sort: () => ({ lean: vi.fn().mockResolvedValue(null) }) } as any);
    vi.spyOn(SkillGapReport, 'create').mockImplementation(async (d: any) => ({ _id: 'rep-1', ...d }));
    vi.spyOn(CareerRoadmap, 'findOne').mockReturnValue({ sort: () => ({ lean: vi.fn().mockResolvedValue(null) }) } as any);
    vi.spyOn(CareerRoadmap, 'create').mockImplementation(async (d: any) => ({ _id: 'map-1', ...d }));
    vi.spyOn(InterviewSession, 'create').mockImplementation(async (d: any) => ({ _id: 'int-1', ...d }));
    vi.spyOn(InterviewSession, 'findOne').mockReturnValue({ sort: () => ({ lean: vi.fn().mockResolvedValue({ _id: 'int-1', targetRole: 'Backend', overallScore: 65 }) }) } as any);
    vi.spyOn(CandidateFact, 'find').mockImplementation(() => ({
      lean: vi.fn().mockResolvedValue([]),
      then: (r: any) => r([]),
    }) as any);
    vi.spyOn(Application, 'find').mockReturnValue({ sort: () => ({ limit: () => ({ lean: vi.fn().mockResolvedValue([]) }) }) } as any);
    vi.spyOn(CareerCoachPlan, 'findOne').mockResolvedValue(null);
    vi.spyOn(CareerCoachPlan, 'findOneAndUpdate').mockImplementation(async (_q: any, u: any) => u.$set as any);

    const studio = CareerStudioService.getInstance();
    const interview = await studio.startInterviewSession({ userId: 'u1', targetRole: 'Backend', roundType: 'technical' });
    expect(interview.questions).toHaveLength(1);

    const growth = await studio.generateSkillGapAndRoadmap({ userId: 'u1', targetRole: 'Backend', weeklyHoursBudget: 6 });
    expect(growth.report.missingSkills).toContain('Redis');

    const coach = await CareerTwinService.getInstance().getOrGenerateCoaching({ userId: 'u1' });
    expect(coach.plan.nextActions.length).toBeGreaterThan(0);
    expect(coach.canAuthorizeExternalAction).toBe(false);
  });

  it('Journey 3 & 4: Approved resume experiment -> assignment -> analytics + offer counteroffer unsent', async () => {
    const expDoc: any = {
      _id: 'exp-1',
      userId: 'u1',
      variantAVersionId: 'va',
      variantBVersionId: 'vb',
      status: 'active',
      assignments: [],
      save: vi.fn().mockResolvedValue(true),
    };
    vi.spyOn(ResumeVersion, 'findById').mockResolvedValue({ isFactuallyAccurate: true, isArchived: false } as any);
    vi.spyOn(ResumeVersion, 'findById').mockImplementation(() => ({
      lean: vi.fn().mockResolvedValue({ isFactuallyAccurate: true, isArchived: false }),
    }) as any);
    vi.spyOn(ResumeExperiment, 'findOne').mockResolvedValue(expDoc);

    const assign = await new ResumeExperimentService().assignVariant({
      userId: 'u1',
      experimentId: 'exp-1',
      job: { _id: 'j1', duplicateHash: 'h1', source: 'greenhouse', title: 'SWE' },
      applicationId: 'app-1',
    });
    expect(assign.assigned).toBe(true);

    const analytics = computeCohortAnalytics([
      {
        _id: 'app-1',
        jobId: { _id: 'j1', title: 'SWE', source: 'greenhouse' },
        status: 'interview',
        appliedAt: new Date('2026-12-01T10:00:00Z'),
        timeline: [{ status: 'interview', changedAt: new Date('2026-12-02T10:00:00Z') }],
      },
    ]);
    expect(analytics.uniqueReplies).toBe(1);
    expect(analytics.uniqueInterviews).toBe(1);

    const salary = new SalaryNegotiationService();
    const draft = salary.generateCounterofferDraft({
      companyName: 'Acme',
      roleTitle: 'SWE',
      currency: 'INR',
      currentFixedAnnual: 1200000,
      targetFixedAnnual: 1400000,
      language: 'en',
    });
    expect(draft.draftStatus).toBe('unsent_draft');
  });
});
