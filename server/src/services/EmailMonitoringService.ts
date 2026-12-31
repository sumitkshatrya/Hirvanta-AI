import { AutomationSettings } from '../models/AutomationSettings';
import { alertLinks, saveAlert } from './linkedinAlerts';
import { Application } from '../models/Application';
import { EmailAccount } from '../models/EmailAccount';
import { Notification } from '../models/Notification';
import { OutreachMessage } from '../models/OutreachMessage';
import { RecruiterContact } from '../models/RecruiterContact';
import { ICandidateProfileDocument } from '../models/CandidateProfile';
import { GoogleOAuthService } from './GoogleOAuthService';
import { AIService } from './AIService';
import {
  EmailReplyClassification,
  IExtractedInterviewDetails,
} from '@hirvanta/shared';
import { logger } from '../utils/logger';

const { google } = require('googleapis');

export class EmailMonitoringService {
  private aiService: AIService;

  constructor() {
    this.aiService = AIService.getInstance();
  }

  /**
   * Synchronizes recent inbox emails from connected Gmail OAuth account,
   * detects recruiter communications, classifies intent, links to matching applications,
   * and extracts interview dates/links.
   */
  public async syncUserGmailInbox(userId: string): Promise<{
    messagesProcessed: number;
    recruiterUpdates: number;
    interviewsDetected: number;
    rejectionsDetected: number;
    offersDetected: number;
  }> {
    const account = await EmailAccount.findOne({
      userId,
      provider: 'gmail',
      isActive: true,
      accessTokenEncrypted: { $exists: true, $ne: '' },
    });

    if (!account) {
      throw new Error('No connected Gmail OAuth account found. Connect Gmail in Integrations first.');
    }

    const authClient = await GoogleOAuthService.getInstance().getAuthenticatedClient(account);
    const gmail = google.gmail({ version: 'v1', auth: authClient });

    const settings = await AutomationSettings.findOne({ userId }).lean();
    const alerts = settings?.importLinkedInAlerts === true;
    const listRes = await gmail.users.messages.list({
      userId: 'me',
      q: 'newer_than:14d (interview OR application OR offer OR recruiter OR hiring OR assessment OR candidate OR unfortunately' + (alerts ? ' OR from:jobs-noreply@linkedin.com' : '') + ')',
      maxResults: 20,
    });

    const messageStubs = listRes.data?.messages || [];
    let messagesProcessed = 0;
    let recruiterUpdates = 0;
    let interviewsDetected = 0;
    let rejectionsDetected = 0;
    let offersDetected = 0;

    for (const stub of messageStubs) {
      if (!stub.id) continue;

      // Avoid re-processing the same Gmail message ID
      const alreadyLogged = await Notification.findOne({
        userId,
        'metadata.emailMessageId': stub.id,
      });
      if (alreadyLogged) continue;

      try {
        const msgRes = await gmail.users.messages.get({
          userId: 'me',
          id: stub.id,
          format: 'full',
        });

        const headers: Array<{ name: string; value: string }> = msgRes.data?.payload?.headers || [];
        const fromHeader = headers.find((h) => h.name.toLowerCase() === 'from')?.value || '';
        const subject = headers.find((h) => h.name.toLowerCase() === 'subject')?.value || '(No Subject)';

        const emailMatch = fromHeader.match(/<([^>]+)>/) || fromHeader.match(/([^\s<>]+@[^\s<>]+)/);
        const senderEmail = (emailMatch ? emailMatch[1] : fromHeader).toLowerCase().trim();

        // Skip our own sent notifications
        if (senderEmail === account.emailAddress.toLowerCase()) continue;

        if (/^jobs-.*@linkedin\.com$/i.test(senderEmail)) {
          if (!alerts) continue;
          const auth = headers.find(h => h.name.toLowerCase() === 'authentication-results')?.value || '';
          for (const link of alertLinks(senderEmail, auth, msgRes.data.payload)) {
            await saveAlert(userId, settings?.organizationId, account._id.toString(), stub.id, link);
          }
          messagesProcessed++;
          continue;
        }
        const body = this.extractPlainTextFromGmailPayload(msgRes.data?.payload);
        messagesProcessed++;

        const result = await this.handleRecruiterReply(userId, senderEmail, subject, body, stub.id);
        if (result.updatedApplication) recruiterUpdates++;
        if (result.classification === 'interview_invitation') interviewsDetected++;
        if (result.classification === 'rejection') rejectionsDetected++;
        if (result.isOffer) offersDetected++;
      } catch (err: any) {
        logger.warn('Gmail message processing failed');
      }
    }

    account.lastSyncedAt = new Date();
    account.syncedMessagesCount = (account.syncedMessagesCount || 0) + messagesProcessed;
    await account.save();

    return {
      messagesProcessed,
      recruiterUpdates,
      interviewsDetected,
      rejectionsDetected,
      offersDetected,
    };
  }

