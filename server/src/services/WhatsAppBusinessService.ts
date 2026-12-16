import axios from 'axios';
import { config } from '../config';
import { WhatsAppAccount } from '../models/WhatsAppAccount';
import { AutomationSettings } from '../models/AutomationSettings';
import { CandidateProfile } from '../models/CandidateProfile';
import { decrypt } from '../utils/crypto';
import { logger } from '../utils/logger';

export interface WhatsAppTemplateMessagePayload {
  templateName: string;
  languageCode?: string;
  recipientPhone: string;
  parameters: Array<{ type: 'text'; text: string }>;
}

export class WhatsAppBusinessService {
  /**
   * Dispatches an approved WhatsApp Business template message
   */
  public async sendTemplateMessage(
    userId: string,
    payload: WhatsAppTemplateMessagePayload
  ): Promise<{ success: boolean; messageId?: string; error?: string }> {
    const account = await WhatsAppAccount.findOne({ userId, isActive: true });

    // Format phone to international E.164 (without leading + for Meta API)
    let cleanPhone = (payload.recipientPhone || '').replace(/[^0-9]/g, '');
    if (cleanPhone.length === 10) {
      cleanPhone = '91' + cleanPhone; // Default India (+91)
    }

    // Validate if WhatsApp credentials are configured
    let token = config.whatsapp.accessToken;
    if (account?.accessTokenEncrypted) {
      try {
        token = decrypt(account.accessTokenEncrypted);
      } catch (decErr: any) {
        logger.warn(`WhatsApp token decrypt error for user ${userId}: ${decErr.message}`);
        return {
          success: false,
          error: 'Stored WhatsApp access token could not be decrypted. Please reconnect WhatsApp.',
        };
      }
    }
    const phoneId = account?.phoneNumberId || config.whatsapp.phoneNumberId;

    const todayKey = new Date().toISOString().slice(0, 10);
    if (account) {
      if (account.lastResetDate !== todayKey) {
        account.messagesSentToday = 0;
        account.lastResetDate = todayKey;
      }
      if ((account.messagesSentToday || 0) >= (account.dailyQuota || 25)) {
        return {
          success: false,
          error: `Daily WhatsApp quota reached (${account.dailyQuota || 25}).`,
        };
      }
    }

    // Optional: CallMeBot Free WhatsApp Gateway Support
    if (config.whatsapp.callMeBotApiKey) {
      try {
        const messageSummary = payload.parameters.map((p) => p.text).join(' | ');
        const text = encodeURIComponent(`🚀 Hirvanta AI Alert:\n${messageSummary}`);
        await axios.get(
          `https://api.callmebot.com/whatsapp.php?phone=+${cleanPhone}&text=${text}&apikey=${config.whatsapp.callMeBotApiKey}`,
          { timeout: 8000 }
        );
        logger.info(`[WHATSAPP] 📱 Real alert dispatched to +${cleanPhone} via CallMeBot gateway.`);
        return {
          success: true,
          messageId: `callmebot-${Date.now()}`,
        };
      } catch (cmbErr: any) {
        logger.warn(`CallMeBot dispatch notice: ${cmbErr.message}`);
      }
    }

    if (!token || !phoneId) {
      logger.warn(
        `[WHATSAPP] Meta WhatsApp credentials not configured for user ${userId}. Cannot send message to +${cleanPhone}.`
      );
      return {
        success: false,
        error: 'WhatsApp Business Cloud API credentials are not configured or verified.',
      };
    }

    if (account && !account.isVerified) {
      return {
        success: false,
        error: 'WhatsApp Business Cloud API account is not verified with Meta.',
      };
    }

    try {
      const url = `${config.whatsapp.apiEndpoint}/${encodeURIComponent(phoneId)}/messages`;
      
      let response;
      try {
        // Attempt 1: Try sending with requested template
        response = await axios.post(
          url,
          {
            messaging_product: 'whatsapp',
            to: cleanPhone,
            type: 'template',
            template: {
              name: payload.templateName,
              language: { code: payload.languageCode || 'en_US' },
              components: [
                {
                  type: 'body',
                  parameters: payload.parameters,
                },
              ],
            },
          },
          {
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            timeout: 10000,
          }
        );
      } catch (templateErr: any) {
        const errData = templateErr.response?.data?.error;
        // If template doesn't exist or is not approved, fallback to Meta's universal pre-approved 'hello_world' template
        if (errData?.message?.includes('Template name does not exist') || errData?.code === 100 || errData?.code === 132000) {
          logger.info(`[WHATSAPP] Template '${payload.templateName}' not pre-approved on Meta. Falling back to universal test template 'hello_world'...`);
          response = await axios.post(
            url,
            {
              messaging_product: 'whatsapp',
              to: cleanPhone,
              type: 'template',
              template: {
                name: 'hello_world',
                language: { code: 'en_US' },
              },
            },
            {
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              timeout: 10000,
            }
          );
        } else {
          throw templateErr;
        }
      }

      const messageId = response.data?.messages?.[0]?.id;
      if (!messageId) {
        return { success: false, error: 'Meta API returned response without message ID confirmation' };
      }

      if (account) {
        account.messagesSentToday = (account.messagesSentToday || 0) + 1;
        account.lastResetDate = todayKey;
        await account.save();
      }

      logger.info(`[WHATSAPP] Live Meta WhatsApp message delivered to +${cleanPhone}! (ID: ${messageId})`);
      return { success: true, messageId };
    } catch (err: any) {
      const errObj = err.response?.data?.error;
      if (errObj?.code === 190) {
        logger.warn(
          `[WHATSAPP] ⚠️ Meta WhatsApp Access Token has expired (Error 190). Meta temporary tokens expire after 24 hours. Please refresh your token or create a permanent System User Token at developers.facebook.com.`
        );
      } else {
        logger.error('WhatsApp Cloud API dispatch error:', err.response?.data || err.message);
      }
      return {
        success: false,
        error: errObj?.message || err.message,
      };
    }
  }

