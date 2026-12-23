import nodemailer from 'nodemailer';
import { config } from '../config';
import { EmailAccount } from '../models/EmailAccount';
import { GoogleOAuthService } from './GoogleOAuthService';
import { decrypt } from '../utils/crypto';
import { escapeHtml, sanitizeHttpUrl } from '../utils/escape';
import { logger } from '../utils/logger';

export interface IApplicationNotificationPayload {
  userId?: string;
  recipientEmail: string;
  candidateName: string;
  jobTitle: string;
  company: string;
  portal: string;
  location?: string;
  matchScore: number;
  confirmationId: string;
  applyUrl?: string;
  appliedAt?: Date;
  companyLinkedinUrl?: string;
  contactNumber?: string;
  companyWebsite?: string;
  contactEmail?: string;
}

export class EmailNotificationService {
  private static instance: EmailNotificationService;

  private constructor() {}

  public static getInstance(): EmailNotificationService {
    if (!EmailNotificationService.instance) {
      EmailNotificationService.instance = new EmailNotificationService();
    }
    return EmailNotificationService.instance;
  }

  /**
   * Dispatches an instant email notification to candidate's Gmail inbox when an autonomous application is submitted
   */
  public async sendApplicationNotification(
    payload: IApplicationNotificationPayload
  ): Promise<{ success: boolean; messageId?: string; channel: string; error?: string }> {
    const {
      recipientEmail,
      candidateName,
      jobTitle,
      company,
      portal,
      location,
      matchScore,
      confirmationId,
      applyUrl,
      appliedAt = new Date(),
      companyLinkedinUrl,
      contactNumber,
      companyWebsite,
      contactEmail,
    } = payload;

    const formattedDate = appliedAt.toLocaleString('en-US', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'full',
      timeStyle: 'medium',
    });

    const finalLinkedinUrl = sanitizeHttpUrl(companyLinkedinUrl);
    const finalWebsiteUrl = sanitizeHttpUrl(companyWebsite);
    const finalApplyUrl = sanitizeHttpUrl(applyUrl);
    const finalContactNumber = contactNumber || '';

    const safeCandidateName = escapeHtml(candidateName);
    const safeJobTitle = escapeHtml(jobTitle);
    const safeCompany = escapeHtml(company);
    const safePortal = escapeHtml(portal.toUpperCase());
    const safeLocation = escapeHtml(location || 'Remote');
    const safeConfirmationId = escapeHtml(confirmationId);
    const safeContactNumber = escapeHtml(finalContactNumber);
    const safeContactEmail = escapeHtml(contactEmail || '');
    const safeRecipientEmail = escapeHtml(recipientEmail);
    const safeLinkedinUrl = escapeHtml(finalLinkedinUrl);
    const safeWebsiteUrl = escapeHtml(finalWebsiteUrl);
    const safeApplyUrl = escapeHtml(finalApplyUrl);
    const safeFormattedDate = escapeHtml(formattedDate);

    const subject = `[Hirvanta AI] Applied: ${jobTitle} at ${company}`;

    const textBody = `
Hello ${candidateName},

Hirvanta AI has submitted your job application.

Application Summary:
-------------------
• Job Title: ${jobTitle}
• Company: ${company}
${finalLinkedinUrl ? `• Company LinkedIn: ${finalLinkedinUrl}\n` : ''}${finalContactNumber ? `• Contact Number: ${finalContactNumber}\n` : ''}${contactEmail ? `• Recruiter Email: ${contactEmail}\n` : ''}${finalWebsiteUrl ? `• Company Website: ${finalWebsiteUrl}\n` : ''}• Platform / Portal: ${portal.toUpperCase()}
• Location: ${location || 'Remote / Unspecified'}
• AI Alignment Score: ${matchScore}%
• Confirmation ID: ${confirmationId}
• Submitted At: ${formattedDate}
${finalApplyUrl ? `• Job Link: ${finalApplyUrl}\n` : ''}

Your application was tailored using your verified profile.

Best regards,
Hirvanta AI Autopilot System
`;

