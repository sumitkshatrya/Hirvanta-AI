import { Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/auth';
import { CareerRoadmap, InterviewSession, SkillGapReport } from '../models';
import { OfferScenario } from '../models/OfferScenario';
import { CareerStudioService } from '../services/CareerStudioService';
import { computeCompensationBreakdown, SalaryNegotiationService } from '../services/SalaryNegotiationService';

const studio = CareerStudioService.getInstance();
const salaryService = new SalaryNegotiationService();

const StartInterviewSchema = z.object({
  targetRole: z.string().min(2).max(150),
  companyName: z.string().max(150).optional(),
  roundType: z.enum(['hr', 'technical', 'behavioral', 'mixed', 'resume_based', 'system_design']).default('technical'),
  language: z.enum(['en', 'hinglish']).default('en'),
  jobId: z.string().optional(),
  applicationId: z.string().optional(),
});

const SubmitAnswerSchema = z.object({
  questionId: z.string().min(1),
  answer: z.string().min(5).max(5000),
  inputMode: z.enum(['text', 'voice']).default('text'),
  idempotencyKey: z.string().max(120).optional(),
});

const SkillGapRequestSchema = z.object({
  targetRole: z.string().min(2).max(150).default('Full Stack Developer'),
  jobId: z.string().optional(),
  weeklyHoursBudget: z.number().min(1).max(60).default(8),
});

const FollowUpDraftSchema = z.object({
  recruiterId: z.string().min(10),
  applicationId: z.string().optional(),
  channel: z.enum(['email', 'whatsapp']).default('email'),
  followUpType: z
    .enum(['application_status', 'interview_thank_you', 'delayed_decision', 'offer_clarification'])
    .default('application_status'),
  timezone: z.string().max(60).optional(),
  cooldownDays: z.number().min(1).max(30).optional(),
  paused: z.boolean().optional(),
});

export class CareerStudioController {
  public static async listInterviewSessions(req: AuthenticatedRequest, res: Response): Promise<void> {
    const sessions = await InterviewSession.find({ userId: req.userId })
      .sort({ createdAt: -1 })
      .limit(30);
    res.json({ success: true, sessions });
  }

  public static async startInterview(req: AuthenticatedRequest, res: Response): Promise<void> {
    const body = StartInterviewSchema.parse(req.body);
    if (body.jobId && !mongoose.Types.ObjectId.isValid(body.jobId)) {
      res.status(400).json({ success: false, message: 'Invalid job ID' });
      return;
    }
    if (body.applicationId && !mongoose.Types.ObjectId.isValid(body.applicationId)) {
      res.status(400).json({ success: false, message: 'Invalid application ID' });
      return;
    }
    const session = await studio.startInterviewSession({
      userId: req.userId!,
      organizationId: req.organizationId,
      ...body,
    });
    res.status(201).json({ success: true, session });
  }

  public static async submitInterviewAnswer(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.sessionId)) {
      res.status(400).json({ success: false, message: 'Invalid session ID' });
      return;
    }
    const body = SubmitAnswerSchema.parse(req.body);
    const result = await studio.submitAnswer({
      userId: req.userId!,
      sessionId: req.params.sessionId,
      ...body,
    });
    res.json({ success: true, ...result });
  }

  public static async skipInterviewQuestion(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.sessionId)) {
      res.status(400).json({ success: false, message: 'Invalid session ID' });
      return;
    }
    const questionId = typeof req.body?.questionId === 'string' ? req.body.questionId : '';
    if (!questionId) {
      res.status(400).json({ success: false, message: 'questionId is required' });
      return;
    }
    const session = await studio.skipQuestion({
      userId: req.userId!,
      sessionId: req.params.sessionId,
      questionId,
    });
    res.json({ success: true, session });
  }

  public static async pauseInterviewSession(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.sessionId)) {
      res.status(400).json({ success: false, message: 'Invalid session ID' });
      return;
    }
    const session = await studio.setSessionPauseState({
      userId: req.userId!,
      sessionId: req.params.sessionId,
      paused: true,
    });
    res.json({ success: true, session });
  }

  public static async resumeInterviewSession(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.sessionId)) {
      res.status(400).json({ success: false, message: 'Invalid session ID' });
      return;
    }
    const session = await studio.setSessionPauseState({
      userId: req.userId!,
      sessionId: req.params.sessionId,
      paused: false,
    });
    res.json({ success: true, session });
  }

  public static async deleteInterviewSession(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.sessionId)) {
      res.status(400).json({ success: false, message: 'Invalid session ID' });
      return;
    }
    await studio.deleteSession({
      userId: req.userId!,
      sessionId: req.params.sessionId,
    });
    res.json({ success: true, deleted: true });
  }

  public static async getCareerGrowth(req: AuthenticatedRequest, res: Response): Promise<void> {
    const [reports, roadmaps] = await Promise.all([
      SkillGapReport.find({ userId: req.userId }).sort({ createdAt: -1 }).limit(10),
      CareerRoadmap.find({ userId: req.userId }).sort({ createdAt: -1 }).limit(10),
    ]);
    res.json({ success: true, reports, roadmaps });
  }

  public static async analyzeCareerGrowth(req: AuthenticatedRequest, res: Response): Promise<void> {
    const body = SkillGapRequestSchema.parse(req.body);
    const result = await studio.generateSkillGapAndRoadmap({
      userId: req.userId!,
      organizationId: req.organizationId,
      targetRole: body.targetRole,
      jobId: body.jobId,
      weeklyHoursBudget: body.weeklyHoursBudget,
    });
    res.status(201).json({ success: true, ...result });
  }

  public static async classifySkillGapItem(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.reportId)) {
      res.status(400).json({ success: false, message: 'Invalid report ID' });
      return;
    }
    const schema = z.object({
      skill: z.string().min(1).max(100),
      candidateHasSkill: z.boolean().optional(),
      requirementType: z.enum(['required', 'preferred']).optional(),
    });
    const body = schema.parse(req.body);
    const report = await studio.overrideSkillClassification({
      userId: req.userId!,
      reportId: req.params.reportId,
      ...body,
    });
    res.json({ success: true, report });
  }

  public static async toggleRoadmapTask(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.roadmapId)) {
      res.status(400).json({ success: false, message: 'Invalid roadmap ID' });
      return;
    }
    const schema = z.object({
      taskKey: z.string().min(1).max(100),
      completed: z.boolean(),
    });
    const body = schema.parse(req.body);
    const roadmap = await studio.toggleRoadmapTask({
      userId: req.userId!,
      roadmapId: req.params.roadmapId,
      ...body,
    });
    res.json({ success: true, roadmap });
  }

  public static async createFollowUpDraft(req: AuthenticatedRequest, res: Response): Promise<void> {
    const body = FollowUpDraftSchema.parse(req.body);
    if (!mongoose.Types.ObjectId.isValid(body.recruiterId)) {
      res.status(400).json({ success: false, message: 'Invalid recruiter ID' });
      return;
    }
    if (body.applicationId && !mongoose.Types.ObjectId.isValid(body.applicationId)) {
      res.status(400).json({ success: false, message: 'Invalid application ID' });
      return;
    }
    const draft = await studio.composeFollowUpDraft({
      userId: req.userId!,
      ...body,
    });
    res.json({ success: true, draft });
  }

  public static async listOfferScenarios(req: AuthenticatedRequest, res: Response): Promise<void> {
    const offers = await salaryService.listUserOffers(req.userId!);
    const comparison = salaryService.compareOfferBreakdowns(offers);
    res.json({ success: true, offers, comparison });
  }

  public static async createOfferScenario(req: AuthenticatedRequest, res: Response): Promise<void> {
    const schema = z.object({
      companyName: z.string().min(1).max(150),
      roleTitle: z.string().min(1).max(150),
      currency: z.string().min(3).max(5).default('INR'),
      fixedAmount: z.number().min(0),
      fixedUnit: z.enum(['annual', 'lpa', 'monthly']).default('lpa'),
      variablePay: z.number().min(0).default(0),
      variableUnit: z.enum(['annual', 'lpa', 'monthly']).default('lpa'),
      employerContributions: z.number().min(0).default(0),
      employerContributionsUnit: z.enum(['annual', 'lpa', 'monthly']).default('annual'),
      oneTimeBonus: z.number().min(0).default(0),
      oneTimeBonusUnit: z.enum(['annual', 'lpa', 'monthly']).default('lpa'),
      equityTotal: z.number().min(0).default(0),
      equityVestingYears: z.number().min(1).default(4),
      reportedCtc: z.number().min(0).optional(),
      reportedCtcUnit: z.enum(['annual', 'lpa', 'monthly']).default('lpa'),
      componentsIncludedInCtc: z.boolean().default(true),
      applicationId: z.string().optional(),
    });
    const body = schema.parse(req.body);
    const created = await OfferScenario.create({
      userId: req.userId!,
      organizationId: req.organizationId,
      ...body,
    });
    res.status(201).json({
      success: true,
      offer: created,
      breakdown: computeCompensationBreakdown(created),
    });
  }

  public static async deleteOfferScenario(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid offer ID' });
      return;
    }
    const deleted = await OfferScenario.findOneAndDelete({ _id: req.params.id, userId: req.userId });
    if (!deleted) {
      res.status(404).json({ success: false, message: 'Offer scenario not found' });
      return;
    }
    res.json({ success: true, deleted: true });
  }

  public static async generateCounterofferDraft(req: AuthenticatedRequest, res: Response): Promise<void> {
    const schema = z.object({
      companyName: z.string().min(1).max(150),
      roleTitle: z.string().min(1).max(150),
      currency: z.string().default('INR'),
      currentFixedAnnual: z.number().min(0),
      targetFixedAnnual: z.number().min(0),
      language: z.enum(['en', 'hinglish']).default('en'),
      marketEvidence: z
        .object({
          minAnnual: z.number().optional(),
          maxAnnual: z.number().optional(),
          sourceName: z.string().min(2),
          asOfDate: z.string().min(4),
          geography: z.string().min(2),
          role: z.string().min(2),
        })
        .optional(),
    });
    const body = schema.parse(req.body);
    const result = salaryService.generateCounterofferDraft(body);
    res.json({ success: true, ...result });
  }
}
