import { afterEach, describe, expect, it, vi } from 'vitest';
import { CandidateProfile } from '../src/models/CandidateProfile';
import { CareerMemory } from '../src/models/CareerMemory';
import { CareerRoadmap } from '../src/models/CareerRoadmap';
import { Job } from '../src/models/Job';
import { SkillGapReport } from '../src/models/SkillGapReport';
import { CareerStudioService } from '../src/services/CareerStudioService';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 12 — Skill Gap Roadmap Gate', () => {
  it('handles empty cohorts honestly without fabricating demand', async () => {
    vi.spyOn(CandidateProfile, 'findOne').mockResolvedValue({ userId: 'u1', skills: [{ name: 'React' }] } as any);
    vi.spyOn(CareerMemory, 'findOne').mockResolvedValue(null);
    vi.spyOn(CareerRoadmap, 'findOne').mockReturnValue({
      sort: () => ({ lean: vi.fn().mockResolvedValue(null) }),
    } as any);
    vi.spyOn(Job, 'find').mockReturnValue({
      select: () => ({ limit: () => ({ lean: vi.fn().mockResolvedValue([]) }) }),
    } as any);
    vi.spyOn(SkillGapReport, 'create').mockImplementation(async (doc: any) => ({ _id: 'rep-empty', ...doc }));
    vi.spyOn(CareerRoadmap, 'create').mockImplementation(async (doc: any) => ({ _id: 'map-empty', ...doc }));

    const studio = CareerStudioService.getInstance();
    const { report } = await studio.generateSkillGapAndRoadmap({
      userId: 'u1',
      targetRole: 'Quantum Compiler Engineer',
      weeklyHoursBudget: 6,
    });

    expect(report.jobsAnalyzedCount).toBe(0);
    expect(report.missingEvidence.length).toBeGreaterThan(0);
    expect(report.marketDemandBreakdown).toHaveLength(0);
  });

  it('deduplicates duplicate jobs, enforces 2h/wk budget, supports classification override, and preserves completed tasks on regeneration', async () => {
    const profileSkills = [{ name: 'TypeScript' }];
    vi.spyOn(CandidateProfile, 'findOne').mockResolvedValue({ userId: 'u1', skills: profileSkills } as any);
    vi.spyOn(CareerMemory, 'findOne').mockResolvedValue({ verifiedSkills: ['TypeScript'] } as any);

    // 3 jobs where 2 are duplicates
    vi.spyOn(Job, 'find').mockReturnValue({
      select: () => ({
        limit: () => ({
          lean: vi.fn().mockResolvedValue([
            { title: 'Backend Engineer', company: 'Acme', duplicateHash: 'dup-1', skillsRequired: ['TypeScript', 'Redis'], inferredSkills: ['Docker'] },
            { title: 'Backend Engineer', company: 'Acme', duplicateHash: 'dup-1', skillsRequired: ['TypeScript', 'Redis'], inferredSkills: ['Docker'] },
            { title: 'Backend Engineer', company: 'Beta', duplicateHash: 'dup-2', skillsRequired: ['TypeScript', 'PostgreSQL'], inferredSkills: [] },
          ]),
        }),
      }),
    } as any);

    const savedReports: any[] = [];
    vi.spyOn(SkillGapReport, 'create').mockImplementation(async (doc: any) => {
      const r = { _id: `rep-${savedReports.length + 1}`, ...doc, save: vi.fn().mockResolvedValue(true) };
      savedReports.push(r);
      return r;
    });

    const savedRoadmaps: any[] = [];
    vi.spyOn(CareerRoadmap, 'create').mockImplementation(async (doc: any) => {
      const m = { _id: `map-${savedRoadmaps.length + 1}`, ...doc, save: vi.fn().mockResolvedValue(true) };
      savedRoadmaps.push(m);
      return m;
    });

    vi.spyOn(CareerRoadmap, 'findOne').mockImplementation(() => ({
      sort: () => ({
        lean: vi.fn().mockResolvedValue(savedRoadmaps[savedRoadmaps.length - 1] || null),
      }),
    }) as any);

    const studio = CareerStudioService.getInstance();
    const first = await studio.generateSkillGapAndRoadmap({
      userId: 'u1',
      targetRole: 'Backend Engineer',
      weeklyHoursBudget: 2, // 2h/wk => max 8h per 30-day phase
    });

    expect(first.report.deduplicatedFromCount).toBe(3);
    expect(first.report.jobsAnalyzedCount).toBe(2);
    for (const ph of first.roadmap.phases) {
      expect(ph.allocatedHours).toBeLessThanOrEqual(8);
    }

    // Override conflicting/missing skill classification
    vi.spyOn(SkillGapReport, 'findOne').mockResolvedValue(first.report);
    const updatedReport = await studio.overrideSkillClassification({
      userId: 'u1',
      reportId: first.report._id,
      skill: 'Redis',
      candidateHasSkill: true,
      requirementType: 'preferred',
    });
    expect(updatedReport.matchedSkills).toContain('Redis');
    expect(updatedReport.marketDemandBreakdown.find((i: any) => i.skill === 'Redis')?.userOverridden).toBe(true);

    // Mark a task completed and regenerate -> completed task survives, verified profile skills untouched
    first.roadmap.phases[0].tasks[0].completed = true;
    first.roadmap.phases[0].tasks[0].completedAt = new Date();
    const completedKey = first.roadmap.phases[0].tasks[0].taskKey;

    const second = await studio.generateSkillGapAndRoadmap({
      userId: 'u1',
      targetRole: 'Backend Engineer',
      weeklyHoursBudget: 2,
    });
    const preserved = second.roadmap.phases[0].tasks.find((t: any) => t.taskKey === completedKey);
    expect(preserved?.completed).toBe(true);
    expect(profileSkills).toEqual([{ name: 'TypeScript' }]); // Completed learning stays separate
  });
});
