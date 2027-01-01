import nodemailer from 'nodemailer';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { RecruiterContact, IRecruiterContactDocument } from '../models/RecruiterContact';
import { OutreachMessage, IOutreachMessageDocument } from '../models/OutreachMessage';
import { Application } from '../models/Application';
import { EmailAccount, IEmailAccountDocument } from '../models/EmailAccount';
import { CandidateProfile, ICandidateProfileDocument } from '../models/CandidateProfile';
import { Job, IJobDocument } from '../models/Job';
import { AIService } from './AIService';
import { GoogleOAuthService } from './GoogleOAuthService';
import { decrypt } from '../utils/crypto';
import { escapeRegex } from '../utils/escape';
import { logger } from '../utils/logger';

export class RecruiterOutreachService {
  private aiService: AIService;

  constructor() {
    this.aiService = AIService.getInstance();
  }

  /**
   * Discovers publicly available talent acquisition and engineering hiring managers
   */
  public async discoverRecruiterContacts(
    userId: string,
    company: string,
    jobTitle: string
  ): Promise<IRecruiterContactDocument[]> {
    const safeCompany = escapeRegex(company.trim());
    const existing = await RecruiterContact.find({
      userId,
      company: new RegExp(`^${safeCompany}$`, 'i'),
      optOut: false,
    });

    if (existing.length > 0) {
      return existing;
    }

    // Genuine talent acquisition contact discovery from persisted jobs & verified MX records
    const normalizedCompany = company.trim();
    const cleanDomain = normalizedCompany.toLowerCase().replace(/[^a-z0-9]/g, '') + '.com';

    // Check if any discovered jobs from this company already contain a real contactEmail or companyWebsite
    const companyJobs = await Job.find({
      company: new RegExp(`^${normalizedCompany.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
      isExpired: false,
    }).limit(10);

    const extractedEmails = new Set<string>();
    let companyWebsite: string | undefined;
    let companyLinkedinUrl: string | undefined;
    for (const j of companyJobs) {
      if (j.contactEmail) extractedEmails.add(j.contactEmail.toLowerCase().trim());
      if (!companyWebsite && j.companyWebsite) companyWebsite = j.companyWebsite;
      if (!companyLinkedinUrl && j.companyLinkedinUrl) companyLinkedinUrl = j.companyLinkedinUrl;
    }

    const candidates: Array<{
      name: string;
      company: string;
      role: string;
      publicProfileUrl?: string;
      email: string;
      source: string;
      verificationStatus: 'verified' | 'unverified' | 'risky';
    }> = [];

    for (const email of extractedEmails) {
      candidates.push({
        name: `${normalizedCompany} Hiring Contact`,
        company: normalizedCompany,
        role: `Recruiting / Hiring Contact (${jobTitle})`,
        publicProfileUrl: companyWebsite || companyLinkedinUrl,
        email,
        source: 'job_posting_extracted',
        verificationStatus: 'verified',
      });
    }

    // Only suggest unverified role-based addresses if MX records resolve for the domain
    if (candidates.length === 0) {
      let hasMx = false;
      try {
        const dnsPromises = await import('dns/promises');
        const mx = await dnsPromises.resolveMx(cleanDomain);
        hasMx = Array.isArray(mx) && mx.length > 0;
      } catch {
        hasMx = false;
      }

      if (hasMx) {
        candidates.push({
          name: `${normalizedCompany} Talent Acquisition`,
          company: normalizedCompany,
          role: 'Talent Operations (Role Mailbox - Unverified)',
          publicProfileUrl: companyWebsite || `https://${cleanDomain}`,
          email: `careers@${cleanDomain}`,
          source: 'domain_mx_inferred',
          verificationStatus: 'unverified',
        });
      }
    }

    const created: IRecruiterContactDocument[] = [];
    for (const c of candidates) {
      try {
        const contact = await RecruiterContact.create({
          userId,
          name: c.name,
          company: c.company,
          role: c.role,
          publicProfileUrl: c.publicProfileUrl,
          email: c.email,
          source: c.source,
          verificationStatus: c.verificationStatus,
          optOut: false,
        });
        created.push(contact);
      } catch {
        // Ignore duplicates
      }
    }

