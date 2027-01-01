import mongoose from 'mongoose';
import {
  Application,
  CandidateProfile,
  CareerMemory,
  CareerRoadmap,
  InterviewLanguage,
  InterviewRoundType,
  InterviewSession,
  Job,
  RecruiterContact,
  SkillGapReport,
} from '../models';
import { AIService } from './AIService';
import { StartupIntelligenceService } from './StartupIntelligenceService';
import { computeNextFollowUpWindow, FollowUpType } from './followUpPolicy';
import { escapeRegex } from '../utils/escape';

export class CareerStudioService {
  private static instance: CareerStudioService;
  private aiService = AIService.getInstance();

  private constructor() {}

  public static getInstance(): CareerStudioService {
    if (!CareerStudioService.instance) {
      CareerStudioService.instance = new CareerStudioService();
    }
    return CareerStudioService.instance;
  }

  /**
   * Starts a persisted Interview Studio session tailored strictly to candidate verified facts & target role.
   */
  public async startInterviewSession(params: {
    userId: string;
    organizationId?: string;
    targetRole: string;
    companyName?: string;
    roundType: InterviewRoundType;
    language?: InterviewLanguage;
    maxQuestions?: number;
    jobId?: string;
    applicationId?: string;
  }) {
    if (params.applicationId) {
      const ownedApp = await Application.findOne({ _id: params.applicationId, userId: params.userId }).select('_id');
      if (!ownedApp) {
        throw Object.assign(new Error('Application not found'), { statusCode: 404 });
      }
    }

    const canQueryModel = (m: any) =>
      mongoose.connection.readyState === 1 || m.findOne !== mongoose.Model.findOne;

    const [profile, memory, job, latestGap] = await Promise.all([
      CandidateProfile.findOne({ userId: params.userId }),
      CareerMemory.findOne({ userId: params.userId }),
      params.jobId && canQueryModel(Job) ? Job.findById(params.jobId).lean() : Promise.resolve(null),
      canQueryModel(SkillGapReport)
        ? SkillGapReport.findOne({ userId: params.userId }).sort({ createdAt: -1 }).lean().catch(() => null)
        : Promise.resolve(null),
    ]);

    const companyResearch = params.jobId
      ? await new StartupIntelligenceService().getCompanyResearch({ jobId: params.jobId }).catch(() => null)
      : null;

    const verifiedSkills = memory?.verifiedSkills?.length
      ? memory.verifiedSkills
      : (profile?.skills || []).map((s) => s.name);
    const primarySkill = verifiedSkills[0] || 'TypeScript';
    const gapSkill = latestGap?.missingSkills?.[0] || job?.skillsRequired?.[0] || primarySkill;
    const topProject = profile?.projects?.[0]?.name || 'your recent production project';
    const language: InterviewLanguage = params.language === 'hinglish' ? 'hinglish' : 'en';
    const companyContext = companyResearch?.overview?.value
      ? `Company context: ${companyResearch.overview.value.slice(0, 140)}. `
      : '';

    const fallbackFirstQuestion = {
      questionId: 'q1',
      category: params.roundType,
      question:
        params.roundType === 'hr'
          ? `Walk me through your background and why ${params.targetRole}${params.companyName ? ` at ${params.companyName}` : ''} fits your next step.`
          : params.roundType === 'behavioral'
          ? `Tell me about a time you handled a production trade-off or tight deadline on ${topProject}. What was your exact role and outcome?`
          : params.roundType === 'resume_based'
          ? `Deep-dive into ${topProject}: what architecture decisions did you make and what measurable impact did it deliver?`
          : `For a ${params.targetRole} role${params.companyName ? ` at ${params.companyName}` : ''}, how would you design and test a service using ${primarySkill} while addressing ${gapSkill}?`,
      focusArea: params.roundType === 'hr' || params.roundType === 'behavioral' ? 'STAR Clarity & Ownership' : primarySkill,
    };

    const aiResult = await this.aiService.generateJSON<{
      question: string;
      focusArea: string;
      category?: InterviewRoundType;
    }>(
      `You are an Expert Interviewer. Generate ONE opening interview question (language: ${language}). Return JSON { "question": string, "focusArea": string, "category": "${params.roundType}" }. Only reference verified skills/projects. Never predict hiring probability.`,
      `Role: ${params.targetRole} | Round: ${params.roundType} | Verified Skills: ${verifiedSkills.slice(0, 6).join(', ')} | Skill Gap: ${gapSkill} | Project: ${topProject}. ${companyContext}`,
      () => fallbackFirstQuestion
    );

    const firstQuestion = {
      questionId: 'q1',
      category: (aiResult?.category || params.roundType) as InterviewRoundType,
      question: aiResult?.question?.trim() || fallbackFirstQuestion.question,
      focusArea: aiResult?.focusArea?.trim() || fallbackFirstQuestion.focusArea,
      isFollowUp: false,
    };

    return InterviewSession.create({
      userId: params.userId,
      organizationId: params.organizationId,
      jobId: params.jobId,
      applicationId: params.applicationId,
      isMockSession: true,
      targetRole: params.targetRole,
      companyName: params.companyName || job?.company,
      roundType: params.roundType,
      language,
      maxQuestions: Math.max(1, Math.min(10, params.maxQuestions || 5)),
      status: 'in_progress',
      questions: [firstQuestion],
      overallScore: 0,
      communicationScore: 0,
      technicalScore: 0,
      strengths: [],
      improvements: [],
    });
  }

