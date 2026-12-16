import { Response } from 'express';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/auth';
import { EmailAccount } from '../models/EmailAccount';
import { EmailMonitoringService } from '../services/EmailMonitoringService';
import { EmailNotificationService } from '../services/EmailNotificationService';
import { CandidateProfile } from '../models/CandidateProfile';
import { Notification } from '../models/Notification';
import { encrypt } from '../utils/crypto';
import { isRestrictedHost } from '../utils/network';

const ConnectSmtpSchema = z.object({
  emailAddress: z.string().trim().email('Valid emailAddress is required.'),
  host: z.string().trim().min(1, 'SMTP host is required.'),
  port: z.coerce.number().int().min(1, 'Invalid SMTP port.').max(65535, 'Invalid SMTP port.').default(465),
  secure: z.boolean().optional(),
  user: z.string().trim().min(1, 'SMTP username is required.'),
  pass: z.string().min(1, 'SMTP password is required.'),
});

const ClassifyPreviewSchema = z.object({
  senderEmail: z.string().trim().optional().default('recruiter@company.com'),
  subject: z.string().min(1, 'Subject is required'),
  body: z.string().min(1, 'Body is required'),
});

const ReplyDraftSchema = z.object({
  senderEmail: z.string().optional().default(''),
  subject: z.string().optional().default(''),
  body: z.string().optional().default(''),
  tone: z.enum(['professional', 'enthusiastic', 'follow_up']).optional().default('professional'),
});

const emailMonitoringService = new EmailMonitoringService();

export class EmailController {
  public static async getAccounts(req: AuthenticatedRequest, res: Response): Promise<void> {
    const accounts = await EmailAccount.find({ userId: req.userId }).select(
      '-smtpConfig.auth.passEncrypted -accessTokenEncrypted -refreshTokenEncrypted'
    );
    res.json({ success: true, accounts });
  }

  public static async connectSmtp(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { emailAddress, host, port: numericPort, secure, user, pass } = ConnectSmtpSchema.parse(req.body);

    if (await isRestrictedHost(host, { resolveDns: true })) {
      res.status(400).json({ success: false, message: 'Restricted or private SMTP host is not permitted.' });
      return;
    }

    const useSecure = secure ?? numericPort === 465;

    // Verify real SMTP authentication & connectivity BEFORE persisting as verified
    try {
      const transporter = nodemailer.createTransport({
        host,
        port: numericPort,
        secure: useSecure,
        auth: { user, pass },
        connectionTimeout: 10000,
      });
      await transporter.verify();
    } catch (err: any) {
      res.status(400).json({
        success: false,
        message: `SMTP connection verification failed: ${err.message}`,
      });
      return;
    }

    const passEncrypted = encrypt(pass);

    const account = await EmailAccount.findOneAndUpdate(
      { userId: req.userId, emailAddress: emailAddress.toLowerCase() },
      {
        userId: req.userId,
        organizationId: req.organizationId,
        provider: 'smtp',
        emailAddress: emailAddress.toLowerCase(),
        smtpConfig: {
          host,
          port: numericPort,
          secure: useSecure,
          auth: {
            user,
            passEncrypted,
          },
        },
        isVerified: true,
        verificationError: undefined,
        isActive: true,
      },
      { upsert: true, new: true }
    );

    res.json({
      success: true,
      message: 'SMTP Email account verified and connected successfully',
      account: {
        id: account._id,
        emailAddress: account.emailAddress,
        provider: account.provider,
        isVerified: account.isVerified,
        isActive: account.isActive,
      },
    });
  }

  public static async syncInbox(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const result = await emailMonitoringService.syncUserGmailInbox(req.userId!);
      res.json({
        success: true,
        message: `Synced ${result.messagesProcessed} recent messages (${result.recruiterUpdates} recruiter updates detected).`,
        ...result,
      });
    } catch (err: any) {
      res.status(400).json({
        success: false,
        message: err.message,
      });
    }
  }

  public static async getEmailFeed(req: AuthenticatedRequest, res: Response): Promise<void> {
    const notifications = await Notification.find({
      userId: req.userId,
      'metadata.classification': { $exists: true },
    })
      .sort({ createdAt: -1 })
      .limit(30);

    res.json({ success: true, messages: notifications });
  }

  public static async classifyPreview(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { senderEmail, subject, body } = ClassifyPreviewSchema.parse(req.body);

    const analysis = await emailMonitoringService.classifyEmailReply(
      senderEmail || 'recruiter@company.com',
      subject,
      body
    );

    res.json({
      success: true,
      analysis,
    });
  }

  public static async generateReplyDraft(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { senderEmail, subject, body, tone } = ReplyDraftSchema.parse(req.body);
    const profile = await CandidateProfile.findOne({ userId: req.userId });
    const draft = await emailMonitoringService.generateProfessionalReply(
      profile,
      senderEmail,
      subject,
      body,
      tone
    );
    res.json({ success: true, draft });
  }

  public static async sendTestNotification(req: AuthenticatedRequest, res: Response): Promise<void> {
    const profile = await CandidateProfile.findOne({ userId: req.userId });
    const rawEmail = typeof req.body?.email === 'string' && req.body.email.trim() ? req.body.email.trim() : undefined;
    const targetEmail = rawEmail || profile?.email || req.user?.email;

    if (!targetEmail || typeof targetEmail !== 'string') {
      res.status(400).json({ success: false, message: 'Recipient email address is required.' });
      return;
    }

    const result = await EmailNotificationService.getInstance().sendTestNotification(
      targetEmail,
      profile?.fullName || req.user?.fullName || 'Candidate',
      req.userId
    );

    res.status(result.success ? 200 : 400).json({
      success: result.success,
      message: result.message,
      channel: result.channel,
      error: result.error,
    });
  }
}
