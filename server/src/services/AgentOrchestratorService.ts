import mongoose from 'mongoose';
import { z } from 'zod';
import { JobDiscoveryService } from './JobDiscoveryService';
import { JobMatchingService } from './JobMatchingService';
import { ResumeIntelligenceService } from './ResumeIntelligenceService';
import { ApplicationGenerationService } from './ApplicationGenerationService';
import { ApplicationSubmissionService } from './ApplicationSubmissionService';
import { EmailMonitoringService } from './EmailMonitoringService';
import { CareerTwinService } from './CareerTwinService';
import { RecruiterOutreachService } from './RecruiterOutreachService';
import { AIService } from './AIService';
import { PLAN_CATALOG } from './BillingService';
import { CandidateProfile } from '../models/CandidateProfile';
import { AutomationSettings } from '../models/AutomationSettings';
import { Job } from '../models/Job';
import { Application } from '../models/Application';
import { AuditLog } from '../models/AuditLog';
import { AgentExecutionState } from '../models/AgentExecutionState';
import { RecruiterContact } from '../models/RecruiterContact';
import { User } from '../models/User';
import { JobSource } from '@hirvanta/shared';
import { logger } from '../utils/logger';

export type SpecializedAgentType =
  | 'career_profile'
  | 'job_research'
  | 'job_verification'
  | 'job_matching'
  | 'resume_intelligence'
  | 'application_generation'
  | 'application_submission'
  | 'recruiter_outreach'
  | 'email_intelligence'
  | 'interview_preparation'
  | 'career_analytics';

export interface AgentPolicyContract {
  agentType: SpecializedAgentType;
  agentName: string;
  responsibility: string;
  requiredPermissions: string[];
  timeoutMs: number;
  maxRetries: number;
  maxCostCredits: number;
  requiresHumanApproval: boolean;
  inputSchema: z.ZodType<Record<string, unknown>>;
  outputSchema: z.ZodType<Record<string, unknown>>;
}

export interface AgentRunResult {
  agentName: string;
  success: boolean;
  summary: string;
  data?: Record<string, any>;
  durationMs: number;
}

/**
 * Central AI Career Agent coordinating 9 specialized domain agents with strict factual guards,
 * execution limits, and persistent audit logging.
 */
export class AgentOrchestratorService {
  private static instance: AgentOrchestratorService;

  private discoveryService = new JobDiscoveryService();
  private matchingService = new JobMatchingService();
  private resumeService = new ResumeIntelligenceService();
  private generationService = new ApplicationGenerationService();
  private submissionService = new ApplicationSubmissionService();
  private emailMonitoringService = new EmailMonitoringService();
  private careerTwinService = CareerTwinService.getInstance();
  private outreachService = new RecruiterOutreachService();
  private aiService = AIService.getInstance();

  private static readonly DAILY_CREDIT_BUDGET = 100;