  private async generateNextAdaptiveQuestion(
    session: any,
    lastEvaluation: { focusArea: string; rubric: { relevance: number; specificity: number }; skipped?: boolean }
  ) {
    const nextIdx = session.questions.length + 1;
    if (nextIdx > (session.maxQuestions || 5)) {
      return null;
    }

    const [profile, memory] = await Promise.all([
      CandidateProfile.findOne({ userId: session.userId }),
      CareerMemory.findOne({ userId: session.userId }),
    ]);
    const verifiedSkills = memory?.verifiedSkills?.length
      ? memory.verifiedSkills
      : (profile?.skills || []).map((s) => s.name);

    const needsFollowUp =
      !lastEvaluation.skipped &&
      (lastEvaluation.rubric.relevance < 70 || lastEvaluation.rubric.specificity < 70);

    const nextSkill = verifiedSkills[(nextIdx - 1) % Math.max(1, verifiedSkills.length)] || 'System Reliability';
    const nextCategory: InterviewRoundType =
      session.roundType === 'mixed'
        ? (['technical', 'behavioral', 'hr', 'system_design'][nextIdx % 4] as InterviewRoundType)
        : session.roundType;

    const fallbackQuestion = needsFollowUp
      ? {
          questionId: `q${nextIdx}`,
          category: nextCategory,
          question: `Follow-up on ${lastEvaluation.focusArea}: can you share a concrete example with exact steps, trade-offs, and measurable results?`,
          focusArea: `${lastEvaluation.focusArea} (Follow-up)`,
          isFollowUp: true,
        }
      : {
          questionId: `q${nextIdx}`,
          category: nextCategory,
          question:
            nextCategory === 'behavioral' || nextCategory === 'hr'
              ? `Describe a challenging collaboration or ambiguity you resolved while working with ${nextSkill}.`
              : `How would you diagnose latency or reliability regressions in a ${session.targetRole} workload using ${nextSkill}?`,
          focusArea: nextSkill,
          isFollowUp: false,
        };

    const aiNext = await this.aiService.generateJSON<{ question: string; focusArea: string }>(
      `Generate ONE next interview question (language: ${session.language || 'en'}). ${needsFollowUp ? 'Probe the weak area with a focused follow-up.' : 'Move to the next relevant topic.'} Return JSON { "question": string, "focusArea": string }.`,
      `Role: ${session.targetRole} | Previous Focus: ${lastEvaluation.focusArea} | Verified Skills: ${verifiedSkills.slice(0, 5).join(', ')}`,
      () => fallbackQuestion
    );

    return {
      questionId: `q${nextIdx}`,
      category: nextCategory,
      question: aiNext?.question?.trim() || fallbackQuestion.question,
      focusArea: aiNext?.focusArea?.trim() || fallbackQuestion.focusArea,
      isFollowUp: needsFollowUp,
    };
  }

