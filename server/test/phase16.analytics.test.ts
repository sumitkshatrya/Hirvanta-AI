import { describe, expect, it } from 'vitest';
import { computeCohortAnalytics, escapeCsvCell, exportCohortCsv } from '../src/services/ApplicationAnalyticsService';

describe('Phase 16 — Application Success Analytics Gate', () => {
  it('computes 40% reply, 20% interview, 10% offer across 10 verified apps, deduplicates duplicate events, and preserves milestones', () => {
    const apps: any[] = [];

    // 1 offer (milestone includes interview & reply even though current status is offer)
    apps.push({
      _id: 'a1',
      jobId: { _id: 'j1', title: 'SWE', source: 'greenhouse' },
      status: 'offer',
      appliedAt: new Date('2026-12-01T10:00:00Z'),
      timeline: [
        { status: 'applied', changedAt: new Date('2026-12-01T10:00:00Z') },
        { status: 'interview', changedAt: new Date('2026-12-03T10:00:00Z') },
        { status: 'offer', changedAt: new Date('2026-12-10T10:00:00Z') },
      ],
    });

    // 1 interview
    apps.push({
      _id: 'a2',
      jobId: { _id: 'j2', title: 'SWE', source: 'lever' },
      status: 'interview',
      appliedAt: new Date('2026-12-01T10:00:00Z'),
      timeline: [
        { status: 'applied', changedAt: new Date('2026-12-01T10:00:00Z') },
        { status: 'interview', changedAt: new Date('2026-12-02T10:00:00Z') },
      ],
    });

    // 2 additional replies (rejected / under_review)
    apps.push(
      { _id: 'a3', jobId: { _id: 'j3', title: 'SWE', source: 'greenhouse' }, status: 'rejected', appliedAt: new Date('2026-12-01T10:00:00Z'), timeline: [] },
      { _id: 'a4', jobId: { _id: 'j4', title: 'SWE', source: 'greenhouse' }, status: 'under_review', appliedAt: new Date('2026-12-01T10:00:00Z'), timeline: [] }
    );

    // 6 pending applied
    for (let i = 5; i <= 10; i++) {
      apps.push({
        _id: `a${i}`,
        jobId: { _id: `j${i}`, title: 'SWE', source: 'greenhouse' },
        status: 'applied',
        appliedAt: new Date('2026-12-01T10:00:00Z'),
        timeline: [],
      });
    }

    // Duplicate retry for j1 + draft + manual_receipt (must NOT inflate denominator or rates)
    apps.push(
      { _id: 'a1-dup', jobId: { _id: 'j1', title: 'SWE', source: 'greenhouse' }, status: 'applied', timeline: [] },
      { _id: 'a-draft', jobId: { _id: 'j99', title: 'SWE', source: 'greenhouse' }, status: 'draft', timeline: [] },
      {
        _id: 'a-manual',
        jobId: { _id: 'j100', title: 'SWE', source: 'linkedin' },
        status: 'applied',
        submissionResult: { evidenceType: 'manual_receipt' },
        timeline: [],
      }
    );

    const summary = computeCohortAnalytics(apps);
    expect(summary.verifiedApplications).toBe(10);
    expect(summary.userReportedSubmissions).toBe(1);
    expect(summary.uniqueReplies).toBe(4);
    expect(summary.uniqueInterviews).toBe(2);
    expect(summary.uniqueOffers).toBe(1);
    expect(summary.replyRate).toBe(40);
    expect(summary.interviewRate).toBe(20);
    expect(summary.offerRate).toBe(10);
  });

  it('returns null (unavailable) rates for zero denominators and escapes CSV formula injection', () => {
    const empty = computeCohortAnalytics([]);
    expect(empty.verifiedApplications).toBe(0);
    expect(empty.replyRate).toBeNull();
    expect(empty.interviewRate).toBeNull();
    expect(empty.offerRate).toBeNull();
    expect(empty.insufficientEvidence).toBe(true);

    expect(escapeCsvCell('=CMD("calc")')).toBe(`"'=CMD(""calc"")"`);
    expect(escapeCsvCell('+1+1')).toBe("'+1+1");

    const maliciousCohort = computeCohortAnalytics([
      {
        _id: 'a1',
        jobId: { _id: 'j1', title: '=HYPERLINK("http://evil")', source: 'greenhouse' },
        status: 'applied',
        appliedAt: new Date('2026-12-01T10:00:00Z'),
        timeline: [],
      },
    ]);
    const csv = exportCohortCsv(maliciousCohort);
    expect(csv).toContain("'=HYPERLINK");
  });
});
