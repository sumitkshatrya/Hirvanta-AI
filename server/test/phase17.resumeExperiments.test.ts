import { afterEach, describe, expect, it, vi } from 'vitest';
import { Application } from '../src/models/Application';
import { ResumeExperiment } from '../src/models/ResumeExperiment';
import { ResumeVersion } from '../src/models/ResumeVersion';
import { ResumeExperimentService } from '../src/services/ResumeExperimentService';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 17 — Resume A/B Testing Gate', () => {
  it('enforces retry stability, duplicate-across-boards stability, manual override tracking, immature cohort caution, and pauses when version is archived', async () => {
    const vA: any = {
      _id: 'ver-a',
      userId: 'u1',
      isFactuallyAccurate: true,
      isArchived: false,
      formattedMarkdownContent: '# Resume A\nTypeScript, Node.js',
    };
    const vB: any = {
      _id: 'ver-b',
      userId: 'u1',
      isFactuallyAccurate: true,
      isArchived: false,
      formattedMarkdownContent: '# Resume B\nTypeScript, Node.js, PostgreSQL',
    };

    vi.spyOn(ResumeVersion, 'findOne').mockImplementation((q: any) => {
      if (q?._id === 'ver-a') return Promise.resolve(vA) as any;
      if (q?._id === 'ver-b') return Promise.resolve(vB) as any;
      return Promise.resolve(null) as any;
    });

    const expDoc: any = {
      _id: 'exp-1',
      userId: 'u1',
      name: 'Backend Resume Test',
      targetRoleCohort: 'Backend Engineer',
      primaryMetric: 'reply_rate',
      observationWindowDays: 14,
      minSamplePerVariant: 15,
      variantAVersionId: 'ver-a',
      variantBVersionId: 'ver-b',
      status: 'active',
      assignments: [],
      save: vi.fn().mockResolvedValue(true),
    };

    vi.spyOn(ResumeExperiment, 'create').mockImplementation(async (doc: any) => {
      Object.assign(expDoc, doc);
      return expDoc;
    });
    vi.spyOn(ResumeExperiment, 'findOne').mockImplementation((q: any) => {
      if (q?._id === 'exp-1' && q?.userId === 'u1') {
        return {
          lean: vi.fn().mockResolvedValue(expDoc),
          then: (r: any) => r(expDoc),
        } as any;
      }
      return { lean: vi.fn().mockResolvedValue(null), then: (r: any) => r(null) } as any;
    });

    vi.spyOn(ResumeVersion, 'findById').mockImplementation((id: any) => ({
      lean: vi.fn().mockResolvedValue(id === 'ver-a' ? vA : vB),
    }) as any);

    const svc = new ResumeExperimentService();
    const created = await svc.createExperiment({
      userId: 'u1',
      name: 'Backend Resume Test',
      targetRoleCohort: 'Backend Engineer',
      variantAVersionId: 'ver-a',
      variantBVersionId: 'ver-b',
    });
    expect(created.diff.hasChanges).toBe(true);

    // 1. Assign for job-1
    const first = await svc.assignVariant({
      userId: 'u1',
      experimentId: 'exp-1',
      job: { _id: 'job-1', duplicateHash: 'hash-1', title: 'Backend Engineer', source: 'greenhouse' },
      applicationId: 'app-1',
    });
    expect(first.assigned).toBe(true);

    // 2. Retry + duplicate job across another board (same duplicateHash) -> exact same variant & version
    const retry = await svc.assignVariant({
      userId: 'u1',
      experimentId: 'exp-1',
      job: { _id: 'job-1-mirror', duplicateHash: 'hash-1', title: 'Backend Engineer', source: 'lever' },
    });
    expect(retry.reusedExisting).toBe(true);
    expect(retry.variant).toBe(first.variant);
    expect(retry.resumeVersionId).toBe(first.resumeVersionId);

    // 3. Manual override recorded separately
    await svc.recordManualOverride({
      userId: 'u1',
      experimentId: 'exp-1',
      assignmentKey: 'hash-1',
      variant: first.variant === 'A' ? 'B' : 'A',
      reason: 'Candidate preferred PostgreSQL highlight',
    });
    expect(expDoc.assignments[0].overridden).toBe(true);

    // 4. Immature cohort -> never declares winner, no auto-promote
    vi.spyOn(Application, 'find').mockReturnValue({
      select: () => ({ lean: vi.fn().mockResolvedValue([{ _id: 'app-1', status: 'applied' }]) }),
    } as any);
    const evalRes = await svc.evaluateExperiment('u1', 'exp-1');
    expect(evalRes.isMatureCohort).toBe(false);
    expect(evalRes.winnerDeclared).toBe(false);
    expect(evalRes.autoPromoteEnabled).toBe(false);
    expect(evalRes.uncertaintyNote).toContain('Insufficient evidence');

    // 5. Archived version pauses experiment automatically
    vB.isArchived = true;
    const afterArchive = await svc.assignVariant({
      userId: 'u1',
      experimentId: 'exp-1',
      job: { _id: 'job-2', duplicateHash: 'hash-2', title: 'Backend Engineer', source: 'greenhouse' },
    });
    expect(afterArchive.pausedOrEnded).toBe(true);
    expect(expDoc.status).toBe('paused');
  });
});