    const htmlBody = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Application Submitted - Hirvanta AI</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0f172a; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f8fafc;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #0f172a; padding: 40px 20px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background-color: #1e293b; border-radius: 16px; border: 1px solid #334155; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.5);">
          <!-- Header Banner -->
          <tr>
            <td style="background: linear-gradient(135deg, #2563eb, #1d4ed8); padding: 32px 30px; text-align: left;">
              <span style="display: inline-block; background-color: rgba(255,255,255,0.2); color: #ffffff; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; padding: 4px 12px; border-radius: 9999px; margin-bottom: 12px;">
                ⚡ 100% Autonomous Zero-Click Apply
              </span>
              <h1 style="margin: 0; color: #ffffff; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">
                Application Successfully Submitted!
              </h1>
              <p style="margin: 6px 0 0; color: #bfdbfe; font-size: 13px;">
                Discovered & applied for ${safeCandidateName}
              </p>
            </td>
          </tr>

          <!-- Content Body -->
          <tr>
            <td style="padding: 32px 30px;">
              <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #cbd5e1;">
                Hi <strong>${safeCandidateName}</strong>, your 24/7 background job hunter just completed another genuine application. Here are the confirmed details:
              </p>

              <!-- Job Details Card -->
              <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #0f172a; border-radius: 12px; border: 1px solid #334155; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 20px;">
                    <table width="100%" cellpadding="6" cellspacing="0">
                      <tr>
                        <td width="35%" style="color: #94a3b8; font-size: 12px; font-weight: 600; text-transform: uppercase;">Role / Position</td>
                        <td width="65%" style="color: #f8fafc; font-size: 14px; font-weight: 700;">${safeJobTitle}</td>
                      </tr>
                      <tr>
                        <td style="color: #94a3b8; font-size: 12px; font-weight: 600; text-transform: uppercase;">Company</td>
                        <td style="color: #38bdf8; font-size: 14px; font-weight: 700;">${safeCompany}</td>
                      </tr>
                      ${
                        finalLinkedinUrl
                          ? `<tr>
                        <td style="color: #94a3b8; font-size: 12px; font-weight: 600; text-transform: uppercase;">Company LinkedIn</td>
                        <td style="font-size: 13px; font-weight: 600;">
                          <a href="${safeLinkedinUrl}" target="_blank" style="color: #38bdf8; text-decoration: underline;">
                            View ${safeCompany} on LinkedIn
                          </a>
                        </td>
                      </tr>`
                          : ''
                      }
                      ${
                        finalContactNumber
                          ? `<tr>
                        <td style="color: #94a3b8; font-size: 12px; font-weight: 600; text-transform: uppercase;">Contact Number</td>
                        <td style="color: #34d399; font-size: 13px; font-weight: 700;">
                          ${safeContactNumber}
                        </td>
                      </tr>`
                          : ''
                      }
                      ${
                        contactEmail
                          ? `<tr>
                        <td style="color: #94a3b8; font-size: 12px; font-weight: 600; text-transform: uppercase;">Recruiter Contact</td>
                        <td style="color: #cbd5e1; font-size: 13px;">✉️ ${safeContactEmail}</td>
                      </tr>`
                          : ''
                      }
                      ${
                        finalWebsiteUrl
                          ? `<tr>
                        <td style="color: #94a3b8; font-size: 12px; font-weight: 600; text-transform: uppercase;">Company Website</td>
                        <td style="font-size: 13px;">
                          <a href="${safeWebsiteUrl}" target="_blank" style="color: #93c5fd; text-decoration: underline;">${safeWebsiteUrl} ↗</a>
                        </td>
                      </tr>`
                          : ''
                      }
                      <tr>
                        <td style="color: #94a3b8; font-size: 12px; font-weight: 600; text-transform: uppercase;">Job Platform</td>
                        <td style="color: #a78bfa; font-size: 13px; font-weight: 600;">${safePortal}</td>
                      </tr>
                      <tr>
                        <td style="color: #94a3b8; font-size: 12px; font-weight: 600; text-transform: uppercase;">Location</td>
                        <td style="color: #cbd5e1; font-size: 13px;">${safeLocation}</td>
                      </tr>
                      <tr>
                        <td style="color: #94a3b8; font-size: 12px; font-weight: 600; text-transform: uppercase;">AI Match Score</td>
                        <td style="color: #4ade80; font-size: 15px; font-weight: 800;">${matchScore}% Match</td>
                      </tr>
                      <tr>
                        <td style="color: #94a3b8; font-size: 12px; font-weight: 600; text-transform: uppercase;">Confirmation ID</td>
                        <td style="color: #e2e8f0; font-size: 12px; font-family: monospace;">${safeConfirmationId}</td>
                      </tr>
                      <tr>
                        <td style="color: #94a3b8; font-size: 12px; font-weight: 600; text-transform: uppercase;">Timestamp</td>
                        <td style="color: #94a3b8; font-size: 12px;">${safeFormattedDate} (IST)</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Call to Action Buttons -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 24px;">
                <tr>
                  <td align="center">
                    <table cellpadding="6" cellspacing="0">
                      <tr>
                        ${
                          finalLinkedinUrl
                            ? `<td>
                          <a href="${safeLinkedinUrl}" target="_blank" style="display: inline-block; background-color: #0a66c2; color: #ffffff; text-decoration: none; font-size: 13px; font-weight: 700; padding: 12px 22px; border-radius: 8px;">
                            View Company LinkedIn
                          </a>
                        </td>`
                            : ''
                        }
                        ${
                          finalApplyUrl
                            ? `<td>
                          <a href="${safeApplyUrl}" target="_blank" style="display: inline-block; background-color: #2563eb; color: #ffffff; text-decoration: none; font-size: 13px; font-weight: 700; padding: 12px 22px; border-radius: 8px;">
                            View Job Posting
                          </a>
                        </td>`
                            : ''
                        }
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <p style="margin: 0; font-size: 12px; line-height: 1.6; color: #64748b; text-align: center;">
                Zero clicks required. The platform continues hunting and applying 24/7 across live verified portals.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #0b1120; padding: 20px 30px; text-align: center; border-top: 1px solid #1e293b;">
              <p style="margin: 0; font-size: 11px; color: #475569;">
                Hirvanta AI • Your Career. Autonomously.<br/>
                Sent directly to ${safeRecipientEmail}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;

