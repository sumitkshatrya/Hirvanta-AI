import { Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/auth';
import { CareerRoadmap, InterviewSession, SkillGapReport } from '../models';
import { CareerStudioService } from '../services/CareerStudioService';

const studio = CareerStudioService.getInstance();

const StartInterviewSchema = z.object({
  targetRole: z.string().min(2).max(150),
  companyName: z.string().max(150).optional(),
  roundType: z.enum(['hr', 'technical', 'resume_based', 'system_design']).default('technical'),
  jobId: z.string().optional(),
  applicationId: z.string().optional(),
});

const SubmitAnswerSchema = z.object({
  questionId: z.string().min(1),
  answer: z.string().min(5).max(5000),
  inputMode: z.enum(['text', 'voice']).default('text'),
});

const SkillGapRequestSchema = z.object({
  targetRole: z.string().min(2).max(150).default('Full Stack Developer'),
});

const FollowUpDraftSchema = z.object({
  recruiterId: z.string().min(10),
  applicationId: z.string().optional(),
  channel: z.enum(['email', 'whatsapp']).default('email'),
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
    });
    res.status(201).json({ success: true, ...result });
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
}
