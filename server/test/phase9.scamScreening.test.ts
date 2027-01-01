import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Application } from '../src/models/Application';
import { Job } from '../src/models/Job';
import { JobMatch } from '../src/models/JobMatch';
import { ApplicationSubmissionService, submissionReviewReason } from '../src/services/ApplicationSubmissionService';
import { JobMatchingService } from '../src/services/JobMatchingService';
import { assessJobRisk, computeListingRiskHash, SCAM_ASSESSMENT_VERSION } from '../src/services/jobRiskScreening';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('Phase 9 — Job Scam Screening Gate', () => {
  it('recognizes a legitimate ATS listing with no_detected_signals and non-guarantee disclaimer', () => {
    const risk = assessJobRisk({
      title: 'Senior Backend Engineer',
      company: 'Stripe',
      description: 'Build reliable distributed payment systems with TypeScript, Node.js, and PostgreSQL across global teams.',
      requirements: ['5+ years backend engineering'],
      location: 'Bengaluru',
      country: 'India',
      workplaceType: 'hybrid',
      employmentType: 'full_time',
      salaryMin: 2500000,
      salaryMax: 3500000,
      applicationUrl: 'https://boards.greenhouse.io/stripe/jobs/123456',
      companyWebsite: 'https://stripe.com',
    });

    expect(risk.version).toBe(SCAM_ASSESSMENT_VERSION);
    expect(risk.status).toBe('no_detected_signals');
    expect(risk.reasons.some((r) => r.code === 'ESTABLISHED_ATS_HOST')).toBe(true);
    expect(risk.disclaimer.toLowerCase()).toContain('not a guarantee');
  });

  it('classifies missing data as insufficient_evidence and does not label personal email or missing salary as fraudulent', () => {
    const missingDataRisk = assessJobRisk({
      title: 'Operations Associate',
      company: 'EarlyStageCo',
      description: 'Short description.',
      location: 'unknown',
      country: 'unknown',
      workplaceType: 'unknown',
      employmentType: 'unknown',
      applicationUrl: 'https://earlystage.example.com/apply',
    });
    expect(missingDataRisk.status).toBe('insufficient_evidence');
    expect(missingDataRisk.reasons.some((r) => r.code === 'INSUFFICIENT_LISTING_DATA')).toBe(true);

    const personalEmailNoSalary = assessJobRisk({
      title: 'Founding Designer',
      company: 'Studio Alpha',
      description: 'Join our 4-person design studio to craft brand systems, web interfaces, and product prototypes.',
      location: 'Mumbai',
      country: 'India',
      workplaceType: 'remote',
      employmentType: 'full_time',
      contactEmail: 'founder@gmail.com',
      applicationUrl: 'https://studioalpha.com/careers/designer',
      companyWebsite: 'https://studioalpha.com',
    });
    expect(personalEmailNoSalary.status).toBe('no_detected_signals');
    expect(personalEmailNoSalary.reasons.some((r) => r.code === 'PERSONAL_CONTACT_EMAIL')).toBe(true);
    expect(personalEmailNoSalary.reasons.some((r) => r.code === 'MISSING_SALARY')).toBe(true);
  });

  it('flags advance payment demands and credential requests as high_risk', () => {
    const feeJob = assessJobRisk({
      title: 'Data Entry Specialist',
      company: 'QuickHire',
      description: 'Immediate joining! Candidates must pay a registration fee of Rs 1500 via UPI before interview scheduling.',
      location: 'Delhi',
      country: 'India',
      workplaceType: 'remote',
      employmentType: 'full_time',
      applicationUrl: 'https://quickhire.example.com/apply',
    });
    expect(feeJob.status).toBe('high_risk');
    expect(feeJob.reasons.some((r) => r.code === 'ADVANCE_PAYMENT_DEMAND' && r.severity === 'high')).toBe(true);

    const otpJob = assessJobRisk({
      title: 'Account Verifier',
      company: 'FinCheck',
      description: 'During onboarding please share your OTP and bank login credentials for payroll verification.',
      location: 'Pune',
      country: 'India',
      workplaceType: 'remote',
      employmentType: 'full_time',
      applicationUrl: 'https://fincheck.example.com/apply',
    });
    expect(otpJob.status).toBe('high_risk');
    expect(otpJob.reasons.some((r) => r.code === 'SENSITIVE_CREDENTIAL_REQUEST' && r.severity === 'high')).toBe(true);
  });

  it('flags misleading employer domains and suspicious redirects', () => {
    const misleading = assessJobRisk({
      title: 'Cloud Support Engineer',
      company: 'Google',
      description: 'Apply immediately for cloud support roles at our global engineering center in Hyderabad.',
      location: 'Hyderabad',
      country: 'India',
      workplaceType: 'onsite',
      employmentType: 'full_time',
      applicationUrl: 'https://google-careers-apply.xyz/jobs/1',
    });
    expect(misleading.status).toBe('high_risk');
    expect(misleading.reasons.some((r) => r.code === 'MISLEADING_DOMAIN')).toBe(true);

    const shortener = assessJobRisk({
      title: 'Product Analyst',
      company: 'Acme Corp',
      description: 'Analyze product funnels, retention cohorts, and A/B experiments with SQL and Python.',
      location: 'Bengaluru',
      country: 'India',
      workplaceType: 'hybrid',
      employmentType: 'full_time',
      applicationUrl: 'https://bit.ly/3xFakeJob',
    });
    expect(shortener.status).toBe('high_risk');
    expect(shortener.reasons.some((r) => r.code === 'SUSPICIOUS_REDIRECT')).toBe(true);
  });

  it('reassesses listing risk when an edited listing changes content', () => {
    const original = {
      title: 'Software Engineer',
      company: 'Acme',
      description: 'Build TypeScript APIs and React dashboards for enterprise customers.',
      location: 'Bengaluru',
      country: 'India',
      workplaceType: 'hybrid',
      employmentType: 'full_time',
      applicationUrl: 'https://boards.greenhouse.io/acme/jobs/100',
    };
    const initialRisk = assessJobRisk(original);
    expect(initialRisk.status).toBe('no_detected_signals');

    const edited = {
      ...original,
      description: `${original.description} Note: pay a refundable security deposit before onboarding.`,
    };
    expect(computeListingRiskHash(edited)).not.toBe(initialRisk.listingHash);
    const updatedRisk = assessJobRisk(edited);
    expect(updatedRisk.status).toBe('high_risk');
    expect(updatedRisk.reasons.some((r) => r.code === 'ADVANCE_PAYMENT_DEMAND')).toBe(true);
  });

  it('blocks a previously queued high-risk job from making any external submissions even with a high match score', async () => {
    vi.stubEnv('ENABLE_PROVIDER_SUBMISSION', 'true');
    vi.stubEnv('AUTOPILOT_STOP', 'false');

    const highRiskJob: any = {
      _id: 'job-high-risk-1',
      source: 'greenhouse',
      sourceId: '999',
      title: 'Senior TypeScript Engineer',
      company: 'Acme',
      description: 'Build TypeScript React Node.js systems. Must pay a training fee of $200 before interview.',
      requirements: ['TypeScript', 'React', 'Node.js'],
      skillsRequired: ['TypeScript', 'React', 'Node.js'],
      location: 'Bengaluru',
      country: 'India',
      workplaceType: 'remote',
      employmentType: 'full_time',
      experienceLevel: 'mid',
      employerVerified: true,
      listingStatus: 'active',
      isExpired: false,
      lastVerifiedAt: new Date(),
      applicationUrl: 'https://boards.greenhouse.io/acme/jobs/999',
      rawData: { boardToken: 'acme' },
    };

    const profile: any = {
      userId: 'user-1',
      fullName: 'Aarav Sharma',
      email: 'aarav@example.com',
      yearsOfExperience: 5,
      skills: [{ name: 'TypeScript' }, { name: 'React' }, { name: 'Node.js' }],
      education: [{ degree: 'B.Tech' }],
      preferences: {
        desiredJobTitles: ['Senior TypeScript Engineer'],
        desiredCountries: ['India'],
        workplaceType: 'remote',
        employmentTypes: ['full_time'],
        currency: 'INR',
        noticePeriodDays: 30,
        workAuthorization: [],
        preferredIndustries: [],
      },
    };

    vi.spyOn(JobMatch, 'findOneAndUpdate').mockImplementation((_q: any, update: any) => ({
      lean: vi.fn().mockResolvedValue(update.$set),
    }) as any);

    const matchingService = new JobMatchingService();
    const match = await matchingService.evaluateMatch(profile, highRiskJob);
    expect(match.matchScore).toBeGreaterThanOrEqual(75); // Listing trust stays separate from candidate fit

    const queuedApp: any = {
      _id: 'app-high-risk-1',
      userId: 'user-1',
      jobId: 'job-high-risk-1',
      status: 'ready',
      submissionMethod: 'greenhouse_api',
      approvedByUser: true,
      approvedAt: new Date(),
      answers: [],
      timeline: [],
      save: vi.fn().mockResolvedValue(true),
    };

    vi.spyOn(Application, 'findById').mockResolvedValue(queuedApp);
    vi.spyOn(Application, 'findOneAndUpdate').mockResolvedValue(queuedApp);
    vi.spyOn(Job, 'findById').mockResolvedValue(highRiskJob);

    const axiosHeadSpy = vi.spyOn(axios, 'head');
    const axiosPostSpy = vi.spyOn(axios, 'post');

    const reviewBlocker = await submissionReviewReason(queuedApp, highRiskJob);
    expect(reviewBlocker).toContain('high_risk');

    const submissionService = new ApplicationSubmissionService();
    const result = await submissionService.submitApplication('app-high-risk-1');

    expect(result.status).toBe('manual_handoff');
    expect(result.handoffReason).toContain('high_risk');
    expect(axiosHeadSpy).not.toHaveBeenCalled();
    expect(axiosPostSpy).not.toHaveBeenCalled();
  });
});