  /**
   * Scores an answer with transparent rubric, cited excerpts, grounded sample response, and adaptive next question.
   * Idempotent on duplicate retries for the same questionId/idempotencyKey.
   */
  public async submitAnswer(params: {
    userId: string;
    sessionId: string;
    questionId: string;
    answer: string;
    inputMode?: 'text' | 'voice';
    idempotencyKey?: string;
  }) {
    const session = await InterviewSession.findOne({ _id: params.sessionId, userId: params.userId });
    if (!session) {
      throw Object.assign(new Error('Interview session not found'), { statusCode: 404 });
    }
    if (session.status === 'paused') {
      throw Object.assign(new Error('Interview session is paused. Resume before submitting answers.'), { statusCode: 409 });
    }

    const qIdx = session.questions.findIndex((q) => q.questionId === params.questionId);
    if (qIdx < 0) {
      throw Object.assign(new Error('Question not found in session'), { statusCode: 404 });
    }

    const q = session.questions[qIdx];
    if (
      q.answeredAt &&
      (q.userAnswer === params.answer || (params.idempotencyKey && q.idempotencyKey === params.idempotencyKey))
    ) {
      return { session, evaluation: q, duplicateSuppressed: true };
    }
    if (q.answeredAt) {
      throw Object.assign(new Error('Question already answered in this session.'), { statusCode: 409 });
    }

    const canQueryProfile =
      mongoose.connection.readyState === 1 || CandidateProfile.findOne !== mongoose.Model.findOne;
    const profile = canQueryProfile
      ? await Promise.resolve(CandidateProfile.findOne({ userId: params.userId })).catch(() => null)
      : null;
    const verifiedSkills = (profile?.skills || []).map((s) => s.name);
    const verifiedProjects = (profile?.projects || []).map((p) => p.name);

    const words = params.answer.trim().split(/\s+/).filter(Boolean);
    const sentences = params.answer
      .split(/[.!?।]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 8);
    const citedExcerpts = sentences.slice(0, 2);

    const hasMetrics = /\b\d+(?:\.\d+)?%|\b\d+ms|\b\d+x\b|\b\d{2,}\b/i.test(params.answer);
    const hasStructure = /(situation|task|action|result|because|therefore|implemented|designed|measured|maine|kyunki|isliye|toh)/i.test(
      params.answer
    );
    const mentionsVerifiedSkill = verifiedSkills.some((s) =>
      params.answer.toLowerCase().includes(s.toLowerCase())
    );

    const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
    const relevance = clamp(50 + Math.min(30, words.length * 0.7) + (mentionsVerifiedSkill ? 15 : 0));
    const structure = clamp(45 + (hasStructure ? 30 : 10) + Math.min(20, sentences.length * 5));
    const specificity = clamp(40 + (hasMetrics ? 35 : 5) + Math.min(20, words.length * 0.4));
    const accuracy: number | null = verifiedSkills.length > 0 ? clamp(mentionsVerifiedSkill ? 85 : 65) : null;

    const groundedSkillText = verifiedSkills.slice(0, 3).join(', ') || 'your verified core skills';
    const groundedProjectText = verifiedProjects[0] || 'your verified project work';
    const groundedSampleResponse =
      `In ${groundedProjectText}, I applied ${groundedSkillText} to address ${q.focusArea}. ` +
      `First, I identified the bottleneck, implemented a structured fix, and validated the change with tests.`;

    const heuristicEval = {
      rubric: { relevance, accuracy, structure, specificity },
      citedExcerpts,
      strengths: [
        hasStructure ? 'Clear reasoning flow in your response.' : 'Addressed the core prompt directly.',
        ...(hasMetrics ? ['Included concrete numbers/metrics.'] : []),
      ],
      corrections: [
        ...(hasMetrics ? [] : ['Add measurable outcomes (latency, error rate, or delivery time) where accurate.']),
        ...(hasStructure ? [] : ['Use Situation -> Action -> Result structure to sharpen clarity.']),
      ],
      groundedSampleResponse,
      nextPracticeTask: `Practice a 60-second ${session.language === 'hinglish' ? 'Hinglish' : 'English'} explanation of ${q.focusArea} anchored on ${groundedProjectText}.`,
      feedback: hasMetrics && hasStructure
        ? 'Strong structured explanation with measurable impact.'
        : 'Good foundation — tighten structure and add verifiable impact metrics.',
      idealOutline: `1. Context for ${q.focusArea}. 2. Concrete technical/team action. 3. Verified outcome.`,
    };

    const evalOut = await this.aiService.generateJSON<Partial<typeof heuristicEval>>(
      `Evaluate this interview answer (${session.language || 'en'}). Return JSON with rubric {relevance, accuracy, structure, specificity} (0-100), strengths[], corrections[], groundedSampleResponse (ONLY use verified skills: ${groundedSkillText} and projects: ${groundedProjectText}; never invent claims or predict hiring probability), nextPracticeTask, feedback.`,
      `Question (${q.focusArea}): ${q.question}\nCandidate Answer: ${params.answer}`,
      () => heuristicEval
    );

    const finalRubric = {
      relevance: clamp(evalOut?.rubric?.relevance ?? heuristicEval.rubric.relevance),
      accuracy:
        evalOut?.rubric?.accuracy === null
          ? null
          : typeof evalOut?.rubric?.accuracy === 'number'
          ? clamp(evalOut.rubric.accuracy)
          : heuristicEval.rubric.accuracy,
      structure: clamp(evalOut?.rubric?.structure ?? heuristicEval.rubric.structure),
      specificity: clamp(evalOut?.rubric?.specificity ?? heuristicEval.rubric.specificity),
    };

    const commScore = clamp((finalRubric.relevance + finalRubric.structure) / 2);
    const techScore = clamp(
      finalRubric.accuracy !== null
        ? (finalRubric.accuracy + finalRubric.specificity) / 2
        : (finalRubric.relevance + finalRubric.specificity) / 2
    );

    session.questions[qIdx].userAnswer = params.answer;
    session.questions[qIdx].idempotencyKey = params.idempotencyKey;
    session.questions[qIdx].inputMode = params.inputMode || 'text';
    session.questions[qIdx].communicationScore = commScore;
    session.questions[qIdx].technicalScore = techScore;
    session.questions[qIdx].rubric = finalRubric;
    session.questions[qIdx].citedExcerpts = citedExcerpts;
    session.questions[qIdx].strengths =
      Array.isArray(evalOut?.strengths) && evalOut.strengths.length > 0
        ? evalOut.strengths.slice(0, 4)
        : heuristicEval.strengths;
    session.questions[qIdx].corrections =
      Array.isArray(evalOut?.corrections) && evalOut.corrections.length > 0
        ? evalOut.corrections.slice(0, 4)
        : heuristicEval.corrections;
    session.questions[qIdx].groundedSampleResponse =
      typeof evalOut?.groundedSampleResponse === 'string' && evalOut.groundedSampleResponse.trim()
        ? evalOut.groundedSampleResponse.trim()
        : heuristicEval.groundedSampleResponse;
    session.questions[qIdx].nextPracticeTask =
      typeof evalOut?.nextPracticeTask === 'string' && evalOut.nextPracticeTask.trim()
        ? evalOut.nextPracticeTask.trim()
        : heuristicEval.nextPracticeTask;
    session.questions[qIdx].feedback =
      typeof evalOut?.feedback === 'string' && evalOut.feedback.trim()
        ? evalOut.feedback
        : heuristicEval.feedback;
    session.questions[qIdx].idealOutline = heuristicEval.idealOutline;
    session.questions[qIdx].answeredAt = new Date();

    const answered = session.questions.filter((item) => Boolean(item.userAnswer));
    if (answered.length > 0) {
      session.communicationScore = Math.round(
        answered.reduce((acc, item) => acc + (item.communicationScore || 0), 0) / answered.length
      );
      session.technicalScore = Math.round(
        answered.reduce((acc, item) => acc + (item.technicalScore || 0), 0) / answered.length
      );
      session.overallScore = Math.round((session.communicationScore + session.technicalScore) / 2);
    }

    if (session.questions.length < (session.maxQuestions || 5)) {
      const nextQ = await this.generateNextAdaptiveQuestion(session, {
        focusArea: q.focusArea,
        rubric: { relevance: finalRubric.relevance, specificity: finalRubric.specificity },
      });
      if (nextQ) {
        session.questions.push(nextQ);
      }
    } else {
      session.status = 'completed';
    }

    session.strengths = Array.from(
      new Set(
        answered
          .filter((item) => (item.technicalScore || 0) >= 75 || (item.communicationScore || 0) >= 75)
          .map((item) => `Clear articulation on ${item.focusArea}`)
      )
    );
    session.improvements = Array.from(
      new Set(
        answered
          .filter((item) => (item.technicalScore || 0) < 75 || (item.communicationScore || 0) < 75)
          .map((item) => `Add concrete metrics and trade-off rationale for ${item.focusArea}`)
      )
    );

    await session.save();
    return { session, evaluation: session.questions[qIdx], duplicateSuppressed: false };
  }