  private extractPlainTextFromGmailPayload(payload: any): string {
    if (!payload) return '';
    if (payload.body?.data) {
      return Buffer.from(payload.body.data, 'base64url').toString('utf8');
    }
    if (Array.isArray(payload.parts)) {
      for (const part of payload.parts) {
        if (part.mimeType === 'text/plain' && part.body?.data) {
          return Buffer.from(part.body.data, 'base64url').toString('utf8');
        }
      }
      for (const part of payload.parts) {
        const nested = this.extractPlainTextFromGmailPayload(part);
        if (nested) return nested;
      }
    }
    return '';
  }

  /**
   * Classifies email replies from recruiters and extracts critical action items
   */
  public async classifyEmailReply(
    senderEmail: string,
    subject: string,
    body: string
  ): Promise<{
    classification: EmailReplyClassification;
    confidence: number;
    extractedDetails: IExtractedInterviewDetails;
    suggestedApplicationStatus?: string;
    isOffer?: boolean;
  }> {
    const systemPrompt = `You are an AI Email Reply Intelligence Agent for job applicants.
Analyze the incoming recruiter email message.
Classify it into one of: 'interview_invitation', 'rejection', 'assessment_request', 'salary_inquiry', 'general_reply', 'auto_responder', 'spam'.
Extract interview dates, links, and next steps if present.
Return JSON:
{
  "classification": string,
  "confidence": number,
  "isOffer": boolean,
  "extractedDetails": {
    "interviewDates": string[],
    "meetingLink": string,
    "interviewType": "phone"|"video"|"onsite"|"technical"|"hr",
    "nextSteps": string,
    "notes": string
  },
  "suggestedApplicationStatus": "interview"|"rejected"|"offer"|"under_review"|null
}`;

    const userPrompt = `Sender: ${senderEmail}\nSubject: ${subject}\n\n${body.slice(0, 4000)}`;

    try {
      const parsed = await this.aiService.generateJSON<any>(systemPrompt, userPrompt);
      if (parsed?.classification) {
        return {
          classification: parsed.classification as EmailReplyClassification,
          confidence: parsed.confidence || 85,
          extractedDetails: parsed.extractedDetails || {},
          suggestedApplicationStatus: parsed.suggestedApplicationStatus,
          isOffer: Boolean(parsed.isOffer || parsed.suggestedApplicationStatus === 'offer'),
        };
      }
    } catch (err: any) {
      logger.debug('AI email classification fallback used:', err.message);
    }

    const text = (subject + ' ' + body).toLowerCase();

    if (
      text.includes('offer letter') ||
      text.includes('pleased to offer') ||
      text.includes('formal offer') ||
      text.includes('compensation package')
    ) {
      return {
        classification: 'general_reply',
        confidence: 92,
        isOffer: true,
        extractedDetails: { nextSteps: 'Review formal offer letter details.' },
        suggestedApplicationStatus: 'offer',
      };
    }

    if (
      text.includes('interview') ||
      text.includes('invitation') ||
      text.includes('schedule a call') ||
      text.includes('calendly.com')
    ) {
      const dates =
        body.match(
          /\b(monday|tuesday|wednesday|thursday|friday|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{1,2}\/\d{1,2})[^\n,.]{0,25}/gi
        ) || [];
      const linkMatch = body.match(/https?:\/\/[^\s"'<>]*(zoom|meet\.google|teams\.microsoft|calendly)[^\s"'<>]*/i);

      return {
        classification: 'interview_invitation',
        confidence: 90,
        extractedDetails: {
          interviewDates: dates.slice(0, 3).map((d) => d.trim()),
          meetingLink: linkMatch ? linkMatch[0] : undefined,
          interviewType: 'video',
          nextSteps: 'Select an available interview slot or confirm availability.',
        },
        suggestedApplicationStatus: 'interview',
      };
    }

    if (
      text.includes('unfortunately') ||
      text.includes('not moving forward') ||
      text.includes('other candidates') ||
      text.includes('pursue other applicants') ||
      text.includes('regret to inform')
    ) {
      return {
        classification: 'rejection',
        confidence: 95,
        extractedDetails: {},
        suggestedApplicationStatus: 'rejected',
      };
    }

    if (text.includes('assessment') || text.includes('hackerrank') || text.includes('codesignal') || text.includes('codility')) {
      return {
        classification: 'assessment_request',
        confidence: 90,
        extractedDetails: {
          nextSteps: 'Complete technical coding assessment.',
        },
        suggestedApplicationStatus: 'under_review',
      };
    }

    return {
      classification: 'general_reply',
      confidence: 70,
      extractedDetails: {},
    };
  }

  /**
   * Matches an inbound recruiter email to the corresponding application by company name / domain
   */
  public async handleRecruiterReply(
    userId: string,
    senderEmail: string,
    subject: string,
    body: string,
    emailMessageId?: string
  ): Promise<{
    classification: EmailReplyClassification;
    updatedApplication: boolean;
    ambiguousReviewRequired?: boolean;
    isOffer?: boolean;
  }> {
    const analysis = await this.classifyEmailReply(senderEmail, subject, body);
    logger.info(`Classified reply from ${senderEmail} as: ${analysis.classification}`);

    // Update OutreachMessage only if matching recruiter email exists for this user
    const matchingRecruiter = await RecruiterContact.findOne({
      userId,
      email: senderEmail.toLowerCase().trim(),
    }).select('_id');
    if (matchingRecruiter) {
      await OutreachMessage.findOneAndUpdate(
        { userId, recruiterId: matchingRecruiter._id, status: { $in: ['sent', 'delivered'] } },
        { status: 'replied', repliedAt: new Date() }
      );
    }

    // Link email to the matching application by company name or sender domain
    let updatedApplication = false;
    let ambiguousReviewRequired = false;
    let candidateApplicationIds: string[] = [];
    if (analysis.suggestedApplicationStatus) {
      const senderDomain = senderEmail.split('@')[1]?.split('.')[0]?.toLowerCase() || '';
      const combinedText = `${subject} ${body}`.toLowerCase();

      const apps = await Application.find({ userId })
        .populate('jobId', 'company title contactEmail')
        .sort({ updatedAt: -1 })
        .limit(50);

      const matchedApps = apps.filter((a: any) => {
        const company = (a.jobId?.company || '').toLowerCase().trim();
        const contactEmail = (a.jobId?.contactEmail || '').toLowerCase().trim();
        if (contactEmail && contactEmail === senderEmail.toLowerCase().trim()) return true;
        const cleanCompany = company.replace(/[^a-z0-9]/g, '');
        if (company && cleanCompany.length >= 4) {
          const wordMatch = new RegExp(`\\b${company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(combinedText);
          if (wordMatch || (senderDomain.length >= 4 && senderDomain === cleanCompany)) {
            return true;
          }
        }
        return false;
      });

      if (matchedApps.length > 1) {
        ambiguousReviewRequired = true;
        candidateApplicationIds = matchedApps.map((a: any) => String(a._id));
      }

      const matchedApp = matchedApps.length === 1 ? matchedApps[0] : undefined;

      if (matchedApp) {
        const companyName = (matchedApp as any).jobId?.company || '';
        const statusRank: Record<string, number> = {
          applied: 1,
          under_review: 2,
          interview: 3,
          rejected: 4,
          offer: 5,
        };
        const currentRank = statusRank[matchedApp.status] || 0;
        const nextRank = statusRank[analysis.suggestedApplicationStatus] || 0;
        if (nextRank >= currentRank) {
          matchedApp.status = analysis.suggestedApplicationStatus as any;
        }
        if (analysis.classification === 'interview_invitation') {
          matchedApp.interviewDetails = {
            ...analysis.extractedDetails,
            recruiterEmail: senderEmail,
            emailMessageId,
            detectedAt: new Date(),
          };
        } else if (analysis.isOffer || analysis.suggestedApplicationStatus === 'offer') {
          matchedApp.offerDetails = {
            companyName,
            recruiterEmail: senderEmail,
            emailSubject: subject,
            summary: body.trim().slice(0, 1200) || analysis.extractedDetails?.notes,
            nextSteps: analysis.extractedDetails?.nextSteps || 'Review formal offer letter details.',
            emailMessageId,
            receivedAt: new Date(),
          };
        } else if (analysis.classification === 'rejection' || analysis.suggestedApplicationStatus === 'rejected') {
          matchedApp.rejectionDetails = {
            companyName,
            recruiterEmail: senderEmail,
            emailSubject: subject,
            reason: analysis.extractedDetails?.notes || 'Employer decided not to move forward at this stage.',
            feedback: body.trim().slice(0, 1200),
            emailMessageId,
            receivedAt: new Date(),
          };
        }
        matchedApp.timeline.push({
          status: matchedApp.status,
          changedAt: new Date(),
          notes: `Updated from recruiter email (${senderEmail}): ${analysis.classification} — ${subject.slice(0, 120)}`,
        });
        await matchedApp.save();
        updatedApplication = true;
      }
    }

    const notifType: 'interview_alert' | 'info' | 'success' =
      analysis.classification === 'interview_invitation'
        ? 'interview_alert'
        : analysis.classification === 'rejection'
        ? 'info'
        : 'success';

    const notifPayload = {
      userId,
      title: ambiguousReviewRequired
        ? 'Review Recruiter Reply Match'
        : analysis.classification === 'interview_invitation'
        ? 'Interview Invitation Detected'
        : analysis.isOffer
        ? 'Offer Communication Detected'
        : `Recruiter Update: ${subject.slice(0, 50)}`,
      message: ambiguousReviewRequired
        ? `Multiple applications matched ${senderEmail}. Review and link this ${analysis.classification} manually.`
        : analysis.classification === 'interview_invitation'
        ? `${senderEmail}: ${analysis.extractedDetails.nextSteps || 'Interview invitation received.'}`
        : `Received message from ${senderEmail} (${analysis.classification}).`,
      type: notifType,
      link: ambiguousReviewRequired
        ? '/applications'
        : analysis.classification === 'interview_invitation'
        ? '/interviews'
        : analysis.isOffer
        ? '/offers'
        : analysis.classification === 'rejection'
        ? '/rejections'
        : '/email',
      metadata: {
        kind: ambiguousReviewRequired ? 'reply_review' : 'recruiter_reply',
        sender: senderEmail,
        subject,
        emailMessageId,
        classification: analysis.classification,
        extracted: analysis.extractedDetails,
        linkedToApplication: updatedApplication,
        ...(ambiguousReviewRequired ? { candidateApplicationIds } : {}),
      },
    };

    if (emailMessageId) {
      await Notification.updateOne(
        { userId, 'metadata.emailMessageId': emailMessageId },
        { $setOnInsert: notifPayload },
        { upsert: true }
      );
    } else {
      await Notification.create(notifPayload);
    }

    return {
      classification: analysis.classification,
      updatedApplication,
      ...(ambiguousReviewRequired ? { ambiguousReviewRequired: true } : {}),
      isOffer: analysis.isOffer,
    };
  }

  /**
   * Drafts a polite, factual reply or follow-up message for user review (never sends without explicit action).
   */
  public async generateProfessionalReply(
    profile: ICandidateProfileDocument | null,
    senderEmail: string,
    subject: string,
    body: string,
    tone: 'professional' | 'enthusiastic' | 'follow_up' = 'professional'
  ): Promise<{ subject: string; body: string }> {
    const candidateName = profile?.fullName || 'Candidate';
    const availability = profile?.preferences?.noticePeriodDays !== undefined
      ? `Notice period: ${profile.preferences.noticePeriodDays} days`
      : 'Flexible availability';

    const fallback = () => ({
      subject: subject.startsWith('Re:') ? subject : `Re: ${subject}`,
      body: `Hello,\n\nThank you for reaching out regarding this opportunity. I remain very interested in the role and would be happy to provide any additional information or confirm my availability.\n\nBest regards,\n${candidateName}`,
    });

    const systemPrompt = `You are a professional Career Communications Assistant.
Draft a concise, polite ${tone} email reply from the candidate to the recruiter.
CRITICAL: Only state verified facts (${candidateName}, ${availability}). Never fabricate dates, credentials, or commitments.
Output JSON: { "subject": string, "body": string }`;

    const userPrompt = `From: ${senderEmail}\nSubject: ${subject}\nMessage:\n${body.slice(0, 2000)}`;

    try {
      const res = await this.aiService.generateJSON<{ subject?: string; body?: string }>(
        systemPrompt,
        userPrompt,
        fallback
      );
      if (res?.subject && res?.body) {
        return { subject: res.subject, body: res.body };
      }
    } catch {
      // Fallback below
    }
    return fallback();
  }
}