  public static readonly AGENT_CONTRACTS: Record<SpecializedAgentType, AgentPolicyContract> = {
    career_profile: {
      agentType: 'career_profile',
      agentName: 'CareerProfileAgent',
      responsibility: 'Synchronizes verified Career Twin facts, skill gaps, and completeness metrics.',
      requiredPermissions: ['profile:read', 'profile:write'],
      timeoutMs: 15000,
      maxRetries: 1,
      maxCostCredits: 2,
      requiresHumanApproval: false,
      inputSchema: z.object({ syncFacts: z.boolean().default(true) }),
      outputSchema: z.object({
        syncedFactsCount: z.number(),
        verifiedFactsCount: z.number(),
        pendingFactsCount: z.number(),
      }),
    },
    job_research: {
      agentType: 'job_research',
      agentName: 'JobResearchAgent',
      responsibility: 'Discovers live openings across approved ATS boards and career pages.',
      requiredPermissions: ['jobs:read', 'jobs:discover'],
      timeoutMs: 45000,
      maxRetries: 1,
      maxCostCredits: 3,
      requiresHumanApproval: false,
      inputSchema: z.object({ sources: z.array(z.string()).optional() }),
      outputSchema: z.object({
        totalFetched: z.number(),
        newlyInserted: z.number(),
      }),
    },
    job_verification: {
      agentType: 'job_verification',
      agentName: 'JobVerificationAgent',
      responsibility: 'Revalidates active job URLs and flags expired/unreachable listings.',
      requiredPermissions: ['jobs:read', 'jobs:verify'],
      timeoutMs: 30000,
      maxRetries: 1,
      maxCostCredits: 2,
      requiresHumanApproval: false,
      inputSchema: z.object({ limit: z.number().min(1).max(100).default(25) }),
      outputSchema: z.object({
        checked: z.number(),
        expiredMarked: z.number(),
      }),
    },
    job_matching: {
      agentType: 'job_matching',
      agentName: 'JobMatchingAgent',
      responsibility: 'Evaluates 9-criteria India-first job compatibility with transparent score explanations.',
      requiredPermissions: ['jobs:read', 'matching:run'],
      timeoutMs: 25000,
      maxRetries: 1,
      maxCostCredits: 4,
      requiresHumanApproval: false,
      inputSchema: z.object({ limit: z.number().min(1).max(100).default(50) }),
      outputSchema: z.object({
        evaluatedCount: z.number(),
        topScore: z.number(),
      }),
    },
    resume_intelligence: {
      agentType: 'resume_intelligence',
      agentName: 'ResumeIntelligenceAgent',
      responsibility: 'Runs ATS keyword matching, missing-skill diagnostics, and fact-grounded suggestions.',
      requiredPermissions: ['profile:read', 'resume:analyze'],
      timeoutMs: 25000,
      maxRetries: 1,
      maxCostCredits: 5,
      requiresHumanApproval: false,
      inputSchema: z.object({
        jobTitle: z.string().min(2),
        jobDescription: z.string().min(10),
        requiredSkills: z.array(z.string()).default([]),
      }),
      outputSchema: z.object({
        atsScore: z.number(),
        matchedKeywords: z.array(z.string()),
        missingKeywords: z.array(z.string()),
      }),
    },
    application_generation: {
      agentType: 'application_generation',
      agentName: 'ApplicationGenerationAgent',
      responsibility: 'Prepares tailored cover letter, screening answers, and factual resume snapshot.',
      requiredPermissions: ['applications:write'],
      timeoutMs: 30000,
      maxRetries: 1,
      maxCostCredits: 6,
      requiresHumanApproval: false,
      inputSchema: z.object({
        jobId: z.string().min(10),
        submissionMethod: z.string().optional(),
      }),
      outputSchema: z.object({
        applicationId: z.string(),
        status: z.string(),
      }),
    },
    application_submission: {
      agentType: 'application_submission',
      agentName: 'ApplicationSubmissionAgent',
      responsibility: 'Executes approved ATS application submission with idempotency and rate limits.',
      requiredPermissions: ['applications:submit'],
      timeoutMs: 45000,
      maxRetries: 0,
      maxCostCredits: 5,
      requiresHumanApproval: true,
      inputSchema: z.object({
        applicationId: z.string().min(10),
        dryRun: z.boolean().default(false),
        skipAvailabilityCheck: z.boolean().default(false),
      }),
      outputSchema: z.object({
        applicationId: z.string(),
        status: z.string(),
        confirmationId: z.string().optional(),
      }),
    },
    recruiter_outreach: {
      agentType: 'recruiter_outreach',
      agentName: 'RecruiterOutreachAgent',
      responsibility: 'Composes 1-to-1 compliant recruiter outreach email (human approval required to send).',
      requiredPermissions: ['outreach:compose'],
      timeoutMs: 20000,
      maxRetries: 1,
      maxCostCredits: 4,
      requiresHumanApproval: true,
      inputSchema: z.object({
        recruiterId: z.string().min(10),
        jobTitle: z.string().optional(),
      }),
      outputSchema: z.object({
        subject: z.string(),
        body: z.string(),
        requiresApprovalToSend: z.boolean(),
      }),
    },
    email_intelligence: {
      agentType: 'email_intelligence',
      agentName: 'EmailIntelligenceAgent',
      responsibility: 'Monitors authorized Gmail/reply threads for interview invites and assessments.',
      requiredPermissions: ['email:read'],
      timeoutMs: 25000,
      maxRetries: 1,
      maxCostCredits: 3,
      requiresHumanApproval: false,
      inputSchema: z.object({}).default({}),
      outputSchema: z.object({
        messagesProcessed: z.number(),
        interviewsDetected: z.number(),
      }),
    },
    interview_preparation: {
      agentType: 'interview_preparation',
      agentName: 'InterviewPreparationAgent',
      responsibility: 'Generates role-specific technical, behavioral, and project deep-dive prep plans.',
      requiredPermissions: ['profile:read', 'interviews:prepare'],
      timeoutMs: 25000,
      maxRetries: 1,
      maxCostCredits: 5,
      requiresHumanApproval: false,
      inputSchema: z.object({
        jobTitle: z.string().min(2),
        company: z.string().optional().default('Target Company'),
        skills: z.array(z.string()).default([]),
      }),
      outputSchema: z.object({
        jobTitle: z.string(),
        questions: z.array(
          z.object({
            category: z.string(),
            question: z.string(),
            focusArea: z.string(),
          })
        ),
      }),
    },
    career_analytics: {
      agentType: 'career_analytics',
      agentName: 'CareerAnalyticsAgent',
      responsibility: 'Aggregates real submission funnel counts, interview conversions, and KPIs.',
      requiredPermissions: ['analytics:read'],
      timeoutMs: 15000,
      maxRetries: 1,
      maxCostCredits: 1,
      requiresHumanApproval: false,
      inputSchema: z.object({}).default({}),
      outputSchema: z.object({
        totalApps: z.number(),
        appliedApps: z.number(),
        interviews: z.number(),
        offers: z.number(),
        interviewRate: z.number(),
      }),
    },
  };