  public async skipQuestion(params: { userId: string; sessionId: string; questionId: string }) {
    const session = await InterviewSession.findOne({ _id: params.sessionId, userId: params.userId });
    if (!session) {
      throw Object.assign(new Error('Interview session not found'), { statusCode: 404 });
    }
    const qIdx = session.questions.findIndex((q) => q.questionId === params.questionId);
    if (qIdx < 0) {
      throw Object.assign(new Error('Question not found in session'), { statusCode: 404 });
    }
    if (!session.questions[qIdx].answeredAt && !session.questions[qIdx].skipped) {
      session.questions[qIdx].skipped = true;
      session.questions[qIdx].answeredAt = new Date();
      if (session.questions.length < (session.maxQuestions || 5)) {
        const nextQ = await this.generateNextAdaptiveQuestion(session, {
          focusArea: session.questions[qIdx].focusArea,
          rubric: { relevance: 70, specificity: 70 },
          skipped: true,
        });
        if (nextQ) session.questions.push(nextQ);
      } else {
        session.status = 'completed';
      }
      await session.save();
    }
    return session;
  }

  public async setSessionPauseState(params: { userId: string; sessionId: string; paused: boolean }) {
    const session = await InterviewSession.findOne({ _id: params.sessionId, userId: params.userId });
    if (!session) {
      throw Object.assign(new Error('Interview session not found'), { statusCode: 404 });
    }
    if (session.status === 'completed') {
      throw Object.assign(new Error('Completed session cannot be paused or resumed'), { statusCode: 409 });
    }
    session.status = params.paused ? 'paused' : 'in_progress';
    await session.save();
    return session;
  }

  public async deleteSession(params: { userId: string; sessionId: string }) {
    const deleted = await InterviewSession.findOneAndDelete({ _id: params.sessionId, userId: params.userId });
    if (!deleted) {
      throw Object.assign(new Error('Interview session not found'), { statusCode: 404 });
    }
    return { deleted: true };
  }

