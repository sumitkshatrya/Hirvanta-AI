import { Request, Response } from 'express';
import crypto from 'crypto';
import axios from 'axios';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/auth';
import { WhatsAppAccount } from '../models/WhatsAppAccount';
import { CandidateProfile } from '../models/CandidateProfile';
import { WhatsAppBusinessService } from '../services/WhatsAppBusinessService';
import { config } from '../config';
import { checkWhatsApp } from '../services/IntegrationHealth';
import { encrypt } from '../utils/crypto';

const ConfigureWhatsAppSchema = z.object({
  phoneNumberId: z.string().trim().regex(/^[a-zA-Z0-9_-]{3,64}$/, 'Invalid phoneNumberId format.'),
  wabaId: z.string().trim().regex(/^[a-zA-Z0-9_-]{3,64}$/, 'Invalid wabaId format.'),
  businessPhoneNumber: z.string().trim().min(5, 'businessPhoneNumber is required.'),
  accessToken: z.string().trim().min(10, 'accessToken is required.'),
});

const waService = new WhatsAppBusinessService();

export class WhatsAppController {
  public static async getAccount(req: AuthenticatedRequest, res: Response): Promise<void> {
    const account = await WhatsAppAccount.findOne({ userId: req.userId });
    const health = await checkWhatsApp(account);
    res.json({
      success: true,
      health,
      account: account ? {
        phoneNumberId: account.phoneNumberId, wabaId: account.wabaId,
        businessPhoneNumber: account.businessPhoneNumber, isVerified: health.connected,
        isActive: account.isActive, approvedTemplates: account.approvedTemplates,
        dailyQuota: account.dailyQuota, messagesSentToday: account.messagesSentToday,
        lastVerifiedAt: account.lastVerifiedAt,
      } : null,
    });
  }

  public static async configureAccount(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { phoneNumberId, wabaId, businessPhoneNumber, accessToken } =
      ConfigureWhatsAppSchema.parse(req.body);

    // Verify credentials against Meta Graph API before marking verified/active
    let verifiedPhone = businessPhoneNumber;
    let templates: Array<{ name: string; language: string; status: string; category: string }> = [];

    try {
      const phoneRes = await axios.get(
        `${config.whatsapp.apiEndpoint}/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name,quality_rating`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          timeout: 10000,
        }
      );
      if (phoneRes.data?.display_phone_number) {
        verifiedPhone = phoneRes.data.display_phone_number;
      }

      // Fetch real approved templates from WABA if accessible
      try {
        const tplRes = await axios.get(
          `${config.whatsapp.apiEndpoint}/${encodeURIComponent(wabaId)}/message_templates?fields=name,language,status,category&limit=25`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
            timeout: 10000,
          }
        );
        if (Array.isArray(tplRes.data?.data)) {
          templates = tplRes.data.data.map((t: any) => ({
            name: t.name,
            language: t.language || 'en_US',
            status: t.status || 'UNKNOWN',
            category: t.category || 'UTILITY',
          }));
        }
      } catch {
        // Template list optional if token lacks business_management scope
      }
    } catch (err: any) {
      const errMsg = err.response?.data?.error?.message || err.message;
      res.status(400).json({
        success: false,
        message: `Meta WhatsApp verification failed: ${errMsg}`,
      });
      return;
    }

    const accessTokenEncrypted = encrypt(accessToken);

    const account = await WhatsAppAccount.findOneAndUpdate(
      { userId: req.userId },
      {
        userId: req.userId,
        organizationId: req.organizationId,
        phoneNumberId,
        wabaId,
        businessPhoneNumber: verifiedPhone,
        accessTokenEncrypted,
        isVerified: true,
        lastVerifiedAt: new Date(),
        verificationError: undefined,
        isActive: true,
        approvedTemplates: templates,
      },
      { upsert: true, new: true }
    );

    res.json({
      success: true,
      message: 'WhatsApp Business Cloud API account verified and connected successfully',
      account: {
        id: account._id,
        businessPhoneNumber: account.businessPhoneNumber,
        phoneNumberId: account.phoneNumberId,
        isVerified: account.isVerified,
        templates: account.approvedTemplates,
      },
    });
  }

  public static async sendTestNotification(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { recipientPhone, templateName } = req.body;
    const profile = await CandidateProfile.findOne({ userId: req.userId });
    const targetPhone = recipientPhone || profile?.phone;

    if (!targetPhone) {
      res.status(400).json({
        success: false,
        message: 'Recipient phone number is required.',
      });
      return;
    }

    const result = await waService.sendTemplateMessage(req.userId!, {
      recipientPhone: targetPhone,
      templateName: templateName || 'hello_world',
      parameters: !templateName || templateName === 'hello_world'
        ? []
        : [{ type: 'text', text: 'Hirvanta AI live verification check' }],
    });

    res.status(result.success ? 200 : 400).json({
      success: result.success,
      message: result.success ? 'WhatsApp message dispatched' : result.error,
      result,
    });
  }

  // Meta Webhook Challenge verification
  public static verifyWebhook(req: Request, res: Response): void {
    const mode = req.query['hub.mode'] as string;
    const token = req.query['hub.verify_token'] as string;
    const challenge = req.query['hub.challenge'] as string;

    const verified = waService.verifyWebhook(mode, token, challenge);
    if (verified) {
      res.status(200).send(verified);
    } else {
      res.status(403).json({ success: false, message: 'Invalid verification token' });
    }
  }

  // Meta Webhook Inbound Events
  public static async handleWebhook(req: Request, res: Response): Promise<void> {
    const appSecret = process.env.WHATSAPP_APP_SECRET || '';
    if (!appSecret) {
      res.status(503).json({
        success: false,
        message: 'WHATSAPP_APP_SECRET is not configured; webhook endpoint disabled.',
      });
      return;
    }

    const sigHeader = String(req.headers['x-hub-signature-256'] || '');
    const rawBody =
      (req as any).rawBody ||
      (typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}));
    const expected =
      'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
    const sigBuf = Buffer.from(sigHeader);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      res.status(401).json({ success: false, message: 'Invalid Meta webhook signature' });
      return;
    }

    await waService.handleIncomingWebhook(req.body);
    res.status(200).json({ status: 'ok' });
  }
}
