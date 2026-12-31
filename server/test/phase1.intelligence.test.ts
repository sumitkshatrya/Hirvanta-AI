import jwt from 'jsonwebtoken';
import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { config } from '../src/config';
import { JobDiscoveryService } from '../src/services/JobDiscoveryService';
import { JobMatchingService } from '../src/services/JobMatchingService';
import { User } from '../src/models/User';
import { Job } from '../src/models/Job';
import { JobSourceHealth } from '../src/models/JobSourceHealth';
import { Company } from '../src/models/Company';
import { JobVerification } from '../src/models/JobVerification';
import { JobSearchPreference } from '../src/models/JobSearchPreference';

describe('Phase 1 – India-First Job Intelligence Engine', () => {
  const app = createApp();
  const discovery = new JobDiscoveryService();
  const matcher = new JobMatchingService();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should normalize LPA, INR, monthly INR, and preserve USD without synthetic FX', () => {
    const lpaRes = discovery.normalizeCompensation(undefined, undefined, undefined, 'CTC: 6 - 12 LPA for freshers');
    expect(lpaRes.salaryCurrency).toBe('INR');
    expect(lpaRes.salaryAnnualInrMin).toBe(600000);
    expect(lpaRes.salaryAnnualInrMax).toBe(1200000);
    expect(lpaRes.salaryLpaMin).toBe(6);
    expect(lpaRes.salaryLpaMax).toBe(12);

    const monthlyInr = discovery.normalizeCompensation(undefined, undefined, undefined, 'Stipend ₹40,000 per month');
    expect(monthlyInr.salaryCurrency).toBe('INR');
    expect(monthlyInr.salaryAnnualInrMin).toBe(480000);
    expect(monthlyInr.salaryLpaMin).toBe(4.8);

    const usdRes = discovery.normalizeCompensation(100000, 120000, 'USD', '');
    expect(usdRes.salaryCurrency).toBe('USD');
    expect(usdRes.salaryAnnualInrMin).toBeUndefined();
    expect(usdRes.salaryLpaMin).toBeUndefined();
  });

  it('should detect Indian tech hubs as country=India and extract fresher-friendly metadata', () => {
    expect(discovery.normalizeCountry('Bengaluru, KA', 'Worldwide')).toBe('India');
    expect(discovery.normalizeCountry('Sector 62, Noida', 'Worldwide')).toBe('India');
    expect(discovery.normalizeCountry('Hyderabad / Hybrid', 'United States')).toBe('India');

    const fresherMeta = discovery.extractExperienceMetadata(
      'Graduate Software Engineer (MERN)',
      '0-2 years experience in React and Node.js',
      'fresher',
      'full_time'
    );
    expect(fresherMeta.isFresherFriendly).toBe(true);
    expect(fresherMeta.minExperienceYears).toBe(0);
    expect(fresherMeta.maxExperienceYears).toBe(2);

    const seniorMeta = discovery.extractExperienceMetadata(
      'Senior Staff Platform Engineer',
      '6-9 years experience required',
      'senior',
      'full_time'
    );
    expect(seniorMeta.isFresherFriendly).toBe(false);
    expect(seniorMeta.minExperienceYears).toBe(6);
  });

  it('should evaluate all 9 matching criteria including INR/LPA salary compatibility and produce transparent reasons', async () => {
    const profile: any = {
      userId: '507f1f77bcf86cd799439011',
      fullName: 'Aarav Patel',
      headline: 'MERN Stack Developer',
      country: 'India',
      currentLocation: 'Bengaluru, India',
      yearsOfExperience: 1,
      skills: [
        { name: 'React' },
        { name: 'Node.js' },
        { name: 'Express' },
        { name: 'MongoDB' },
      ],
      education: [{ institution: 'NIT', degree: 'B.Tech', fieldOfStudy: 'CS', startDate: '2020', endDate: '2024' }],
      workHistory: [],
      projects: [],
      preferences: {
        desiredJobTitles: ['MERN Stack Developer', 'Full Stack Developer'],
        desiredCountries: ['India'],
        workplaceType: 'hybrid',
        employmentTypes: ['full_time'],
        minSalary: 1000000, // 10 LPA
        currency: 'INR',
      },
    };

    const lowPayJob: any = {
      _id: '607f1f77bcf86cd799439021',
      title: 'MERN Stack Developer',
      company: 'EarlyStartup',
      source: 'greenhouse',
      location: 'Bengaluru, India',
      country: 'India',
      workplaceType: 'hybrid',
      employmentType: 'full_time',
      experienceLevel: 'junior',
      skillsRequired: ['React', 'Node.js', 'MongoDB'],
      salaryCurrency: 'INR',
      salaryMax: 600000,
      salaryAnnualInrMax: 600000,
      salaryLpaMax: 6,
      description: 'MERN role in Bengaluru',
      employerVerified: true,
      save: async () => {},
    };

    const lowMatch = await matcher.evaluateMatch(profile, lowPayJob);
    expect(lowMatch.eligibility).toBe(false);
    expect(lowMatch.breakdown.salaryCompatible).toBe(false);
    expect(lowMatch.eligibilityReason).toContain('6.0 LPA');

    const goodPayJob: any = {
      ...lowPayJob,
      _id: '607f1f77bcf86cd799439022',
      salaryMax: 1400000,
      salaryAnnualInrMax: 1400000,
      salaryLpaMin: 10,
      salaryLpaMax: 14,
    };

    const goodMatch = await matcher.evaluateMatch(profile, goodPayJob);
    expect(goodMatch.eligibility).toBe(true);
    expect(goodMatch.breakdown.salaryCompatible).toBe(true);
    expect(goodMatch.breakdown.workModeCompatible).toBe(true);
    expect(goodMatch.breakdown.employmentTypeCompatible).toBe(true);
    expect(goodMatch.reasonsForMatching.some((r) => r.includes('Verified official employer'))).toBe(true);
  });

  it('should instantiate Phase 1 schemas cleanly (JobSourceHealth, Company, JobVerification, JobSearchPreference)', () => {
    const health = new JobSourceHealth({ source: 'greenhouse', status: 'healthy', uptimePercent: 99.5 });
    expect(health.status).toBe('healthy');

    const company = new Company({
      name: 'Razorpay',
      slug: 'razorpay',
      atsProvider: 'greenhouse',
      atsBoardSlug: 'razorpay',
      indiaLocations: ['Bengaluru'],
      isIndiaHiring: true,
      verificationStatus: 'verified',
    });
    expect(company.isIndiaHiring).toBe(true);

    const verification = new JobVerification({
      jobId: '607f1f77bcf86cd799439022',
      isActive: true,
      httpStatus: 200,
      verificationMethod: 'http_get',
    });
    expect(verification.isActive).toBe(true);

    const pref = new JobSearchPreference({
      userId: '507f1f77bcf86cd799439011',
      name: 'India Fresher MERN',
      fresherFriendly: true,
      minLpa: 6,
      indiaFirst: true,
    });
    expect(pref.minLpa).toBe(6);
  });

  it('should filter jobs using India-first parameters (fresherOnly, minLpa, indiaFirst, employerVerifiedOnly) and expose health/companies/preferences APIs', async () => {
    const uid = '507f1f77bcf86cd799439011';
    vi.spyOn(User, 'findById').mockResolvedValue({
      _id: uid,
      email: 'fresher@example.com',
      role: 'individual',
      isActive: true,
    } as any);

    const countSpy = vi.spyOn(Job, 'countDocuments').mockResolvedValue(1);
    const findChain = {
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([{ _id: 'j1', title: 'MERN Engineer', salaryLpaMin: 8 }]),
    };
    const findSpy = vi.spyOn(Job, 'find').mockReturnValue(findChain as any);

    const token = jwt.sign({ userId: uid, role: 'individual' }, config.jwtSecret);
    const jobsRes = await request(app)
      .get('/api/jobs?fresherOnly=true&minLpa=6&indiaFirst=true&employerVerifiedOnly=true&skills=React,Node')
      .set('Authorization', `Bearer ${token}`);

    expect(jobsRes.status).toBe(200);
    expect(countSpy).toHaveBeenCalled();
    const filterArg = findSpy.mock.calls[0][0] as any;
    expect(filterArg.salaryAnnualInrMax).toEqual({ $gte: 600000 });
    expect(filterArg.employerVerified).toBe(true);
    expect(Array.isArray(filterArg.$and)).toBe(true);

    vi.spyOn(JobSourceHealth, 'find').mockReturnValue({
      sort: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue([{ source: 'greenhouse', status: 'healthy' }]) }),
    } as any);
    const healthRes = await request(app)
      .get('/api/jobs/sources/health')
      .set('Authorization', `Bearer ${token}`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.sources[0].source).toBe('greenhouse');

    vi.spyOn(Company, 'find').mockReturnValue({
      sort: vi.fn().mockReturnValue({
        limit: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue([{ name: 'Razorpay', isIndiaHiring: true }]) }),
      }),
    } as any);
    const companiesRes = await request(app)
      .get('/api/jobs/companies?indiaOnly=true')
      .set('Authorization', `Bearer ${token}`);
    expect(companiesRes.status).toBe(200);
    expect(companiesRes.body.companies[0].name).toBe('Razorpay');
  });
});