  /**
   * Computes honest Skill Gap Report from live discovered Job market demand + verified Career Twin skills,
   * then builds a personalized 30/60/90-day Career Roadmap & project recommendations.
   */
  public async generateSkillGapAndRoadmap(params: {
    userId: string;
    organizationId?: string;
    targetRole: string;
    jobId?: string;
    weeklyHoursBudget?: number;
  }) {
    const weeklyHoursBudget = Math.max(1, Math.min(60, Math.round(params.weeklyHoursBudget || 8)));
    const phaseBudgetHours = weeklyHoursBudget * 4;

    const canQueryRoadmap =
      mongoose.connection.readyState === 1 || CareerRoadmap.findOne !== mongoose.Model.findOne;

    const [profile, memory, previousRoadmap] = await Promise.all([
      CandidateProfile.findOne({ userId: params.userId }),
      CareerMemory.findOne({ userId: params.userId }),
      canQueryRoadmap
        ? CareerRoadmap.findOne({ userId: params.userId }).sort({ createdAt: -1 }).lean().catch(() => null)
        : Promise.resolve(null),
    ]);

    const verifiedSkills = memory?.verifiedSkills?.length
      ? memory.verifiedSkills
      : (profile?.skills || []).map((s) => s.name);
    const verifiedLower = new Set(verifiedSkills.map((s) => s.toLowerCase().trim()));

    let rawJobs: any[] = [];
    if (params.jobId && mongoose.Types.ObjectId.isValid(params.jobId)) {
      const single = await Job.findById(params.jobId)
        .select('skillsRequired inferredSkills title company duplicateHash')
        .lean();
      if (single) rawJobs = [single];
    } else {
      const roleTokens = params.targetRole
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
        .map(escapeRegex);
      const roleRegex = roleTokens.length > 0 ? roleTokens.join('|') : escapeRegex(params.targetRole);
      rawJobs = await Job.find({
        isExpired: false,
        title: { $regex: roleRegex, $options: 'i' },
      })
        .select('skillsRequired inferredSkills title company duplicateHash')
        .limit(100)
        .lean();
    }

    // Deduplicate cohort by duplicateHash or normalized title+company
    const seenCohort = new Set<string>();
    const jobs: any[] = [];
    for (const j of rawJobs) {
      const dedupKey =
        j.duplicateHash ||
        `${String(j.title || '').toLowerCase().trim()}::${String(j.company || '').toLowerCase().trim()}`;
      if (seenCohort.has(dedupKey)) continue;
      seenCohort.add(dedupKey);
      jobs.push(j);
    }

    const freq = new Map<string, { label: string; count: number; requiredCount: number }>();
    for (const j of jobs) {
      const reqSet = new Set<string>((j.skillsRequired || []).map((s: string) => s.trim()).filter(Boolean));
      const prefSet = new Set<string>((j.inferredSkills || []).map((s: string) => s.trim()).filter(Boolean));
      for (const skill of reqSet) {
        const key = skill.toLowerCase();
        const existing = freq.get(key);
        if (existing) {
          existing.count += 1;
          existing.requiredCount += 1;
        } else {
          freq.set(key, { label: skill, count: 1, requiredCount: 1 });
        }
      }
      for (const skill of prefSet) {
        const key = skill.toLowerCase();
        if (reqSet.has(skill)) continue;
        const existing = freq.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          freq.set(key, { label: skill, count: 1, requiredCount: 0 });
        }
      }
    }

    const totalJobs = Math.max(jobs.length, 1);
    const sortedMarket = Array.from(freq.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 16);

    const marketDemandBreakdown = sortedMarket.map((item) => {
      const demandPercent = Math.round((item.count / totalJobs) * 100);
      const candidateHasSkill = verifiedLower.has(item.label.toLowerCase());
      const requirementType: 'required' | 'preferred' = item.requiredCount > 0 ? 'required' : 'preferred';
      const priority: 'critical' | 'recommended' | 'nice_to_have' =
        demandPercent >= 40 ? 'critical' : demandPercent >= 20 ? 'recommended' : 'nice_to_have';
      return {
        skill: item.label,
        demandCount: item.count,
        demandPercent,
        candidateHasSkill,
        requirementType,
        priority,
        userOverridden: false,
      };
    });

    const matchedSkills = marketDemandBreakdown.filter((i) => i.candidateHasSkill).map((i) => i.skill);
    const missingSkills = marketDemandBreakdown.filter((i) => !i.candidateHasSkill).map((i) => i.skill);

    const missingEvidence: string[] = [];
    if (jobs.length === 0) {
      missingEvidence.push('Empty cohort: no deduplicated job postings matched this target role.');
    }
    if (verifiedSkills.length === 0) {
      missingEvidence.push('No verified candidate skills on file yet.');
    }

    const readinessScore =
      marketDemandBreakdown.length > 0
        ? Math.round((matchedSkills.length / marketDemandBreakdown.length) * 100)
        : 0;