  private constructor() {}

  public static getInstance(): AgentOrchestratorService {
    if (!AgentOrchestratorService.instance) {
      AgentOrchestratorService.instance = new AgentOrchestratorService();
    }
    return AgentOrchestratorService.instance;
  }

  private async recordAgentAudit(
    agentName: string,
    userId: string | undefined,
    status: 'success' | 'failure',
    details: Record<string, any>
  ): Promise<void> {
    try {
      await AuditLog.create({
        userId: userId || undefined,
        action: `AGENT_${agentName.toUpperCase()}`,
        resourceType: 'AIAgent',
        status,
        details,
      });
    } catch {
      // Non-fatal if DB unavailable in unit tests
    }
  }

  /** 1. Job Research Agent */
  public async runJobResearchAgent(approvedSources?: JobSource[], userId?: string): Promise<AgentRunResult> {
    const start = Date.now();
    const res = userId ? await this.discoveryService.discoverForUser(userId, approvedSources)
      : await this.discoveryService.discoverAllJobs(approvedSources);
    const result: AgentRunResult = {
      agentName: 'JobResearchAgent',
      success: true,
      summary: `Discovered ${res.totalDiscovered} listings (${res.totalNew} new).`,
      data: res,
      durationMs: Date.now() - start,
    };
    await this.recordAgentAudit('JobResearchAgent', userId, 'success', result.data || {});
    return result;
  }

  /** 2. Job Verification Agent */
  public async runJobVerificationAgent(limit = 25, userId?: string): Promise<AgentRunResult> {
    const start = Date.now();
    const res = await this.discoveryService.verifyActiveListingsBatch(limit);
    const result: AgentRunResult = {
      agentName: 'JobVerificationAgent',
      success: true,
      summary: `Verified ${res.checked} listings (${res.expired} marked expired).`,
      data: res,
      durationMs: Date.now() - start,
    };
    await this.recordAgentAudit('JobVerificationAgent', userId, 'success', result.data || {});
    return result;
  }

