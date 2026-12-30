import { Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/auth';
import { AgentExecutionState } from '../models';
import { AgentOrchestratorService, SpecializedAgentType } from '../services/AgentOrchestratorService';

const orchestrator = AgentOrchestratorService.getInstance();

const ExecuteAgentBodySchema = z.object({
  agentType: z.enum([
    'career_profile',
    'job_research',
    'job_verification',
    'job_matching',
    'resume_intelligence',
    'application_generation',
    'application_submission',
    'recruiter_outreach',
    'email_intelligence',
    'interview_preparation',
    'career_analytics',
  ]),
  input: z.record(z.string(), z.any()).optional().default({}),
  humanApproved: z.boolean().optional().default(false),
});

export class AgentsController {
  public static async getRegistry(_req: AuthenticatedRequest, res: Response): Promise<void> {
    const agents = orchestrator.getAgentRegistry();
    res.json({ success: true, count: agents.length, agents });
  }

  public static async listExecutions(req: AuthenticatedRequest, res: Response): Promise<void> {
    const executions = await AgentExecutionState.find({ userId: req.userId })
      .sort({ createdAt: -1 })
      .limit(50);
    res.json({ success: true, executions });
  }

  public static async executeAgent(req: AuthenticatedRequest, res: Response): Promise<void> {
    const body = ExecuteAgentBodySchema.parse(req.body);
    const result = await orchestrator.executeAgent({
      agentType: body.agentType as SpecializedAgentType,
      userId: req.userId!,
      organizationId: req.organizationId,
      input: body.input,
      humanApproved: body.humanApproved,
    });
    res.status(result.awaitingApproval ? 202 : 200).json({
      success: true,
      ...result,
    });
  }

  public static async approveExecution(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.executionId)) {
      res.status(400).json({ success: false, message: 'Invalid execution ID' });
      return;
    }

    const execution = await orchestrator.approveAgentExecution(
      req.params.executionId,
      req.userId!
    );
    res.json({ success: true, execution });
  }
}
