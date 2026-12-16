import { describe, it, expect } from 'vitest';
import { JobQuerySchema } from '@hirvanta/shared';
import { resolveCompanyCareerPageUrl } from '../src/utils/companyLinks';
import { enrichApplicationDocuments } from '../src/utils/jobEnrichment';
import { EmailMonitoringService } from '../src/services/EmailMonitoringService';
import { ResumeIntelligenceService } from '../src/services/ResumeIntelligenceService';
import { CareerTwinService } from '../src/services/CareerTwinService';
import { resolvePlanForTier } from '../src/services/BillingService';

describe('Pipeline Navigation, Company Links & Outcome Enrichment', () => {
  it('resolves direct company ATS career board URLs from Greenhouse, Lever, Ashby, and Workable postings', () => {
    expect(
      resolveCompanyCareerPageUrl({
        source: 'greenhouse',
        applicationUrl: 'https://boards.greenhouse.io/razorpay/jobs/123456',
      })
    ).toBe('https://boards.greenhouse.io/razorpay');

    expect(
      resolveCompanyCareerPageUrl({
        source: 'lever',
        applicationUrl: 'https://jobs.lever.co/swiggy/abc-123',
      })
    ).toBe('https://jobs.lever.co/swiggy');

    expect(
      resolveCompanyCareerPageUrl({
        source: 'ashby',
        applicationUrl: 'https://jobs.ashbyhq.com/linear/role-1',
      })
    ).toBe('https://jobs.ashbyhq.com/linear');

    expect(
      resolveCompanyCareerPageUrl({
        source: 'workable',
        applicationUrl: 'https://apply.workable.com/paystack/j/98765/',
      })
    ).toBe('https://apply.workable.com/paystack');
  });

  it('enriches offer and rejection applications with company career page URL and outcome details', async () => {
    const apps = [
      {
        _id: 'app-1',
        status: 'offer',
        updatedAt: new Date('2026-12-01T10:00:00Z'),
        jobId: {
          title: 'Full Stack Engineer',
          company: 'Stripe',
          source: 'greenhouse',
          applicationUrl: 'https://boards.greenhouse.io/stripe/jobs/999',
        },
        timeline: [
          {
            status: 'offer',
            changedAt: new Date('2026-12-01T10:00:00Z'),
            notes: 'Offer letter received from Stripe recruiting team.',
          },
        ],
      },
      {
        _id: 'app-2',
        status: 'rejected',
        updatedAt: new Date('2026-12-02T10:00:00Z'),
        jobId: {
          title: 'Backend Developer',
          company: 'Cloudflare',
          source: 'greenhouse',
          applicationUrl: 'https://boards.greenhouse.io/cloudflare/jobs/555',
        },
        timeline: [
          {
            status: 'rejected',
            changedAt: new Date('2026-12-02T10:00:00Z'),
            notes: 'Not moving forward with this role.',
          },
        ],
      },
    ];

    const enriched = await enrichApplicationDocuments(apps);
    expect(enriched[0].jobId.companyCareerPageUrl).toBe('https://boards.greenhouse.io/stripe');
    expect(enriched[0].offerDetails?.companyName).toBe('Stripe');
    expect(enriched[0].offerDetails?.summary).toContain('Offer letter received from Stripe');

    expect(enriched[1].jobId.companyCareerPageUrl).toBe('https://boards.greenhouse.io/cloudflare');
    expect(enriched[1].rejectionDetails?.companyName).toBe('Cloudflare');
    expect(enriched[1].rejectionDetails?.reason).toContain('Not moving forward');
  });

  it('detects offer and rejection emails via EmailMonitoringService heuristic fallback', async () => {
    const emailService = new EmailMonitoringService();
    const offerRes = await emailService.classifyEmailReply(
      'hr@stripe.com',
      'Formal Offer Letter - Software Engineer',
      'We are pleased to offer you the Software Engineer position with our compensation package.'
    );
    expect(offerRes.isOffer).toBe(true);
    expect(offerRes.suggestedApplicationStatus).toBe('offer');

    const rejRes = await emailService.classifyEmailReply(
      'noreply@acme.com',
      'Update on your application',
      'Unfortunately, we are not moving forward with your candidacy at this time.'
    );
    expect(rejRes.classification).toBe('rejection');
    expect(rejRes.suggestedApplicationStatus).toBe('rejected');
  });

  it('validates manual and dropdown experienceYears values in JobQuerySchema', () => {
    expect(JobQuerySchema.parse({ experienceYears: '0' }).experienceYears).toBe(0);
    expect(JobQuerySchema.parse({ experienceYears: '3.5' }).experienceYears).toBe(3.5);
    expect(JobQuerySchema.parse({ experienceYears: '25' }).experienceYears).toBe(25);
  });

  it('parses single-line education with hyphenated date range without crashing and encodes C/C++/C# fact keys uniquely', async () => {
    const resumeService = new ResumeIntelligenceService();
    const parsed = await resumeService.analyzeResumeText(
      'Jane Doe\njane@example.com\n\nEDUCATION\nStanford University Jan 2018 - Jun 2022\nBachelor of Science in Computer Science\n\nSKILLS\nC, C++, C#'
    );
    expect(parsed.education.length).toBeGreaterThanOrEqual(1);

    const twin: any = CareerTwinService.getInstance();
    const keys = new Set([twin.normalizeKey('C'), twin.normalizeKey('C++'), twin.normalizeKey('C#')]);
    expect(keys.size).toBe(3);

    expect(resolvePlanForTier('enterprise').id).toBe('premium');
    expect(resolvePlanForTier('custom').limits.allowAutonomousSubmission).toBe(true);
  });
});