    const topMissing = missingSkills.slice(0, 6);
    const recommendations: string[] = [];
    if (topMissing.length > 0) {
      recommendations.push(
        `Focus next sprint on top market gaps for ${params.targetRole}: ${topMissing.slice(0, 3).join(', ')}.`
      );
    }
    if (jobs.length === 0) {
      recommendations.push('Run Job Discovery first so market demand percentages reflect live employer postings.');
    }

    const cohortDate = new Date();
    const report = await SkillGapReport.create({
      userId: params.userId,
      organizationId: params.organizationId,
      jobId: params.jobId && mongoose.Types.ObjectId.isValid(params.jobId) ? params.jobId : undefined,
      targetRole: params.targetRole,
      cohortDate,
      jobsAnalyzedCount: jobs.length,
      deduplicatedFromCount: rawJobs.length,
      verifiedCandidateSkills: verifiedSkills,
      matchedSkills,
      missingSkills,
      missingEvidence,
      readinessScore,
      marketDemandBreakdown,
      recommendations,
    });

    // Preserve completed tasks from previous roadmap on regeneration
    const completedMap = new Map<string, Date>();
    if (previousRoadmap?.phases) {
      for (const ph of previousRoadmap.phases) {
        for (const t of ph.tasks || []) {
          if (t.completed && t.taskKey) {
            completedMap.set(t.taskKey, t.completedAt ? new Date(t.completedAt) : new Date());
          }
        }
      }
    }

    const buildBudgetedTasks = (
      candidates: Array<{
        taskKey: string;
        title: string;
        desiredHours: number;
        prerequisites?: string[];
        practiceQuestion?: string;
        resourceLabel?: string;
      }>
    ) => {
      const tasks: any[] = [];
      let used = 0;
      for (const c of candidates) {
        const remaining = phaseBudgetHours - used;
        if (remaining <= 0) break;
        const hrs = Math.min(c.desiredHours, remaining);
        used += hrs;
        const completedAt = completedMap.get(c.taskKey);
        tasks.push({
          taskKey: c.taskKey,
          title: c.title,
          estimatedHours: hrs,
          completed: Boolean(completedAt),
          ...(completedAt ? { completedAt } : {}),
          prerequisites: c.prerequisites || [],
          practiceQuestion: c.practiceQuestion,
          resourceLabel: c.resourceLabel,
        });
      }
      return { tasks, allocatedHours: used };
    };

    const p30 = buildBudgetedTasks([
      {
        taskKey: 'p30-core-gap',
        title: `Build hands-on proficiency in ${topMissing[0] || verifiedSkills[0] || 'core testing'}`,
        desiredHours: Math.max(2, Math.round(phaseBudgetHours * 0.5)),
        prerequisites: verifiedSkills.slice(0, 2),
        practiceQuestion: `Explain the core trade-offs of ${topMissing[0] || verifiedSkills[0] || 'testing'} in production.`,
        resourceLabel: 'Official documentation & small sandbox repo',
      },
      {
        taskKey: 'p30-dsa-fundamentals',
        title: 'Complete timed problem-solving & debugging drills',
        desiredHours: Math.max(2, Math.round(phaseBudgetHours * 0.5)),
        prerequisites: ['Basic data structures'],
        practiceQuestion: 'Walk through time/space complexity of your last optimization.',
      },
    ]);

    const p60 = buildBudgetedTasks([
      {
        taskKey: 'p60-capstone',
        title: `Ship portfolio module integrating ${topMissing.slice(0, 2).join(', ') || 'caching & tests'}`,
        desiredHours: Math.max(2, Math.round(phaseBudgetHours * 0.6)),
        prerequisites: [topMissing[0] || verifiedSkills[0] || 'Core module'],
        practiceQuestion: 'How did you verify failure modes and edge cases?',
      },
      {
        taskKey: 'p60-mock-rounds',
        title: 'Complete 2 adaptive mock rounds in Interview Studio',
        desiredHours: Math.max(2, Math.round(phaseBudgetHours * 0.4)),
      },
    ]);

    const p90 = buildBudgetedTasks([
      {
        taskKey: 'p90-targeted-apps',
        title: 'Review high-match verified ATS listings & tailor resumes',
        desiredHours: Math.max(2, Math.round(phaseBudgetHours * 0.5)),
      },
      {
        taskKey: 'p90-system-design',
        title: 'Write 2 architecture case studies from verified project work',
        desiredHours: Math.max(2, Math.round(phaseBudgetHours * 0.5)),
      },
    ]);