  /** 3. Resume Intelligence Agent */
  public async runResumeIntelligenceAgent(rawText: string, userId?: string): Promise<AgentRunResult> {
    const start = Date.now();
    const parsed = await this.resumeService.analyzeResumeText(rawText);
    const result: AgentRunResult = {
      agentName: 'ResumeIntelligenceAgent',
      success: true,
      summary: `Extracted profile (${(parsed.skills || []).length} skills, ${(parsed.workHistory || []).length} roles).`,
      data: { completeness: parsed.completeness },
      durationMs: Date.now() - start,
    };
    await this.recordAgentAudit('ResumeIntelligenceAgent', userId, 'success', result.data || {});
    return result;
  }

  /** 4. Job Matching Agent */
  public async runJobMatchingAgent(userId: string, limit = 60): Promise<AgentRunResult> {
    const start = Date.now();
    const profile = await CandidateProfile.findOne({ userId });
    if (!profile) {
      return {
        agentName: 'JobMatchingAgent',
        success: false,
        summary: 'Candidate profile not found.',
        durationMs: Date.now() - start,
      };
    }

    const settings = await AutomationSettings.findOne({ userId });
    const sourceFilter =
      settings?.approvedSources && settings.approvedSources.length > 0
        ? { source: { $in: settings.approvedSources } }
        : {};
    const jobs = await Job.find({ isExpired: false, ...sourceFilter })
      .sort({ discoveredAt: -1 })
      .limit(limit);

    let evaluated = 0;
    let strongMatches = 0;
    let topScore = 0;
    for (const job of jobs) {
      const m = await this.matchingService.evaluateMatch(profile, job, settings);
      evaluated++;
      if (m.matchScore > topScore) topScore = m.matchScore;
      if (m.recommendation === 'strong_match') strongMatches++;
    }

    const result: AgentRunResult = {
      agentName: 'JobMatchingAgent',
      success: true,
      summary: `Evaluated ${evaluated} active jobs (${strongMatches} strong matches).`,
      data: { evaluated, evaluatedCount: evaluated, strongMatches, topScore },
      durationMs: Date.now() - start,
    };
    await this.recordAgentAudit('JobMatchingAgent', userId, 'success', result.data || {});
    return result;
  }

  /** 5. Cover Letter Agent */
  public async runCoverLetterAgent(userId: string, jobId: string): Promise<AgentRunResult> {
    const start = Date.now();
    const [profile, job] = await Promise.all([
      CandidateProfile.findOne({ userId }),
      Job.findById(jobId),
    ]);
    if (!profile || !job) {
      return {
        agentName: 'CoverLetterAgent',
        success: false,
        summary: 'Missing candidate profile or job record.',
        durationMs: Date.now() - start,
      };
    }
    const letter = await this.generationService.generateCoverLetter(profile, job);
    return {
      agentName: 'CoverLetterAgent',
      success: true,
      summary: `Generated verified cover letter (${letter.length} chars).`,
      data: { length: letter.length, coverLetter: letter },
      durationMs: Date.now() - start,
    };
  }

  /** 6. Application Agent */
  public async runApplicationAgent(applicationId: string, userId?: string): Promise<AgentRunResult> {
    const start = Date.now();
    const app = await this.submissionService.submitApplication(applicationId);
    const result: AgentRunResult = {
      agentName: 'ApplicationAgent',
      success: app.status === 'applied',
      summary: `Application ${applicationId} finished with status '${app.status}'.`,
      data: {
        applicationId,
        status: app.status,
        confirmationId: app.submissionResult?.confirmationId,
        handoffReason: app.handoffReason,
      },
      durationMs: Date.now() - start,
    };
    await this.recordAgentAudit(
      'ApplicationAgent',
      userId || app.userId.toString(),
      app.status === 'applied' ? 'success' : 'failure',
      result.data || {}
    );
    return result;
  }

