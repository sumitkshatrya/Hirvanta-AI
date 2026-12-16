import {
  Application,
  CandidateProfile,
  CareerMemory,
  CareerRoadmap,
  InterviewRoundType,
  InterviewSession,
  Job,
  RecruiterContact,
  SkillGapReport,
} from '../models';
import { AIService } from './AIService';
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
    jobId?: string;
    applicationId?: string;
  }) {
    if (params.applicationId) {
      const ownedApp = await Application.findOne({ _id: params.applicationId, userId: params.userId }).select('_id');
      if (!ownedApp) {
        throw Object.assign(new Error('Application not found'), { statusCode: 404 });
      }
    }

    const [profile, memory] = await Promise.all([
      CandidateProfile.findOne({ userId: params.userId }),
      CareerMemory.findOne({ userId: params.userId }),
    ]);

    const verifiedSkills = memory?.verifiedSkills?.length
      ? memory.verifiedSkills
      : (profile?.skills || []).map((s) => s.name);
    const primarySkill = verifiedSkills[0] || 'TypeScript';
    const secondarySkill = verifiedSkills[1] || 'Node.js';
    const topProject = profile?.projects?.[0]?.name || 'your primary full-stack project';

    const fallbackQuestions = [
      {
        questionId: 'q1',
        category: params.roundType,
        question:
          params.roundType === 'hr'
            ? `Walk me through your career progression and why ${params.targetRole}${params.companyName ? ` at ${params.companyName}` : ''} aligns with your goals.`
            : params.roundType === 'resume_based'
            ? `Deep-dive into ${topProject}: what architectural trade-offs did you make and what measurable impact did it achieve?`
            : `How would you design and optimize a production ${params.targetRole} service using ${primarySkill} and ${secondarySkill} under high concurrency?`,
        focusArea: params.roundType === 'hr' ? 'Role Motivation & Clarity' : primarySkill,
      },
      {
        questionId: 'q2',
        category: 'technical' as InterviewRoundType,
        question: `Explain a complex debugging or performance issue you solved involving ${primarySkill} or database indexing.`,
        focusArea: 'Root Cause & Engineering Depth',
      },
      {
        questionId: 'q3',
        category: 'resume_based' as InterviewRoundType,
        question: `Which verified achievement in your profile best demonstrates production ownership and testing discipline?`,
        focusArea: 'Ownership & Reliability',
      },
      {
        questionId: 'q4',
        category: 'hr' as InterviewRoundType,
        question: `Describe a disagreement with a teammate over technical design and how you reached consensus.`,
        focusArea: 'Collaboration & Communication (STAR)',
      },
    ];

    const aiResult = await this.aiService.generateJSON<{
      questions: Array<{ questionId?: string; category?: InterviewRoundType; question: string; focusArea: string }>;
    }>(
      'You are an Expert Technical Interviewer. Return JSON { "questions": [{ "questionId": "q1", "category": "technical|hr|resume_based|system_design", "question": "...", "focusArea": "..." }] }. Only reference verified skills and projects.',
      `Target Role: ${params.targetRole} | Round: ${params.roundType} | Verified Skills: ${verifiedSkills.slice(0, 6).join(', ')} | Project: ${topProject}`,
      () => ({ questions: fallbackQuestions })
    );

    const questions = (aiResult?.questions?.length ? aiResult.questions : fallbackQuestions).map((q, idx) => ({
      questionId: q.questionId || `q${idx + 1}`,
      category: (q.category || params.roundType) as InterviewRoundType,
      question: q.question,
      focusArea: q.focusArea || primarySkill,
    }));

    return InterviewSession.create({
      userId: params.userId,
      organizationId: params.organizationId,
      jobId: params.jobId,
      applicationId: params.applicationId,
      targetRole: params.targetRole,
      companyName: params.companyName,
      roundType: params.roundType,
      status: 'in_progress',
      questions,
      overallScore: 0,
      communicationScore: 0,
      technicalScore: 0,
      strengths: [],
      improvements: [],
    });
  }

  /**
   * Scores an answer with communication & technical clarity rubrics and updates session totals.
   */
  public async submitAnswer(params: {
    userId: string;
    sessionId: string;
    questionId: string;
    answer: string;
    inputMode?: 'text' | 'voice';
  }) {
    const session = await InterviewSession.findOne({ _id: params.sessionId, userId: params.userId });
    if (!session) {
      throw Object.assign(new Error('Interview session not found'), { statusCode: 404 });
    }

    const qIdx = session.questions.findIndex((q) => q.questionId === params.questionId);
    if (qIdx < 0) {
      throw Object.assign(new Error('Question not found in session'), { statusCode: 404 });
    }

    const q = session.questions[qIdx];
    const words = params.answer.trim().split(/\s+/).filter(Boolean);
    const hasMetrics = /\b\d+(?:\.\d+)?%|\b\d+ms|\b\d+x\b|\b\d{2,}\b/i.test(params.answer);
    const hasStructure = /(situation|task|action|result|because|therefore|implemented|designed|measured)/i.test(
      params.answer
    );

    const baseComm = Math.min(95, Math.max(40, 45 + Math.min(30, words.length * 0.6) + (hasStructure ? 15 : 0)));
    const baseTech = Math.min(95, Math.max(40, 48 + Math.min(25, words.length * 0.5) + (hasMetrics ? 18 : 0)));

    const heuristicEval = {
      communicationScore: Math.round(baseComm),
      technicalScore: Math.round(baseTech),
      feedback: hasMetrics && hasStructure
        ? 'Strong structured explanation with measurable impact.'
        : 'Good start — strengthen clarity using STAR structure and add real performance/scale numbers.',
      idealOutline: `1. Context & goal for ${q.focusArea}. 2. Technical trade-offs chosen. 3. Measurable outcome or lesson learned.`,
    };

    const evalOut = await this.aiService.generateJSON<typeof heuristicEval>(
      'Evaluate this candidate interview answer strictly and constructively. Return JSON { "communicationScore": number, "technicalScore": number, "feedback": string, "idealOutline": string }.',
      `Question (${q.focusArea}): ${q.question}\nCandidate Answer: ${params.answer}`,
      () => heuristicEval
    );

    const rawComm =
      typeof evalOut?.communicationScore === 'number' && Number.isFinite(evalOut.communicationScore)
        ? evalOut.communicationScore
        : heuristicEval.communicationScore;
    const rawTech =
      typeof evalOut?.technicalScore === 'number' && Number.isFinite(evalOut.technicalScore)
        ? evalOut.technicalScore
        : heuristicEval.technicalScore;

    session.questions[qIdx].userAnswer = params.answer;
    session.questions[qIdx].inputMode = params.inputMode || 'text';
    session.questions[qIdx].communicationScore = Math.max(0, Math.min(100, Math.round(rawComm)));
    session.questions[qIdx].technicalScore = Math.max(0, Math.min(100, Math.round(rawTech)));
    session.questions[qIdx].feedback =
      typeof evalOut?.feedback === 'string' && evalOut.feedback.trim()
        ? evalOut.feedback
        : heuristicEval.feedback;
    session.questions[qIdx].idealOutline =
      typeof evalOut?.idealOutline === 'string' && evalOut.idealOutline.trim()
        ? evalOut.idealOutline
        : heuristicEval.idealOutline;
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
      if (answered.length === session.questions.length) {
        session.status = 'completed';
      }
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
    return { session, evaluation: session.questions[qIdx] };
  }

  /**
   * Computes honest Skill Gap Report from live discovered Job market demand + verified Career Twin skills,
   * then builds a personalized 30/60/90-day Career Roadmap & project recommendations.
   */
  public async generateSkillGapAndRoadmap(params: {
    userId: string;
    organizationId?: string;
    targetRole: string;
  }) {
    const [profile, memory] = await Promise.all([
      CandidateProfile.findOne({ userId: params.userId }),
      CareerMemory.findOne({ userId: params.userId }),
    ]);

    const verifiedSkills = memory?.verifiedSkills?.length
      ? memory.verifiedSkills
      : (profile?.skills || []).map((s) => s.name);
    const verifiedLower = new Set(verifiedSkills.map((s) => s.toLowerCase().trim()));

    const roleTokens = params.targetRole
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2)
      .map(escapeRegex);

    const roleRegex = roleTokens.length > 0 ? roleTokens.join('|') : escapeRegex(params.targetRole);
    let jobs = await Job.find({
      isExpired: false,
      title: { $regex: roleRegex, $options: 'i' },
    })
      .select('skillsRequired title')
      .limit(100)
      .lean();

    if (jobs.length === 0) {
      jobs = await Job.find({ isExpired: false }).select('skillsRequired title').limit(50).lean();
    }

    const freq = new Map<string, { label: string; count: number }>();
    for (const j of jobs) {
      for (const skill of j.skillsRequired || []) {
        const clean = skill.trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        const existing = freq.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          freq.set(key, { label: clean, count: 1 });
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
      const priority: 'critical' | 'recommended' | 'nice_to_have' =
        demandPercent >= 40 ? 'critical' : demandPercent >= 20 ? 'recommended' : 'nice_to_have';
      return {
        skill: item.label,
        demandCount: item.count,
        demandPercent,
        candidateHasSkill,
        priority,
      };
    });

    const matchedSkills = marketDemandBreakdown.filter((i) => i.candidateHasSkill).map((i) => i.skill);
    const missingSkills = marketDemandBreakdown.filter((i) => !i.candidateHasSkill).map((i) => i.skill);

    const readinessScore =
      marketDemandBreakdown.length > 0
        ? Math.round((matchedSkills.length / marketDemandBreakdown.length) * 100)
        : verifiedSkills.length >= 5
        ? 75
        : 50;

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

    const report = await SkillGapReport.create({
      userId: params.userId,
      organizationId: params.organizationId,
      targetRole: params.targetRole,
      jobsAnalyzedCount: jobs.length,
      verifiedCandidateSkills: verifiedSkills,
      matchedSkills,
      missingSkills,
      readinessScore,
      marketDemandBreakdown,
      recommendations,
    });

    const roadmap = await CareerRoadmap.create({
      userId: params.userId,
      organizationId: params.organizationId,
      skillGapReportId: report._id,
      targetRole: params.targetRole,
      phases: [
        {
          phase: '30_days',
          title: 'Days 1–30: Core Foundation & Priority Skill Gaps',
          focusSkills: topMissing.slice(0, 2).length ? topMissing.slice(0, 2) : verifiedSkills.slice(0, 2),
          milestones: [
            `Build hands-on proficiency in ${topMissing[0] || verifiedSkills[0] || 'core backend/frontend testing'}`,
            'Complete 20 timed DSA & system design fundamentals',
            'Verify all Career Twin facts and optimize ATS resume metrics',
          ],
          deliverableProject: `Production Starter Module featuring ${topMissing[0] || 'TypeScript + Testing'}`,
        },
        {
          phase: '60_days',
          title: 'Days 31–60: Applied Portfolio Build & Architecture Depth',
          focusSkills: topMissing.slice(2, 4).length ? topMissing.slice(2, 4) : ['Docker', 'Redis'],
          milestones: [
            `Ship deployed full-stack app integrating ${topMissing.slice(0, 3).join(', ') || 'caching & CI/CD'}`,
            'Complete 4 mock technical & resume-based rounds in Interview Studio',
          ],
          deliverableProject: `${params.targetRole} End-to-End Capstone with Live Telemetry`,
        },
        {
          phase: '90_days',
          title: 'Days 61–90: Interview Readiness & Targeted Applications',
          focusSkills: verifiedSkills.slice(0, 4),
          milestones: [
            'Target high-match verified ATS listings with tailored resumes',
            'Execute 1-to-1 recruiter outreach and systematic follow-ups',
          ],
          deliverableProject: 'System Design Case Studies & Mock Interview Portfolio >= 80% score',
        },
      ],
      projectRecommendations: [
        {
          title: `${params.targetRole} Production Telemetry Service`,
          description: `Real-world project designed to close gaps in ${topMissing.slice(0, 3).join(', ') || 'API reliability, caching, and automated tests'}.`,
          skillsCovered: topMissing.slice(0, 3).length ? topMissing.slice(0, 3) : ['TypeScript', 'Node.js', 'Redis'],
          estimatedHours: 24,
        },
      ],
    });

    return { report, roadmap };
  }

  /**
   * Drafts a human-approved recruiter follow-up message grounded strictly in real application & contact data.
   */
  public async composeFollowUpDraft(params: {
    userId: string;
    recruiterId: string;
    applicationId?: string;
    channel?: 'email' | 'whatsapp';
  }) {
    const [profile, recruiter, application] = await Promise.all([
      CandidateProfile.findOne({ userId: params.userId }),
      RecruiterContact.findOne({ _id: params.recruiterId, userId: params.userId }),
      params.applicationId
        ? Application.findOne({ _id: params.applicationId, userId: params.userId }).populate('jobId', 'title company')
        : Promise.resolve(null),
    ]);

    if (!recruiter) {
      throw Object.assign(new Error('Recruiter contact not found'), { statusCode: 404 });
    }

    const roleTitle = (application?.jobId as any)?.title || 'Software Engineering role';
    const companyName = (application?.jobId as any)?.company || recruiter.company;
    const candidateName = profile?.fullName || 'Candidate';

    const draft = {
      subject: `Following up: ${roleTitle} application at ${companyName} — ${candidateName}`,
      body:
        params.channel === 'whatsapp'
          ? `Hi ${recruiter.name}, this is ${candidateName}. I applied for the ${roleTitle} role at ${companyName} and wanted to share my quick availability for an introductory chat. Reply STOP if you prefer not to receive updates.`
          : `Hi ${recruiter.name},\n\nI hope your week is going well. I am following up regarding my application for the ${roleTitle} role at ${companyName}. My background in ${(profile?.skills || []).slice(0, 3).map((s) => s.name).join(', ') || 'full-stack engineering'} aligns closely with the team's stack.\n\nHappy to share additional context or schedule a brief conversation at your convenience.\n\nBest regards,\n${candidateName}\n\nIf you prefer not to receive future messages, reply "Unsubscribe" and I will not reach out again.`,
      requiresApproval: true,
      channel: params.channel || 'email',
    };

    return draft;
  }
}