    const roadmap = await CareerRoadmap.create({
      userId: params.userId,
      organizationId: params.organizationId,
      skillGapReportId: report._id,
      targetRole: params.targetRole,
      weeklyHoursBudget,
      completedLearningSkills: previousRoadmap?.completedLearningSkills || [],
      phases: [
        {
          phase: '30_days',
          title: 'Days 1–30: Core Foundation & Priority Skill Gaps',
          allocatedHours: p30.allocatedHours,
          focusSkills: topMissing.slice(0, 2).length ? topMissing.slice(0, 2) : verifiedSkills.slice(0, 2),
          milestones: p30.tasks.map((t) => t.title),
          tasks: p30.tasks,
          deliverableProject: `Starter Module featuring ${topMissing[0] || 'TypeScript + Testing'}`,
        },
        {
          phase: '60_days',
          title: 'Days 31–60: Applied Portfolio Build & Architecture Depth',
          allocatedHours: p60.allocatedHours,
          focusSkills: topMissing.slice(2, 4).length ? topMissing.slice(2, 4) : ['Docker', 'Redis'],
          milestones: p60.tasks.map((t) => t.title),
          tasks: p60.tasks,
          deliverableProject: `${params.targetRole} Capstone with Live Telemetry`,
        },
        {
          phase: '90_days',
          title: 'Days 61–90: Interview Readiness & Targeted Applications',
          allocatedHours: p90.allocatedHours,
          focusSkills: verifiedSkills.slice(0, 4),
          milestones: p90.tasks.map((t) => t.title),
          tasks: p90.tasks,
          deliverableProject: 'System Design Case Studies & Mock Interview Portfolio',
        },
      ],
      projectRecommendations: [
        {
          title: `${params.targetRole} Production Telemetry Service`,
          description: `Real-world project designed to close gaps in ${topMissing.slice(0, 3).join(', ') || 'API reliability, caching, and automated tests'}.`,
          skillsCovered: topMissing.slice(0, 3).length ? topMissing.slice(0, 3) : ['TypeScript', 'Node.js', 'Redis'],
          estimatedHours: Math.min(24, phaseBudgetHours),
        },
      ],
    });