  /** 7 & 8. Email & Interview Intelligence Agents */
  public async runEmailAndInterviewAgents(userId: string): Promise<AgentRunResult> {
    const start = Date.now();
    try {
      const syncRes = await this.emailMonitoringService.syncUserGmailInbox(userId);
      const result: AgentRunResult = {
        agentName: 'EmailAndInterviewIntelligenceAgent',
        success: true,
        summary: `Processed ${syncRes.messagesProcessed} emails, detected ${syncRes.interviewsDetected} interview invites.`,
        data: syncRes,
        durationMs: Date.now() - start,
      };
      await this.recordAgentAudit('EmailIntelligenceAgent', userId, 'success', syncRes);
      return result;
    } catch (err: any) {
      return {
        agentName: 'EmailAndInterviewIntelligenceAgent',
        success: false,
        summary: err.message,
        durationMs: Date.now() - start,
      };
    }
  }

  /** 9. Career Analytics Agent */
  public async runCareerAnalyticsAgent(userId: string): Promise<AgentRunResult> {
    const start = Date.now();
    const [totalApps, appliedApps, interviews, offers] = await Promise.all([
      Application.countDocuments({ userId }),
      Application.countDocuments({ userId, status: { $in: ['applied', 'under_review', 'interview', 'offer', 'rejected'] } }),
      Application.countDocuments({ userId, status: 'interview' }),
      Application.countDocuments({ userId, status: 'offer' }),
    ]);

    const summary = {
      totalApps,
      appliedApps,
      interviews,
      offers,
      interviewRate: appliedApps > 0 ? Math.round((interviews / appliedApps) * 1000) / 10 : 0,
    };

    logger.debug(`[CareerAnalyticsAgent] Snapshot for ${userId}: ${JSON.stringify(summary)}`);
    return {
      agentName: 'CareerAnalyticsAgent',
      success: true,
      summary: `Computed career analytics (${appliedApps} submitted, ${interviews} interviews).`,
      data: summary,
      durationMs: Date.now() - start,
    };
  }

  public getAgentRegistry(): Array<
    Omit<AgentPolicyContract, 'inputSchema' | 'outputSchema'> & {
      inputSchemaKeys: string[];
      outputSchemaKeys: string[];
    }
  > {
    return Object.values(AgentOrchestratorService.AGENT_CONTRACTS).map((c) => ({
      agentType: c.agentType,
      agentName: c.agentName,
      responsibility: c.responsibility,
      requiredPermissions: c.requiredPermissions,
      timeoutMs: c.timeoutMs,
      maxRetries: c.maxRetries,
      maxCostCredits: c.maxCostCredits,
      requiresHumanApproval: c.requiresHumanApproval,
      inputSchemaKeys: c.inputSchema instanceof z.ZodObject ? Object.keys(c.inputSchema.shape) : [],
      outputSchemaKeys: c.outputSchema instanceof z.ZodObject ? Object.keys(c.outputSchema.shape) : [],
    }));
  }

