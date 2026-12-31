import { inputVersion } from '../services/submissionPolicy';
import { Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/auth';
import { Application } from '../models/Application';
import { ApprovedSnapshot } from '../models/ApprovedSnapshot';
import { Job } from '../models/Job';
import { CandidateProfile } from '../models/CandidateProfile';
import { CareerMemory } from '../models/CareerMemory';
import { ResumeVersion } from '../models/ResumeVersion';
import { ApplicationGenerationService } from '../services/ApplicationGenerationService';
import { ApplicationSubmissionService } from '../services/ApplicationSubmissionService';
import { hashString } from '../utils/crypto';
import { enrichApplicationDocuments } from '../utils/jobEnrichment';
import { logAuditEvent } from '../middleware/audit';
import { APPLICATION_STATUSES, ApplicationStatus } from '@hirvanta/shared';

const generationService = new ApplicationGenerationService();
const submissionService = new ApplicationSubmissionService();

async function upsertApprovedSnapshot(
  req: AuthenticatedRequest,
  application: any
): Promise<void> {
  const [profile, resume, listing] = await Promise.all([
    CandidateProfile.findOne({ userId: req.userId }).lean().catch(() => null),
    application.tailoredResumeId
      ? ResumeVersion.findById(application.tailoredResumeId).lean().catch(() => null)
      : Promise.resolve(null),
    Job.findById(application.jobId).lean(),
  ]);

  const version = profile && listing ? inputVersion(profile, listing, application) : undefined;
  await ApprovedSnapshot.findOneAndUpdate(
    { userId: req.userId, applicationId: application._id, inputVersion: version },
    {
      $setOnInsert: {
        userId: req.userId,
        organizationId: req.organizationId,
        applicationId: application._id,
        jobId: application.jobId,
      },
      $set: {
        inputVersion: version,
        candidateProfileSnapshot: profile || { userId: req.userId },
        resumeSnapshot: resume || {
          tailoredResumeContent: application.tailoredResumeContent || '',
        },
        coverLetterSnapshot: application.coverLetter || '',
        answersSnapshot: (application.answers || []).map((a: any) => ({
          question: a.question,
          answer: a.answer,
        })),
        consentGiven: true,
        consentTimestamp: new Date(),
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      },
    },
    { upsert: true }
  );
}

const GenerateApplicationBodySchema = z.object({
  jobId: z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid jobId'),
  submissionMethod: z
    .enum([
      'greenhouse_api',
      'lever_api',
      'ashby_api',
      'workable_api',
      'ats_official',
      'playwright_browser',
      'browser_automation',
      'manual_handoff',
    ])
    .optional(),
});

const UpdatePackageSchema = z.object({
  coverLetter: z.string().min(10, 'Cover letter must not be empty').optional(),
  answers: z
    .array(
      z.object({
        question: z.string().min(1),
        answer: z.string(),
        fieldType: z.enum(['text', 'textarea', 'select', 'radio', 'checkbox', 'file']).default('text'),
        confidence: z.number().min(0).max(100).default(100),
        sourceField: z.string().optional(),
      })
    )
    .optional(),
  approved: z.boolean().optional(),
});

const UpdateStatusSchema = z.object({
  status: z.enum(APPLICATION_STATUSES),
  notes: z.string().max(1000).optional(),
  offerDetails: z
    .object({
      compensation: z.string().max(300).optional(),
      summary: z.string().max(1500).optional(),
      nextSteps: z.string().max(500).optional(),
      recruiterEmail: z.string().max(200).optional(),
      emailSubject: z.string().max(300).optional(),
    })
    .optional(),
  rejectionDetails: z
    .object({
      reason: z.string().max(1000).optional(),
      feedback: z.string().max(1500).optional(),
      recruiterEmail: z.string().max(200).optional(),
      emailSubject: z.string().max(300).optional(),
    })
    .optional(),
});

const STATUS_GROUP_MAP: Record<string, ApplicationStatus[]> = {
  submitted: ['applied', 'under_review', 'interview', 'offer', 'rejected'],
  awaiting_response: ['applied', 'under_review'],
  outcomes: ['interview', 'offer', 'rejected'],
  manual_handoff: ['manual_handoff', 'failed'],
};

export class ApplicationsController {
  public static async listApplications(req: AuthenticatedRequest, res: Response): Promise<void> {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
    const rawGroup = typeof req.query.group === 'string' ? req.query.group.trim() : undefined;
    const filter: Record<string, any> = { userId: req.userId };

    if (rawGroup && STATUS_GROUP_MAP[rawGroup]) {
      filter.status = { $in: STATUS_GROUP_MAP[rawGroup] };
    } else if (rawStatus) {
      const requestedStatuses = rawStatus
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const invalid = requestedStatuses.find(
        (s) => !(APPLICATION_STATUSES as readonly string[]).includes(s)
      );
      if (invalid || requestedStatuses.length === 0) {
        res.status(400).json({ success: false, message: 'Invalid application status filter' });
        return;
      }
      filter.status =
        requestedStatuses.length === 1
          ? (requestedStatuses[0] as ApplicationStatus)
          : { $in: requestedStatuses as ApplicationStatus[] };
    }

    const parsedPage = req.query.page ? parseInt(String(req.query.page), 10) : 1;
    const parsedLimit = req.query.limit ? parseInt(String(req.query.limit), 10) : 40;
    const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
    const limit = Number.isFinite(parsedLimit) ? Math.min(100, Math.max(1, parsedLimit)) : 40;

    const [total, rawApplications] = await Promise.all([
      Application.countDocuments(filter),
      Application.find(filter)
        .select('-tailoredResumeContent -executionLogs -coverLetter -answers')
        .populate(
          'jobId',
          'title company location workplaceType source applicationUrl companyWebsite companyLinkedinUrl employerVerified listingStatus lastVerifiedAt verificationHttpStatus'
        )
        .populate('tailoredResumeId', 'tailoredHeadline atsScore')
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);

    const applications = await enrichApplicationDocuments(rawApplications, req.userId);

    res.json({
      success: true,
      applications,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  }

  public static async getApplicationById(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid application ID' });
      return;
    }

    const rawApplication = await Application.findOne({
      _id: req.params.id,
      userId: req.userId,
    })
      .populate('jobId', '-rawData -embedding')
      .populate('tailoredResumeId', 'tailoredHeadline atsScore formattedMarkdownContent');

    if (!rawApplication) {
      res.status(404).json({ success: false, message: 'Application not found' });
      return;
    }

    const [application] = await enrichApplicationDocuments([rawApplication], req.userId);

    res.json({ success: true, application });
  }

  public static async generateApplication(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { jobId, submissionMethod } = GenerateApplicationBodySchema.parse(req.body);

    const job = await Job.findById(jobId);
    if (!job) {
      res.status(404).json({ success: false, message: 'Job posting not found' });
      return;
    }
    if (job.isExpired) {
      res.status(400).json({ success: false, message: 'Cannot prepare an application for an expired job listing' });
      return;
    }

    const profile = await CandidateProfile.findOne({ userId: req.userId });
    if (!profile) {
      res.status(400).json({ success: false, message: 'Please complete your candidate profile first' });
      return;
    }

    const app = await generationService.generateApplicationPackage(
      profile,
      job,
      submissionMethod || (job.applicationMethod === 'external_redirect' ? 'playwright_browser' : job.applicationMethod) || 'playwright_browser',
      { approved: false }
    );

    const populated = await Application.findById(app._id)
      .populate('jobId')
      .populate('tailoredResumeId');

    res.json({
      success: true,
      message: 'Tailored application package prepared for your review and approval',
      application: populated || app,
    });
  }

  public static async updateApplicationPackage(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid application ID' });
      return;
    }

    const validated = UpdatePackageSchema.parse(req.body);
    const application = await Application.findOne({
      _id: req.params.id,
      userId: req.userId,
    });

    if (!application) {
      res.status(404).json({ success: false, message: 'Application not found' });
      return;
    }

    if (['submitting', 'applied', 'under_review', 'interview', 'offer'].includes(application.status)) {
      res.status(400).json({ success: false, message: 'Cannot modify an already submitted application' });
      return;
    }

    if (validated.coverLetter !== undefined || validated.answers !== undefined || validated.approved === false) {
      application.approvedByUser = false;
      application.approvedAt = undefined;
    }
    if (validated.coverLetter !== undefined) {
      application.coverLetter = validated.coverLetter;
    }
    if (validated.answers !== undefined) {
      application.answers = validated.answers;
    }
    if (validated.approved) {
      application.approvedByUser = true;
      application.approvedAt = new Date();
      application.timeline.push({
        status: application.status,
        changedAt: new Date(),
        notes: 'Candidate reviewed and approved application package for submission.',
      });

      await upsertApprovedSnapshot(req, application);
    }

    await application.save();
    const populated = await Application.findById(application._id)
      .populate('jobId')
      .populate('tailoredResumeId');

    res.json({
      success: true,
      message: validated.approved ? 'Application package approved' : 'Application draft updated',
      application: populated || application,
    });
  }

  public static async submitApplication(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid application ID' });
      return;
    }

    const application = await Application.findOne({
      _id: req.params.id,
      userId: req.userId,
    });

    if (!application) {
      res.status(404).json({ success: false, message: 'Application not found' });
      return;
    }

    const dryRun = Boolean(req.body?.dryRun);
    const approvedInRequest = req.body?.approved === true;
    const forceRetry = Boolean(req.body?.forceRetry);
    const idempotencyKey =
      (req.headers['x-idempotency-key'] as string) ||
      (typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined);

    if (!dryRun && !application.approvedByUser && !approvedInRequest) {
      res.status(400).json({
        success: false,
        message: 'Explicit user review and approval is required before submitting this application.',
      });
      return;
    }

    if (approvedInRequest && !application.approvedByUser) {
      application.approvedByUser = true;
      application.approvedAt = new Date();
      await application.save();
      await upsertApprovedSnapshot(req, application);
    }

    let submitted;
    try {
      submitted = await submissionService.submitApplication(application._id.toString(), {
        dryRun,
        forceRetry,
        idempotencyKey,
      });
    } catch (err: any) {
      const msg = err?.message || 'Submission failed';
      const mappedStatus =
        err?.statusCode ||
        (/already|in progress|concurrent|idempotency/i.test(msg)
          ? 409
          : /daily.*limit|quota|rate limit/i.test(msg)
          ? 429
          : /not found/i.test(msg)
          ? 404
          : /approval|eligible|expired|invalid/i.test(msg)
          ? 400
          : 500);
      res.status(mappedStatus).json({ success: false, message: msg });
      return;
    }

    await logAuditEvent(
      req,
      dryRun ? 'APPLICATION_DRY_RUN' : 'APPLICATION_SUBMIT',
      'Application',
      application._id.toString(),
      { status: submitted.status, confirmationId: submitted.submissionResult?.confirmationId },
      submitted.status === 'failed' ? 'failure' : 'success'
    );

    res.json({
      success: true,
      message: dryRun
        ? 'Dry-run form validation completed without submitting.'
        : submitted.status === 'applied'
        ? 'Application submitted and confirmed!'
        : submitted.status === 'manual_handoff'
        ? `Manual handoff required: ${submitted.handoffReason || 'Platform security control detected.'}`
        : `Submission ended with status: ${submitted.status}`,
      application: submitted,
    });
  }

  public static async completeManualHandoff(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid application ID' });
      return;
    }

    const { confirmationId, notes } = req.body;
    const application = await Application.findOne({
      _id: req.params.id,
      userId: req.userId,
    });

    if (!application) {
      res.status(404).json({ success: false, message: 'Application not found' });
      return;
    }

    if (!confirmationId || typeof confirmationId !== 'string' || !confirmationId.trim()) {
      res.status(400).json({
        success: false,
        message: 'Please provide the employer confirmation ID or receipt reference before marking submitted.',
      });
      return;
    }

    application.status = 'applied';
    application.approvedByUser = true;
    application.approvedAt = application.approvedAt || new Date();
    application.failureReason = undefined;
    application.handoffReason = undefined;
    application.submissionResult = {
      success: true,
      confirmationId: confirmationId.trim(),
      submittedAt: new Date(),
      details: notes || 'Manually submitted by candidate via handoff workflow.',
      verified: false,
      uncertainOutcome: false,
      evidenceType: 'manual_receipt',
    };
    application.timeline.push({
      status: 'applied',
      changedAt: new Date(),
      notes: `Manual handoff completed by candidate (Ref: ${confirmationId.trim()})`,
    });

    await application.save();
    const populated = await Application.findById(application._id)
      .populate('jobId')
      .populate('tailoredResumeId');

    await logAuditEvent(req, 'APPLICATION_MANUAL_HANDOFF_COMPLETE', 'Application', application._id.toString(), {
      confirmationId: confirmationId.trim(),
    });

    res.json({
      success: true,
      message: 'Manual handoff recorded and application marked as applied.',
      application: populated || application,
    });
  }

  public static async updateStatus(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid application ID' });
      return;
    }

    const { status, notes, offerDetails, rejectionDetails } = UpdateStatusSchema.parse(req.body);

    const application = await Application.findOne({
      _id: req.params.id,
      userId: req.userId,
    }).populate('jobId');

    if (!application) {
      res.status(404).json({ success: false, message: 'Application not found' });
      return;
    }

    if (status === 'applied' && !application.submissionResult?.verified) {
      res.status(400).json({
        success: false,
        message: 'Cannot mark as applied without verified submission or manual handoff confirmation receipt.',
      });
      return;
    }

    application.status = status;
    const companyName = (application as any).jobId?.company;
    if (status === 'offer' && offerDetails) {
      application.offerDetails = {
        companyName,
        ...offerDetails,
        receivedAt: new Date(),
      };
    }
    if (status === 'rejected' && rejectionDetails) {
      application.rejectionDetails = {
        companyName,
        ...rejectionDetails,
        receivedAt: new Date(),
      };
    }
    if (notes) {
      application.notes = notes;
    }
    application.timeline.push({
      status,
      changedAt: new Date(),
      notes: notes || `User updated status to ${status}`,
    });

    await application.save();
    const [enriched] = await enrichApplicationDocuments([application], req.userId);

    res.json({ success: true, message: 'Status updated', application: enriched || application });
  }

  public static async getHandoffQueue(req: AuthenticatedRequest, res: Response): Promise<void> {
    const queue = await Application.find({
      userId: req.userId,
      $or: [
        { status: 'manual_handoff' },
        { 'submissionResult.uncertainOutcome': true },
      ],
    })
      .populate('jobId', 'title company location applicationUrl source isExpired')
      .sort({ updatedAt: -1 })
      .limit(50);

    res.json({ success: true, count: queue.length, queue });
  }

  public static async checkEligibilityAndPreview(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid application ID' });
      return;
    }

    const application = await Application.findOne({ _id: req.params.id, userId: req.userId });
    if (!application) {
      res.status(404).json({ success: false, message: 'Application not found' });
      return;
    }

    const [profile, job, snapshot] = await Promise.all([
      CandidateProfile.findOne({ userId: req.userId }),
      Job.findById(application.jobId),
      ApprovedSnapshot.findOne({ applicationId: application._id, userId: req.userId }).sort({ createdAt: -1 }),
    ]);

    if (!profile || !job) {
      res.status(404).json({ success: false, message: 'Candidate profile or job not found' });
      return;
    }

    const eligibility = submissionService.validateEligibility(profile, job);
    const availability = await submissionService.revalidateJobAvailability(job);
    const domainRate = await submissionService.checkDomainRateLimit(
      job.applicationUrl,
      application._id.toString()
    );

    res.json({
      success: true,
      eligibility,
      availability,
      domainRate,
      approvedSnapshotPresent: Boolean(snapshot?.consentGiven),
      preview: {
        coverLetter: application.coverLetter,
        answers: application.answers,
        tailoredResumeId: application.tailoredResumeId,
        submissionMethod: application.submissionMethod,
      },
    });
  }

  public static async getExtensionAutofillProfile(req: AuthenticatedRequest, res: Response): Promise<void> {
    const [profile, memory, latestVersion] = await Promise.all([
      CandidateProfile.findOne({ userId: req.userId }),
      CareerMemory.findOne({ userId: req.userId }),
      ResumeVersion.findOne({ userId: req.userId }).sort({ createdAt: -1 }),
    ]);

    if (!profile) {
      res.status(404).json({ success: false, message: 'Candidate profile not found' });
      return;
    }

    const nameParts = (profile.fullName || '').trim().split(/\s+/);
    const firstName = nameParts[0] || '';
    const lastName = nameParts.slice(1).join(' ') || '';

    res.json({
      success: true,
      autofill: {
        fullName: profile.fullName,
        firstName,
        lastName,
        email: profile.email,
        phone: profile.phone,
        location: profile.currentLocation,
        country: profile.country,
        headline: profile.headline,
        yearsOfExperience: profile.yearsOfExperience,
        noticePeriodDays: memory?.noticePeriodDays ?? profile.preferences?.noticePeriodDays ?? 30,
        workAuthorization: memory?.workAuthorization ?? profile.preferences?.workAuthorization ?? [],
        skills: memory?.verifiedSkills?.length
          ? memory.verifiedSkills
          : (profile.skills || []).map((s) => s.name),
        preferredResumeVersionId: latestVersion?._id,
        defaultSummary: latestVersion?.tailoredSummary || profile.headline,
      },
    });
  }

  public static async syncExtensionSubmission(req: AuthenticatedRequest, res: Response): Promise<void> {
    const schema = z.object({
      applicationId: z.string().optional(),
      jobUrl: z.string().url(),
      jobTitle: z.string().optional(),
      company: z.string().optional(),
      atsProvider: z.enum(['greenhouse', 'lever', 'other']),
      confirmationId: z.string().min(1),
      submittedByUser: z.literal(true),
      notes: z.string().optional(),
    });

    const payload = schema.parse(req.body);
    let application = null;

    if (payload.applicationId !== undefined) {
      if (!mongoose.Types.ObjectId.isValid(payload.applicationId)) {
        res.status(400).json({ success: false, message: 'Invalid applicationId' });
        return;
      }
      application = await Application.findOne({ _id: payload.applicationId, userId: req.userId });
      if (!application) {
        res.status(404).json({ success: false, message: 'Application not found for this user' });
        return;
      }
    } else {
      const matchingJob = await Job.findOne({ applicationUrl: payload.jobUrl });
      if (matchingJob) {
        application = await Application.findOne({ userId: req.userId, jobId: matchingJob._id });
      }
    }

    const submittedAt = new Date();
    const receiptHash = hashString(
      `${req.userId}:${payload.jobUrl}:${payload.confirmationId}:${submittedAt.toISOString()}`
    );

    if (application) {
      application.status = 'applied';
      application.submissionResult = {
        success: true,
        confirmationId: payload.confirmationId,
        submittedAt,
        details: payload.notes || `Synced from Chrome Extension (${payload.atsProvider})`,
        verified: false,
        uncertainOutcome: false,
        evidenceType: 'manual_receipt',
        receiptHash,
      };
      application.timeline.push({
        status: 'applied',
        changedAt: submittedAt,
        notes: `User-controlled Chrome Extension submission synced (${payload.atsProvider}, Ref: ${payload.confirmationId})`,
      });
      await application.save();
    }

    await logAuditEvent(
      req,
      'EXTENSION_SUBMISSION_SYNCED',
      'Application',
      application?._id?.toString(),
      {
        atsProvider: payload.atsProvider,
        jobUrl: payload.jobUrl,
        confirmationId: payload.confirmationId,
        receiptHash,
      }
    );

    res.json({
      success: true,
      synced: true,
      receiptHash,
      application,
    });
  }
}