    return { report, roadmap };
  }

  public async overrideSkillClassification(params: {
    userId: string;
    reportId: string;
    skill: string;
    candidateHasSkill?: boolean;
    requirementType?: 'required' | 'preferred';
  }) {
    const report = await SkillGapReport.findOne({ _id: params.reportId, userId: params.userId });
    if (!report) {
      throw Object.assign(new Error('Skill gap report not found'), { statusCode: 404 });
    }
    const item = report.marketDemandBreakdown.find(
      (i) => i.skill.toLowerCase() === params.skill.toLowerCase()
    );
    if (!item) {
      throw Object.assign(new Error('Skill not found in report'), { statusCode: 404 });
    }
    if (typeof params.candidateHasSkill === 'boolean') {
      item.candidateHasSkill = params.candidateHasSkill;
      item.userOverridden = true;
    }
    if (params.requirementType) {
      item.requirementType = params.requirementType;
      item.userOverridden = true;
    }

    report.matchedSkills = report.marketDemandBreakdown.filter((i) => i.candidateHasSkill).map((i) => i.skill);
    report.missingSkills = report.marketDemandBreakdown.filter((i) => !i.candidateHasSkill).map((i) => i.skill);
    report.readinessScore =
      report.marketDemandBreakdown.length > 0
        ? Math.round((report.matchedSkills.length / report.marketDemandBreakdown.length) * 100)
        : 0;

    await report.save();
    return report;
  }

  public async toggleRoadmapTask(params: {
    userId: string;
    roadmapId: string;
    taskKey: string;
    completed: boolean;
  }) {
    const roadmap = await CareerRoadmap.findOne({ _id: params.roadmapId, userId: params.userId });
    if (!roadmap) {
      throw Object.assign(new Error('Career roadmap not found'), { statusCode: 404 });
    }
    let found = false;
    for (const ph of roadmap.phases) {
      for (const t of ph.tasks || []) {
        if (t.taskKey === params.taskKey) {
          t.completed = params.completed;
          t.completedAt = params.completed ? new Date() : undefined;
          found = true;
        }
      }
    }
    if (!found) {
      throw Object.assign(new Error('Roadmap task not found'), { statusCode: 404 });
    }
    await roadmap.save();
    return roadmap;
  }

  /**
   * Drafts a human-approved recruiter follow-up message grounded strictly in real application & contact data.
   */
  public async composeFollowUpDraft(params: {
    userId: string;
    recruiterId: string;
    applicationId?: string;
    channel?: 'email' | 'whatsapp';
    followUpType?: FollowUpType;
    timezone?: string;
    cooldownDays?: number;
    paused?: boolean;
  }) {
    const [profile, recruiter] = await Promise.all([
      CandidateProfile.findOne({ userId: params.userId }),
      RecruiterContact.findOne({ _id: params.recruiterId, userId: params.userId }),
    ]);

    if (!recruiter) {
      throw Object.assign(new Error('Recruiter contact not found'), { statusCode: 404 });
    }
    if (recruiter.optOut) {
      throw Object.assign(new Error('Follow-up blocked: recruiter has opted out / unsubscribed.'), { statusCode: 403 });
    }
    if (params.paused) {
      return {
        suppressed: true,
        suppressReason: 'Follow-up reminders paused by user.',
        requiresApproval: true,
        autoSendAllowed: false,
      };
    }

    let application: any = null;
    if (params.applicationId) {
      application = await Application.findOne({ _id: params.applicationId, userId: params.userId }).populate(
        'jobId',
        'title company'
      );
      if (!application) {
        throw Object.assign(new Error('Linked application not found'), { statusCode: 404 });
      }
    } else {
      const matchingApps = await Application.find({ userId: params.userId })
        .populate('jobId', 'title company')
        .sort({ updatedAt: -1 })
        .limit(20);
      const companyMatches = matchingApps.filter(
        (a: any) =>
          a.jobId?.company &&
          a.jobId.company.toLowerCase().includes(recruiter.company.toLowerCase())
      );
      if (companyMatches.length > 1) {
        return {
          requiresApplicationSelection: true,
          candidateApplications: companyMatches.map((a: any) => ({
            applicationId: a._id.toString(),
            title: a.jobId?.title,
            company: a.jobId?.company,
            status: a.status,
          })),
          requiresApproval: true,
          autoSendAllowed: false,
        };
      }
      application = companyMatches[0] || null;
    }

    if (application && ['rejected', 'withdrawn'].includes(application.status)) {
      return {
        suppressed: true,
        suppressReason: `Follow-up cancelled because application is ${application.status}.`,
        requiresApproval: true,
        autoSendAllowed: false,
      };
    }

    const followUpType: FollowUpType = params.followUpType || 'application_status';
    const roleTitle = (application?.jobId as any)?.title || 'Software Engineering role';
    const companyName = (application?.jobId as any)?.company || recruiter.company;
    const candidateName = profile?.fullName || 'Candidate';
    const lastContactAt = recruiter.lastContactedAt || application?.appliedAt || application?.updatedAt || null;

    const schedule = computeNextFollowUpWindow({
      now: new Date(),
      lastContactAt: lastContactAt ? new Date(lastContactAt) : null,
      timezone: params.timezone || 'Asia/Kolkata',
      cooldownDays: params.cooldownDays ?? 3,
    });

    const typeTemplates: Record<FollowUpType, { subject: string; lead: string; reason: string }> = {
      application_status: {
        subject: `Following up: ${roleTitle} application at ${companyName} — ${candidateName}`,
        lead: `I am following up regarding my application for the ${roleTitle} role at ${companyName}.`,
        reason: 'Check status after cooldown window on active application.',
      },
      interview_thank_you: {
        subject: `Thank you — ${roleTitle} interview at ${companyName}`,
        lead: `Thank you for coordinating the ${roleTitle} interview with the ${companyName} team. I enjoyed learning more about the engineering roadmap.`,
        reason: 'Post-interview thank-you note.',
      },
      delayed_decision: {
        subject: `Checking in on timeline: ${roleTitle} at ${companyName}`,
        lead: `I wanted to politely check in on the decision timeline for the ${roleTitle} role at ${companyName}.`,
        reason: 'Polite check-in after extended decision wait.',
      },
      offer_clarification: {
        subject: `Offer clarification: ${roleTitle} at ${companyName}`,
        lead: `Thank you for the ${roleTitle} offer at ${companyName}. I had a quick clarification question on the compensation/joining details.`,
        reason: 'Clarify open offer terms prior to acceptance.',
      },
    };

    const tpl = typeTemplates[followUpType];
    return {
      suppressed: false,
      draftId: `fup-${Date.now()}`,
      followUpType,
      recipient: {
        recruiterId: recruiter._id.toString(),
        name: recruiter.name,
        email: recruiter.email,
        company: recruiter.company,
      },
      linkedApplication: application
        ? {
            applicationId: application._id.toString(),
            title: roleTitle,
            company: companyName,
            status: application.status,
          }
        : null,
      lastContactAt: lastContactAt ? new Date(lastContactAt).toISOString() : null,
      proposedSendAt: schedule.proposedAt.toISOString(),
      scheduleAdjustments: {
        adjustedForWeekend: schedule.adjustedForWeekend,
        adjustedForQuietHours: schedule.adjustedForQuietHours,
        adjustedForCooldown: schedule.adjustedForCooldown,
      },
      reason: tpl.reason,
      subject: tpl.subject,
      body:
        params.channel === 'whatsapp'
          ? `Hi ${recruiter.name}, this is ${candidateName}. ${tpl.lead} Reply STOP if you prefer not to receive updates.`
          : `Hi ${recruiter.name},\n\nI hope your week is going well. ${tpl.lead} My background in ${(profile?.skills || []).slice(0, 3).map((s) => s.name).join(', ') || 'full-stack engineering'} aligns closely with the team's stack.\n\nBest regards,\n${candidateName}\n\nIf you prefer not to receive future messages, reply "Unsubscribe" and I will not reach out again.`,
      requiresApproval: true,
      autoSendAllowed: false,
      channel: params.channel || 'email',
    };
  }
}
