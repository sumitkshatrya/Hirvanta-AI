import { Request, Response } from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config';
import { AuthenticatedRequest } from '../middleware/auth';
import { RecruiterContact } from '../models/RecruiterContact';
import { OutreachMessage } from '../models/OutreachMessage';
import { RecruiterOutreachService } from '../services/RecruiterOutreachService';

const DiscoverContactsSchema = z.object({
  company: z.string().trim().min(1, 'Company name is required'),
  jobTitle: z.string().trim().optional(),
});

const recruiterService = new RecruiterOutreachService();

export class RecruiterController {
  public static async listContacts(req: AuthenticatedRequest, res: Response): Promise<void> {
    const contacts = await RecruiterContact.find({ userId: req.userId }).sort({ createdAt: -1 });
    res.json({ success: true, contacts });
  }

  public static async discoverContacts(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { company, jobTitle } = DiscoverContactsSchema.parse(req.body);

    const contacts = await recruiterService.discoverRecruiterContacts(
      req.userId!,
      company,
      jobTitle || 'Software Engineer'
    );

    res.json({ success: true, contacts });
  }

  public static async listMessages(req: AuthenticatedRequest, res: Response): Promise<void> {
    const messages = await OutreachMessage.find({ userId: req.userId })
      .populate('recruiterId')
      .populate('jobId')
      .sort({ createdAt: -1 });

    res.json({ success: true, messages });
  }

  public static async sendOutreach(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { recruiterId, jobId } = req.body;
    if (!recruiterId || !mongoose.Types.ObjectId.isValid(recruiterId)) {
      res.status(400).json({ success: false, message: 'Valid recruiterId is required' });
      return;
    }
    if (jobId && !mongoose.Types.ObjectId.isValid(jobId)) {
      res.status(400).json({ success: false, message: 'Invalid jobId' });
      return;
    }

    try {
      const message = await recruiterService.sendOutreachMessage(
        req.userId!,
        recruiterId,
        jobId
      );

      res.json({
        success: true,
        message: 'Personalized recruiter outreach sent successfully',
        outreach: message,
      });
    } catch (err: any) {
      res.status(400).json({ success: false, message: err.message });
    }
  }

  public static async optOutWebhook(req: Request, res: Response): Promise<void> {
    const { email, token } = req.body || {};
    if (token && typeof token === 'string') {
      try {
        const verified = recruiterService.verifyOptOutToken(token);
        await recruiterService.handleOptOut(verified.email, verified.userId);
        res.json({
          success: true,
          message: `Email ${verified.email} has been unsubscribed from recruiter outreach.`,
        });
        return;
      } catch {
        res.status(400).json({ success: false, message: 'Invalid or expired opt-out token' });
        return;
      }
    }

    // Without a signed opt-out token, require authenticated session to scope opt-out strictly to caller's tenant
    const authHeader = req.headers.authorization;
    let scopedUserId: string | undefined;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const decoded = jwt.verify(authHeader.split(' ')[1], config.jwtSecret) as {
          userId?: string;
          purpose?: string;
        };
        if (decoded?.userId && (!decoded.purpose || decoded.purpose === 'auth')) {
          scopedUserId = decoded.userId;
        }
      } catch {
        // Fall through to 401 below
      }
    }

    if (!scopedUserId) {
      res.status(401).json({
        success: false,
        message: 'Signed opt-out token or authenticated session required',
      });
      return;
    }

    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ success: false, message: 'Valid email required' });
      return;
    }

    await recruiterService.handleOptOut(email.trim(), scopedUserId);
    res.json({ success: true, message: `Email ${email.trim()} has been unsubscribed from your recruiter outreach.` });
  }

  public static async sendFollowUp(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { recruiterId, applicationId, subject, body, idempotencyKey, confirmedByUser, draftOpenedAt } = req.body || {};
    if (!recruiterId || !applicationId || !subject || !body) {
      res.status(400).json({ success: false, message: 'recruiterId, applicationId, subject, and body are required' });
      return;
    }
    const result = await recruiterService.sendApplicationFollowUp({
      userId: req.userId!,
      recruiterId,
      applicationId,
      subject,
      body,
      idempotencyKey: idempotencyKey || `${recruiterId}:${applicationId}`,
      confirmedByUser: Boolean(confirmedByUser),
      draftOpenedAt: draftOpenedAt ? new Date(draftOpenedAt) : undefined,
    });
    res.json({ success: true, ...result });
  }
}