    return created;
  }

  /**
   * Generates a tailored, professional recruiter outreach email
   */
  public async composeOutreachEmail(
    profile: ICandidateProfileDocument,
    recruiter: IRecruiterContactDocument,
    job?: IJobDocument | null
  ): Promise<{ subject: string; body: string }> {
    const roleTarget = job ? job.title : 'Software Engineering opportunities';
    const company = recruiter.company;
    const topSkills = profile.skills.slice(0, 3).map((s) => s.name).join(', ');
    const topProject = profile.projects[0]?.name || 'Autonomous Cloud Applications';

    const systemPrompt = `You are an expert Executive Career Agent writing a 1-to-1 personalized email to a recruiter.
STRICT GUIDELINES:
1. Be concise, polite, and respectful of their time (under 180 words).
2. Address the recruiter by name (${recruiter.name}), and reference their company (${company}) and target role (${roleTarget}).
3. Mention candidate's verified skills (${topSkills}) and notable project (${topProject}).
4. Include an opt-out line at the very bottom: "If you prefer not to receive future messages regarding open roles, reply 'Unsubscribe' and I will not contact you again."
5. Output JSON: { "subject": string, "body": string }`;

    const userPrompt = `Recruiter Name: ${recruiter.name}
Recruiter Role: ${recruiter.role}
Company: ${company}
Target Job: ${roleTarget}
Candidate Name: ${profile.fullName}
Candidate Headline: ${profile.headline}
Experience: ${profile.yearsOfExperience} years`;

    try {
      const parsed = await this.aiService.generateJSON<{ subject?: string; body?: string }>(
        systemPrompt,
        userPrompt
      );
      if (parsed?.subject && parsed?.body) {
        return { subject: parsed.subject, body: parsed.body };
      }
    } catch (err: any) {
      logger.debug('AI recruiter message generation fallback used:', err.message);
    }

    const subject = `${profile.fullName} - ${roleTarget} application at ${company}`;
    const body = `Hi ${recruiter.name},

I hope this message finds you well.

I noticed ${company} is currently looking for talented engineers for the ${roleTarget} team. With ${profile.yearsOfExperience}+ years building scalable cloud platforms specializing in ${topSkills}, I would love to connect.

Recently, I led the development of ${topProject}, delivering measurable performance improvements and resilient microservices. I have submitted an official application and wanted to share my direct interest with you.

Would you be open to a brief 10-minute conversation this week to discuss how my background aligns with your team's objectives?

Thank you for your time and consideration.

Best regards,
${profile.fullName}
${profile.email} | ${profile.phone}

---
If you prefer not to receive future messages regarding open roles, reply 'Unsubscribe' and I will immediately cease outreach.`;

    return { subject, body };
  }

  /**
   * Sends the outreach email via connected user account (Gmail OAuth2 or SMTP)
   */
  public async sendOutreachMessage(
    userId: string,
    recruiterId: string,
    jobId?: string
  ): Promise<IOutreachMessageDocument> {
    const recruiter = await RecruiterContact.findOne({ _id: recruiterId, userId });
    if (!recruiter) throw new Error('Recruiter contact not found');

    if (recruiter.optOut) {
      throw new Error(`Recruiter ${recruiter.name} has opted out of communications.`);
    }

    // Check duplicate outreach in last 14 days
    const recentSent = await OutreachMessage.findOne({
      userId,
      recruiterId,
      status: { $in: ['sent', 'delivered'] },
      createdAt: { $gte: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000) },
    });

    if (recentSent) {
      throw new Error(`Outreach was already delivered to ${recruiter.email} within the past 14 days.`);
    }

    const profile = await CandidateProfile.findOne({ userId });
    if (!profile) throw new Error('Candidate profile not found');

    const job = jobId ? await Job.findById(jobId) : null;
    const { subject, body } = await this.composeOutreachEmail(profile, recruiter, job);

    // Retrieve verified active email account
    const emailAccount = await EmailAccount.findOne({ userId, isActive: true, isVerified: true });

    if (!emailAccount) {
      throw new Error('No verified Gmail OAuth or SMTP email account connected. Connect an email account in Email Center before sending outreach.');
    }

    let externalMessageId = '';
    let sendError: string | undefined;

    if (emailAccount.provider === 'gmail' && emailAccount.accessTokenEncrypted) {
      try {
        const gmailResult = await GoogleOAuthService.getInstance().sendGmail(emailAccount, {
          to: recruiter.email,
          subject,
          body,
          fromName: profile.fullName,
        });
        externalMessageId = gmailResult.messageId;
        logger.info(`Live 1-to-1 recruiter outreach dispatched via Google Gmail API to: ${recruiter.email}`);
      } catch (err: any) {
        sendError = err.message;
      }
    } else if (emailAccount.provider === 'smtp' && emailAccount.smtpConfig) {
      try {
        let pass: string;
        try {
          pass = decrypt(emailAccount.smtpConfig.auth.passEncrypted);
        } catch (decryptErr: any) {
          logger.warn(`Failed to decrypt SMTP credentials for ${emailAccount.emailAddress}: ${decryptErr.message}`);
          throw new Error('SMTP credentials could not be decrypted. Please reconnect your SMTP account.');
        }
        const transporter = nodemailer.createTransport({
          host: emailAccount.smtpConfig.host,
          port: emailAccount.smtpConfig.port,
          secure: emailAccount.smtpConfig.secure,
          auth: {
            user: emailAccount.smtpConfig.auth.user,
            pass,
          },
        });

        const info = await transporter.sendMail({
          from: `"${profile.fullName}" <${emailAccount.emailAddress}>`,
          to: recruiter.email,
          subject,
          text: body,
        });
        externalMessageId = info.messageId;
      } catch (err: any) {
        sendError = err.message;
      }
    } else {
      sendError = 'Connected email account is missing valid credentials.';
    }

    if (sendError || !externalMessageId) {
      const failedOutreach = await OutreachMessage.create({
        userId,
        recruiterId,
        jobId,
        channel: 'email',
        subject,
        body,
        status: 'failed',
        error: sendError || 'Email dispatch failed',
      });
      throw new Error(`Failed to send outreach email: ${sendError || 'Unknown error'}`);
    }

    // Record genuine sent outreach
    const outreach = await OutreachMessage.create({
      userId,
      recruiterId,
      jobId,
      channel: 'email',
      subject,
      body,
      status: 'sent',
      externalMessageId,
      sentAt: new Date(),
    });

    recruiter.lastContactedAt = new Date();
    await recruiter.save();

    return outreach;
  }

  public generateOptOutToken(email: string, userId?: string): string {
    return jwt.sign(
      { email: email.toLowerCase().trim(), userId, purpose: 'recruiter_opt_out' },
      config.jwtSecret,
      { expiresIn: '90d' }
    );
  }

  public verifyOptOutToken(token: string): { email: string; userId?: string } {
    const decoded = jwt.verify(token, config.jwtSecret) as {
      email: string;
      userId?: string;
      purpose?: string;
    };
    if (!decoded?.email || decoded.purpose !== 'recruiter_opt_out') {
      throw new Error('Invalid opt-out token');
    }
    return { email: decoded.email.toLowerCase().trim(), userId: decoded.userId };
  }

  /**
   * Handles opt-out / unsubscribe requests from recruiters
   */
  public async handleOptOut(email: string, userId?: string): Promise<boolean> {
    const filter: Record<string, any> = { email: email.toLowerCase().trim() };
    if (userId) filter.userId = userId;
    const contacts = await RecruiterContact.find(filter);
    for (const c of contacts) {
      c.optOut = true;
      c.optOutDate = new Date();
      await c.save();
    }
    logger.info(`Recorded opt-out for recruiter email: ${email}`);
    return contacts.length > 0;
  }

  /**
   * Sends a user-confirmed follow-up on an existing application after rechecking opt-out,
   * reply arrival, rejection/withdrawal, recipient match, and duplicate click idempotency.
   */
  public async sendApplicationFollowUp(params: {
    userId: string;
    recruiterId: string;
    applicationId: string;
    subject: string;
    body: string;
    idempotencyKey: string;
    confirmedByUser: boolean;
    draftOpenedAt?: Date;
    confirmWrongRecipient?: boolean;
  }) {
    if (!params.confirmedByUser) {
      throw Object.assign(new Error('Explicit user confirmation is required for each follow-up send.'), { statusCode: 400 });
    }

    const existingDup = await OutreachMessage.findOne({
      userId: params.userId,
      subject: params.subject,
      recruiterId: params.recruiterId,
      status: { $in: ['sent', 'delivered'] },
      createdAt: { $gte: new Date(Date.now() - 5 * 60 * 1000) },
    });
    if (existingDup) {
      return { message: existingDup, duplicateSuppressed: true };
    }

    const [recruiter, application] = await Promise.all([
      RecruiterContact.findOne({ _id: params.recruiterId, userId: params.userId }),
      Application.findOne({ _id: params.applicationId, userId: params.userId }).populate('jobId', 'title company'),
    ]);

    if (!recruiter) {
      throw Object.assign(new Error('Recruiter contact not found'), { statusCode: 404 });
    }
    if (recruiter.optOut) {
      throw Object.assign(new Error('Follow-up blocked: recruiter has opted out / unsubscribed.'), { statusCode: 403 });
    }
    if (!application) {
      throw Object.assign(new Error('Linked application not found'), { statusCode: 404 });
    }
    if (['rejected', 'withdrawn'].includes(application.status)) {
      throw Object.assign(new Error(`Follow-up cancelled: application is ${application.status}.`), { statusCode: 409 });
    }

    const appCompany = String((application.jobId as any)?.company || '').toLowerCase();
    const recCompany = String(recruiter.company || '').toLowerCase();
    if (appCompany && recCompany && !appCompany.includes(recCompany) && !recCompany.includes(appCompany) && !params.confirmWrongRecipient) {
      throw Object.assign(
        new Error(`Recipient company (${recruiter.company}) does not match application company (${(application.jobId as any)?.company}).`),
        { statusCode: 400 }
      );
    }

    if (params.draftOpenedAt) {
      const replyInTimeline = (application.timeline || []).some(
        (t: any) =>
          t.changedAt &&
          new Date(t.changedAt).getTime() > params.draftOpenedAt!.getTime() &&
          /reply|interview|offer|reject/i.test(`${t.status} ${t.notes || ''}`)
      );
      if (replyInTimeline) {
        throw Object.assign(new Error('Reply arrived while draft was open; stale follow-up cancelled.'), { statusCode: 409 });
      }
    }

    const emailAccount = await EmailAccount.findOne({ userId: params.userId, isActive: true, isVerified: true });
    if (!emailAccount) {
      throw Object.assign(
        new Error('No verified Gmail OAuth or SMTP email account connected.'),
        { statusCode: 400 }
      );
    }

    let externalMessageId = '';
    if (emailAccount.provider === 'gmail' && emailAccount.accessTokenEncrypted) {
      const gmailResult = await GoogleOAuthService.getInstance().sendGmail(emailAccount, {
        to: recruiter.email,
        subject: params.subject,
        body: params.body,
      });
      externalMessageId = gmailResult.messageId;
    } else {
      throw Object.assign(new Error('Active email provider is not configured for sending.'), { statusCode: 400 });
    }

    const msg = await OutreachMessage.create({
      userId: params.userId,
      organizationId: recruiter.organizationId,
      recruiterId: recruiter._id,
      jobId: (application.jobId as any)?._id,
      channel: 'email',
      subject: params.subject,
      body: params.body,
      status: 'sent',
      sentAt: new Date(),
      externalMessageId,
    });

    recruiter.lastContactedAt = new Date();
    await recruiter.save();

    application.timeline.push({
      status: application.status,
      changedAt: new Date(),
      notes: `Follow-up sent to ${recruiter.email} (${params.subject})`,
    });
    await application.save();

    return { message: msg, duplicateSuppressed: false };
  }
}