  private async runWithTimeout<T>(fn: () => Promise<T>, timeoutMs: number, label: string): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race<T>([
        fn(),
        new Promise<T>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error(`Timeout exceeded (${timeoutMs}ms) in ${label}`)), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Unified governed agent runner enforcing permissions, input/output Zod contracts,
   * daily AI cost limits, timeout/retry policies, state persistence, and human approval gates.
   */
  private async enforceDailyCreditBudget(userId: string, additionalCredits: number): Promise<void> {
    let dailyBudget = AgentOrchestratorService.DAILY_CREDIT_BUDGET;
    if (mongoose.connection.readyState === 1) {
      const user = await User.findById(userId).select('subscriptionTier').lean().catch(() => null);
      if (user?.subscriptionTier && PLAN_CATALOG[user.subscriptionTier as keyof typeof PLAN_CATALOG]) {
        dailyBudget = PLAN_CATALOG[user.subscriptionTier as keyof typeof PLAN_CATALOG].limits.aiCreditsPerDay;
      }
    }

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const todayStates = await AgentExecutionState.find({
      userId,
      createdAt: { $gte: startOfDay },
      status: { $in: ['completed', 'running'] },
    }).select('costCreditsUsed').lean();
    const usedToday = todayStates.reduce((acc, s) => acc + (s.costCreditsUsed || 0), 0);
    if (usedToday + additionalCredits > dailyBudget) {
      throw Object.assign(
        new Error(`Daily AI agent cost budget (${dailyBudget} credits) exceeded.`),
        { statusCode: 429 }
      );
    }
  }

  public async executeAgent(params: {
    agentType: SpecializedAgentType;
    userId: string;
    organizationId?: string;
    input?: Record<string, any>;
    humanApproved?: boolean;
    grantedPermissions?: string[];
  }): Promise<{
    execution: any;
    output?: Record<string, any>;
    awaitingApproval?: boolean;
  }> {
    const contract = AgentOrchestratorService.AGENT_CONTRACTS[params.agentType];
    if (!contract) {
      throw Object.assign(new Error(`Unknown agent type: ${params.agentType}`), { statusCode: 400 });
    }

    // 1. Permission validation
    if (params.grantedPermissions) {
      const missingPerms = contract.requiredPermissions.filter(
        (p) => !params.grantedPermissions!.includes(p)
      );
      if (missingPerms.length > 0) {
        throw Object.assign(
          new Error(`Insufficient permissions for ${contract.agentName}: missing ${missingPerms.join(', ')}`),
          { statusCode: 403 }
        );
      }
    }

    // 2. Daily AI credit/cost limit check
    await this.enforceDailyCreditBudget(params.userId, contract.maxCostCredits);

    // 3. Input schema validation
    const validatedInput = contract.inputSchema.parse(params.input || {});

    // 4. Create persisted execution record
    const state = await AgentExecutionState.create({
      userId: params.userId,
      organizationId: params.organizationId,
      agentType: contract.agentType,
      agentName: contract.agentName,
      status: contract.requiresHumanApproval && !params.humanApproved ? 'awaiting_approval' : 'running',
      requiresHumanApproval: contract.requiresHumanApproval,
      humanApproved: Boolean(params.humanApproved),
      approvedAt: params.humanApproved ? new Date() : undefined,
      approvedByUserId: params.humanApproved ? (params.userId as any) : undefined,
      inputPayload: validatedInput,
      permissionsChecked: contract.requiredPermissions,
      timeoutMs: contract.timeoutMs,
      maxRetries: contract.maxRetries,
      maxCostCredits: contract.maxCostCredits,
      attemptsMade: 0,
      costCreditsUsed: 0,
    });

    if (contract.requiresHumanApproval && !params.humanApproved) {
      await this.recordAgentAudit(contract.agentName, params.userId, 'success', {
        executionId: state._id,
        status: 'awaiting_approval',
      });
      return {
        execution: state,
        awaitingApproval: true,
      };
    }

    const start = Date.now();
    let lastError: any;

    for (let attempt = 1; attempt <= contract.maxRetries + 1; attempt++) {
      state.attemptsMade = attempt;
      try {
        const rawOutput = await this.runWithTimeout(
          () => this.dispatchAgentAction(contract.agentType, params.userId, params.organizationId, validatedInput),
          contract.timeoutMs,
          contract.agentName
        );
        const validatedOutput = contract.outputSchema.parse(rawOutput);
        state.status = 'completed';
        state.outputPayload = validatedOutput;
        state.costCreditsUsed = contract.maxCostCredits;
        state.durationMs = Date.now() - start;
        await state.save();

        await this.recordAgentAudit(contract.agentName, params.userId, 'success', {
          executionId: state._id,
          durationMs: state.durationMs,
          credits: state.costCreditsUsed,
        });

        return { execution: state, output: validatedOutput };
      } catch (err: any) {
        lastError = err;
        const isTimeout = String(err?.message || '').includes('Timeout exceeded');
        if (attempt > contract.maxRetries || isTimeout) {
          state.status = isTimeout ? 'timed_out' : 'failed';
          state.errorMessage = err?.message || 'Agent execution error';
          state.durationMs = Date.now() - start;
          await state.save();
          await this.recordAgentAudit(contract.agentName, params.userId, 'failure', {
            executionId: state._id,
            error: state.errorMessage,
          });
          throw err;
        }
      }
    }

    throw lastError;
  }

  public async approveAgentExecution(executionId: string, userId: string): Promise<any> {
    const existing = await AgentExecutionState.findOne({ _id: executionId, userId });
    if (!existing) {
      throw Object.assign(new Error('Agent execution record not found'), { statusCode: 404 });
    }
    if (existing.status !== 'awaiting_approval') {
      throw Object.assign(new Error(`Execution is already in '${existing.status}' state`), { statusCode: 409 });
    }

    const contract = AgentOrchestratorService.AGENT_CONTRACTS[existing.agentType as SpecializedAgentType];
    await this.enforceDailyCreditBudget(userId, contract.maxCostCredits);

    existing.humanApproved = true;
    existing.approvedAt = new Date();
    existing.approvedByUserId = userId as any;
    existing.status = 'running';
    await existing.save();

    const start = Date.now();
    try {
      const rawOutput = await this.runWithTimeout(
        () =>
          this.dispatchAgentAction(
            existing.agentType as SpecializedAgentType,
            userId,
            existing.organizationId?.toString(),
            existing.inputPayload || {}
          ),
        contract.timeoutMs,
        contract.agentName
      );
      const validatedOutput = contract.outputSchema.parse(rawOutput);
      existing.status = 'completed';
      existing.outputPayload = validatedOutput;
      existing.costCreditsUsed = contract.maxCostCredits;
      existing.attemptsMade += 1;
      existing.durationMs = Date.now() - start;
      await existing.save();

      await this.recordAgentAudit(contract.agentName, userId, 'success', {
        executionId: existing._id,
        approved: true,
      });
      return existing;
    } catch (err: any) {
      existing.status = String(err?.message || '').includes('Timeout exceeded') ? 'timed_out' : 'failed';
      existing.errorMessage = err?.message || 'Approved execution failed';
      existing.durationMs = Date.now() - start;
      await existing.save();
      throw err;
    }
  }

  private async dispatchAgentAction(
    agentType: SpecializedAgentType,
    userId: string,
    organizationId: string | undefined,
    input: Record<string, any>
  ): Promise<Record<string, any>> {
    switch (agentType) {
      case 'career_profile': {
        const res = await this.careerTwinService.syncFromProfileAndResume(userId, organizationId);
        return {
          syncedFactsCount: res.syncedFactsCount,
          verifiedFactsCount: res.memory.verifiedFactsCount,
          pendingFactsCount: res.memory.pendingFactsCount,
        };
      }
      case 'job_research': {
        const res = await this.discoveryService.discoverForUser(userId, input.sources as JobSource[] | undefined);
        return { totalFetched: res.totalDiscovered, newlyInserted: res.totalNew };
      }
      case 'job_verification': {
        const res = await this.discoveryService.verifyActiveListingsBatch(input.limit || 25);
        return { checked: res.checked, expiredMarked: res.expired };
      }
      case 'job_matching': {
        const res = await this.runJobMatchingAgent(userId, input.limit || 50);
        return {
          evaluatedCount: res.data?.evaluatedCount ?? res.data?.evaluated ?? 0,
          topScore: res.data?.topScore || 0,
        };
      }
      case 'resume_intelligence': {
        const profile = await CandidateProfile.findOne({ userId });
        const resumeText = profile
          ? `${profile.headline}\n${(profile.skills || []).map((s) => s.name).join(', ')}\n${(profile.workHistory || []).map((w) => w.description).join('\n')}`
          : '';
        const analysis = this.resumeService.analyzeResumeAgainstJob({
          resumeText,
          candidateSkills: (profile?.skills || []).map((s) => s.name),
          jobTitle: input.jobTitle,
          jobDescription: input.jobDescription,
          requiredSkills: input.requiredSkills || [],
        });
        return {
          atsScore: analysis.atsScore,
          matchedKeywords: analysis.matchedKeywords,
          missingKeywords: analysis.missingKeywords,
        };
      }
      case 'application_generation': {
        const [profile, job] = await Promise.all([
          CandidateProfile.findOne({ userId }),
          Job.findById(input.jobId),
        ]);
        if (!profile || !job) {
          throw Object.assign(new Error('Candidate profile and job are required'), { statusCode: 404 });
        }
        const generated = await this.generationService.generateApplicationPackage(
          profile,
          job,
          input.submissionMethod
        );
        return {
          applicationId: generated._id.toString(),
          status: generated.status,
        };
      }
      case 'application_submission': {
        if (!mongoose.Types.ObjectId.isValid(input.applicationId)) {
          throw Object.assign(new Error('Invalid application ID'), { statusCode: 400 });
        }
        const ownedApp = await Application.findOne({ _id: input.applicationId, userId }).select('_id');
        if (!ownedApp) {
          throw Object.assign(new Error('Application not found for this candidate'), { statusCode: 404 });
        }
        const submitted = await this.submissionService.submitApplication(input.applicationId, {
          dryRun: Boolean(input.dryRun),
          skipAvailabilityCheck: Boolean(input.skipAvailabilityCheck),
        });
        return {
          applicationId: submitted._id.toString(),
          status: submitted.status,
          confirmationId: submitted.submissionResult?.confirmationId,
        };
      }
      case 'recruiter_outreach': {
        const [profile, recruiter] = await Promise.all([
          CandidateProfile.findOne({ userId }),
          RecruiterContact.findOne({ _id: input.recruiterId, userId }),
        ]);
        if (!profile || !recruiter) {
          throw Object.assign(new Error('Candidate profile and owned recruiter contact required'), { statusCode: 404 });
        }
        const composed = await this.outreachService.composeOutreachEmail(profile, recruiter);
        return {
          subject: composed.subject,
          body: composed.body,
          requiresApprovalToSend: true,
        };
      }
      case 'email_intelligence': {
        const res = await this.runEmailAndInterviewAgents(userId);
        return {
          messagesProcessed: res.data?.messagesProcessed || 0,
          interviewsDetected: res.data?.interviewsDetected || 0,
        };
      }
      case 'interview_preparation': {
        const profile = await CandidateProfile.findOne({ userId });
        const candidateSkills = (profile?.skills || []).map((s) => s.name);
        const targetSkills: string[] = input.skills?.length ? input.skills : candidateSkills.slice(0, 5);
        const prompt = `Create 4 concise interview prep questions for ${input.jobTitle} at ${input.company || 'Employer'} focusing on skills ${targetSkills.join(', ')}. Return JSON { "questions": [{ "category": "Technical|HR|Project", "question": "...", "focusArea": "..." }] }`;
        const fallback = {
          questions: [
            {
              category: 'Technical',
              question: `Explain the architecture of your key project using ${targetSkills[0] || 'your primary stack'}.`,
              focusArea: targetSkills[0] || 'System Design',
            },
            {
              category: 'Project',
              question: 'Walk through the toughest production bug or performance bottleneck you resolved.',
              focusArea: 'Problem Solving',
            },
            {
              category: 'HR',
              question: `Why are you interested in the ${input.jobTitle} role at ${input.company || 'our team'}?`,
              focusArea: 'Role Alignment',
            },
          ],
        };
        const aiOut = await this.aiService.generateJSON<{
          questions: Array<{ category: string; question: string; focusArea: string }>;
        }>(
          'You are a Principal Technical Interview Coach. Return valid JSON strictly grounded in the candidate verified skills and role.',
          prompt,
          () => fallback
        );
        return {
          jobTitle: input.jobTitle,
          questions: aiOut.questions?.length ? aiOut.questions : fallback.questions,
        };
      }
      case 'career_analytics': {
        const res = await this.runCareerAnalyticsAgent(userId);
        return res.data as Record<string, any>;
      }
    }
  }
}
