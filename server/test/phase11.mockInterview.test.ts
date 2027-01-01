import { afterEach, describe, expect, it, vi } from 'vitest';
import { CandidateProfile } from '../src/models/CandidateProfile';
import { CareerMemory } from '../src/models/CareerMemory';
import { InterviewSession } from '../src/models/InterviewSession';
import { SkillGapReport } from '../src/models/SkillGapReport';
import { AIService } from '../src/services/AIService';
import { CareerStudioService } from '../src/services/CareerStudioService';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 11 — Adaptive AI Mock Interviews Gate', () => {
  it('supports one-question-at-a-time, pause/resume, idempotent duplicate answer, model timeout fallback, and completion', async () => {
    const profile: any = {
      userId: 'user-1',
      skills: [{ name: 'TypeScript' }, { name: 'PostgreSQL' }],
      projects: [{ name: 'LedgerFlow' }],
    };
    vi.spyOn(CandidateProfile, 'findOne').mockImplementation(() => ({
      lean: vi.fn().mockResolvedValue(profile),
      then: (resolve: any) => resolve(profile),
    }) as any);
    vi.spyOn(CareerMemory, 'findOne').mockResolvedValue({ verifiedSkills: ['TypeScript', 'PostgreSQL'] } as any);
    vi.spyOn(SkillGapReport, 'findOne').mockReturnValue({
      sort: () => ({ lean: vi.fn().mockResolvedValue(null) }),
    } as any);

    // Simulate AI timeout/offline by returning fallback immediately
    vi.spyOn(AIService.getInstance(), 'generateJSON').mockImplementation(
      async (_sys: string, _user: string, fallback: () => any) => fallback()
    );

    const sessionDoc: any = {
      _id: 'sess-1',
      userId: 'user-1',
      isMockSession: true,
      targetRole: 'Backend Engineer',
      roundType: 'mixed',
      language: 'hinglish',
      maxQuestions: 2,
      status: 'in_progress',
      questions: [],
      overallScore: 0,
      communicationScore: 0,
      technicalScore: 0,
      strengths: [],
      improvements: [],
      save: vi.fn().mockResolvedValue(true),
    };

    vi.spyOn(InterviewSession, 'create').mockImplementation(async (doc: any) => {
      Object.assign(sessionDoc, doc);
      return sessionDoc;
    });
    vi.spyOn(InterviewSession, 'findOne').mockImplementation((query: any) => {
      if (query?.userId === 'user-1' && query?._id === 'sess-1') {
        return Promise.resolve(sessionDoc) as any;
      }
      return Promise.resolve(null) as any;
    });

    const studio = CareerStudioService.getInstance();
    const started = await studio.startInterviewSession({
      userId: 'user-1',
      targetRole: 'Backend Engineer',
      roundType: 'mixed',
      language: 'hinglish',
      maxQuestions: 2,
    });

    expect(started.isMockSession).toBe(true);
    expect(started.questions).toHaveLength(1);
    expect(started.language).toBe('hinglish');

    // Pause and verify answer is blocked while paused
    await studio.setSessionPauseState({ userId: 'user-1', sessionId: 'sess-1', paused: true });
    expect(sessionDoc.status).toBe('paused');
    await expect(
      studio.submitAnswer({
        userId: 'user-1',
        sessionId: 'sess-1',
        questionId: 'q1',
        answer: 'Maine TypeScript aur PostgreSQL use kiya LedgerFlow mein latency 40% kam karne ke liye.',
      })
    ).rejects.toThrow(/paused/i);

    // Resume and submit answer
    await studio.setSessionPauseState({ userId: 'user-1', sessionId: 'sess-1', paused: false });
    expect(sessionDoc.status).toBe('in_progress');

    const ansText = 'Maine TypeScript aur PostgreSQL use kiya LedgerFlow mein latency 40% kam karne ke liye.';
    const first = await studio.submitAnswer({
      userId: 'user-1',
      sessionId: 'sess-1',
      questionId: 'q1',
      answer: ansText,
      idempotencyKey: 'idem-1',
    });

    expect(first.duplicateSuppressed).toBe(false);
    expect(first.evaluation.rubric?.relevance).toBeGreaterThanOrEqual(0);
    expect(first.evaluation.rubric?.relevance).toBeLessThanOrEqual(100);
    expect(first.evaluation.citedExcerpts?.length).toBeGreaterThan(0);
    expect(first.evaluation.groundedSampleResponse).toContain('LedgerFlow');
    expect(first.evaluation.groundedSampleResponse).not.toMatch(/hiring probability/i);
    expect(sessionDoc.questions).toHaveLength(2); // Adaptive next question added

    // Submit same answer twice -> idempotent
    const duplicate = await studio.submitAnswer({
      userId: 'user-1',
      sessionId: 'sess-1',
      questionId: 'q1',
      answer: ansText,
      idempotencyKey: 'idem-1',
    });
    expect(duplicate.duplicateSuppressed).toBe(true);
    expect(sessionDoc.questions).toHaveLength(2);

    // Complete second question -> session completes
    await studio.submitAnswer({
      userId: 'user-1',
      sessionId: 'sess-1',
      questionId: 'q2',
      answer: 'Added connection pooling and query indexes which reduced p95 from 250ms to 45ms.',
    });
    expect(sessionDoc.status).toBe('completed');

    // Access control: user-2 cannot access user-1's session
    await expect(
      studio.setSessionPauseState({ userId: 'user-2', sessionId: 'sess-1', paused: true })
    ).rejects.toThrow(/not found/i);
  });
});
