import { Response } from 'express';
import nodemailer from 'nodemailer';
import { AuthenticatedRequest } from '../middleware/auth';
import { EmailAccount } from '../models/EmailAccount';
import { EmailMonitoringService } from '../services/EmailMonitoringService';
import { EmailNotificationService } from '../services/EmailNotificationService';
import { CandidateProfile } from '../models/CandidateProfile';
import { Notification } from '../models/Notification';
import { encrypt } from '../utils/crypto';
import { isRestrictedHost } from '../utils/network';

const emailMonitoringService = new EmailMonitoringService();

export class EmailController {
  public static async getAccounts(req: AuthenticatedRequest, res: Response): Promise<void> {
    const accounts = await EmailAccount.find({ userId: req.userId }).select(
      '-smtpConfig.auth.passEncrypted -accessTokenEncrypted -refreshTokenEncrypted'
    );
    res.json({ success: true, accounts });
  }

  public static async connectSmtp(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { emailAddress, host, port, secure, user, pass } = req.body;

    if (!emailAddress || !host || !user || !pass) {
      res.status(400).json({
        success: false,
        message: 'emailAddress, host, user, and pass are required to verify SMTP connectivity.',
      });
      return;
    }

    const numericPort = Number(port) || 465;
    if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
      res.status(400).json({ success: false, message: 'Invalid SMTP port.' });
      return;
    }

    if (await isRestrictedHost(String(host), { resolveDns: true })) {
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
    const { senderEmail, subject, body } = req.body;
    if (!subject || !body) {
      res.status(400).json({ success: false, message: 'Subject and body are required' });
      return;
    }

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
    const { senderEmail, subject, body, tone } = req.body;
    const profile = await CandidateProfile.findOne({ userId: req.userId });
    const draft = await emailMonitoringService.generateProfessionalReply(
      profile,
      senderEmail || '',
      subject || '',
      body || '',
      tone || 'professional'
    );
    res.json({ success: true, draft });
  }

  public static async sendTestNotification(req: AuthenticatedRequest, res: Response): Promise<void> {
    const profile = await CandidateProfile.findOne({ userId: req.userId });
    const targetEmail = req.body?.email || profile?.email || req.user?.email;

    if (!targetEmail) {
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