    // Strategy 1: Check if SMTP credentials configured in config / .env
    if (config.email.smtpUser && config.email.smtpPass) {
      try {
        const isGmail = config.email.smtpHost.includes('gmail') || config.email.smtpUser.includes('gmail.com');
        const cleanPass = config.email.smtpPass.replace(/\s+/g, '');
        const transporter = nodemailer.createTransport(
          isGmail
            ? {
                service: 'gmail',
                auth: {
                  user: config.email.smtpUser,
                  pass: cleanPass,
                },
              }
            : {
                host: config.email.smtpHost,
                port: config.email.smtpPort,
                secure: config.email.smtpSecure,
                auth: {
                  user: config.email.smtpUser,
                  pass: cleanPass,
                },
              }
        );

        const info = await transporter.sendMail({
          from: `"${config.email.fromName}" <${config.email.fromAddress || config.email.smtpUser}>`,
          to: recipientEmail,
          subject,
          text: textBody,
          html: htmlBody,
        });

        logger.info(`[GMAIL NOTIFICATION] 📧 Real email delivered to ${recipientEmail} via SMTP! (Message ID: ${info.messageId})`);
        return { success: true, messageId: info.messageId, channel: 'live_smtp' };
      } catch (smtpErr: any) {
        logger.warn(`[GMAIL NOTIFICATION] SMTP dispatch attempt failed (${smtpErr.message}), trying alternative channels...`);
      }
    }