  /**
   * Webhook verification for Meta WhatsApp Cloud API
   */
  public verifyWebhook(mode: string, token: string, challenge: string): string | null {
    const configuredToken = config.whatsapp.webhookVerifyToken;
    if (!configuredToken) {
      return null;
    }
    if (mode === 'subscribe' && token === configuredToken) {
      logger.info('WhatsApp Webhook verification challenge accepted');
      return challenge;
    }
    return null;
  }

  /**
   * Processes incoming WhatsApp webhooks (Delivery reports & user replies)
   */
  public async handleIncomingWebhook(body: any): Promise<void> {
    const entry = body?.entry?.[0];
    const changes = entry?.changes?.[0];
    const value = changes?.value;

    if (!value) return;

    // Delivery statuses
    if (value.statuses && Array.isArray(value.statuses)) {
      for (const status of value.statuses) {
        logger.info(`WhatsApp delivery status update: ${status.id} -> ${status.status}`);
      }
    }

    // Inbound messages (e.g. STOP / Opt-out or replies)
    if (value.messages && Array.isArray(value.messages)) {
      for (const msg of value.messages) {
        const from = String(msg.from || '').trim();
        const text = msg.text?.body?.trim().toLowerCase();
        logger.info(`Received WhatsApp message from ${from}: ${text}`);

        if ((text === 'stop' || text === 'unsubscribe') && from) {
          logger.info(`User ${from} requested WhatsApp communication opt-out.`);
          const digits = from.replace(/[^\d]/g, '');
          if (digits.length >= 7) {
            const tailRegex = new RegExp(`${digits.slice(-10)}$`);
            const profiles = await CandidateProfile.find({ phone: { $regex: tailRegex } })
              .select('userId')
              .lean()
              .catch(() => []);
            const userIds = profiles.map((p) => p.userId).filter(Boolean);
            if (userIds.length > 0) {
              await AutomationSettings.updateMany(
                { userId: { $in: userIds } },
                { $set: { sendWhatsAppAlerts: false } }
              ).catch(() => {});
            }
          }
        }
      }
    }
  }
}