    // Strategy 2: Check strictly tenant-scoped EmailAccount in DB (never cross-tenant)
    try {
      const accountFilter = payload.userId
        ? { userId: payload.userId, isActive: true, isVerified: true }
        : { emailAddress: recipientEmail.toLowerCase(), isActive: true, isVerified: true };
      const emailAccount = await EmailAccount.findOne(accountFilter).sort({ isPrimary: -1 });

      if (emailAccount && emailAccount.smtpConfig && emailAccount.smtpConfig.auth?.passEncrypted) {
        try {
          let pass: string;
          try {
            pass = decrypt(emailAccount.smtpConfig.auth.passEncrypted).replace(/\s+/g, '');
          } catch (decryptErr: any) {
            logger.warn(`[GMAIL NOTIFICATION] Stored SMTP password for ${emailAccount.emailAddress} could not be decrypted: ${decryptErr.message}`);
            throw new Error('SMTP credentials could not be decrypted. Please reconnect your SMTP account.');
          }
          const smtpUser =
            emailAccount.smtpConfig.auth.user && emailAccount.smtpConfig.auth.user.includes('@')
              ? emailAccount.smtpConfig.auth.user
              : emailAccount.emailAddress;

          const isGmail = emailAccount.smtpConfig.host.includes('gmail') || smtpUser.includes('gmail.com');
          const transporter = nodemailer.createTransport(
            isGmail
              ? {
                  service: 'gmail',
                  auth: {
                    user: smtpUser,
                    pass,
                  },
                }
              : {
                  host: emailAccount.smtpConfig.host,
                  port: emailAccount.smtpConfig.port,
                  secure: emailAccount.smtpConfig.secure,
                  auth: {
                    user: smtpUser,
                    pass,
                  },
                }
          );

          const info = await transporter.sendMail({
            from: `"${config.email.fromName}" <${smtpUser}>`,
            to: recipientEmail,
            subject,
            text: textBody,
            html: htmlBody,
          });

          logger.info(`[GMAIL NOTIFICATION] 📧 Real email delivered to ${recipientEmail} via account SMTP! (Message ID: ${info.messageId})`);
          return { success: true, messageId: info.messageId, channel: 'account_smtp' };
        } catch (accSmtpErr: any) {
          logger.warn(`[GMAIL NOTIFICATION] Account SMTP delivery failed (${accSmtpErr.message}), trying OAuth...`);
        }
      }

      // Strategy 3: Check if connected Google OAuth account
      if (emailAccount && emailAccount.accessTokenEncrypted) {
        try {
          const gmailResult = await GoogleOAuthService.getInstance().sendGmail(emailAccount, {
            to: recipientEmail,
            subject,
            body: textBody,
            fromName: config.email.fromName,
          });

          logger.info(`[GMAIL NOTIFICATION] 📧 Real email delivered to ${recipientEmail} via Gmail API! (Message ID: ${gmailResult.messageId})`);
          return { success: true, messageId: gmailResult.messageId, channel: 'gmail_api' };
        } catch (gmailErr: any) {
          logger.warn(`[GMAIL NOTIFICATION] Gmail API dispatch attempt noticed (${gmailErr.message}).`);
        }
      }
    } catch (dbErr: any) {
      logger.warn(`[GMAIL NOTIFICATION] DB email account query error: ${dbErr.message}`);
    }

    // Strategy 4: No verified delivery channel available — do NOT claim false delivery success
    logger.warn(
      `[GMAIL NOTIFICATION] No verified SMTP or Gmail OAuth account configured to deliver notification to ${recipientEmail} for ${jobTitle} at ${company} (Ref: ${confirmationId}).`
    );

    return {
      success: false,
      channel: 'unconfigured',
      error: 'No verified SMTP or Gmail OAuth account configured.',
    };
  }

  /**
   * Helper to send a test verification email to confirm email notifications
   */
  public async sendTestNotification(
    toEmail: string,
    candidateName = 'Candidate',
    userId?: string
  ): Promise<{ success: boolean; message: string; channel: string; error?: string }> {
    if (!toEmail) {
      return { success: false, message: 'Recipient email is required', channel: 'none', error: 'Recipient email is required' };
    }
    const result = await this.sendApplicationNotification({
      userId,
      recipientEmail: toEmail,
      candidateName,
      jobTitle: 'Verification Test Notification',
      company: 'Hirvanta AI Notification System',
      portal: 'system',
      location: 'Remote',
      matchScore: 100,
      confirmationId: `VERIFY-${Date.now()}`,
      appliedAt: new Date(),
    });

    return {
      success: result.success,
      message: result.success
        ? `Verification email delivered to ${toEmail} via ${result.channel}`
        : result.error || `Failed to deliver verification email to ${toEmail}`,
      channel: result.channel,
      error: result.error,
    };
  }
}

