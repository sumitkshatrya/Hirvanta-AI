import { linkedinJobLink, saveAlert } from '../services/linkedinAlerts';
import { Notification as ReviewNotification } from '../models/Notification';
import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Job } from '../models/Job';
import { AutomationSettings } from '../models/AutomationSettings';
import { CandidateProfile } from '../models/CandidateProfile';
import { BackgroundTask } from '../models/BackgroundTask';
import { Application } from '../models/Application';
import { JobSourceHealth } from '../models/JobSourceHealth';
import { Company } from '../models/Company';
import { JobSearchPreference } from '../models/JobSearchPreference';
import { JobVerification } from '../models/JobVerification';
import { User } from '../models/User';
import { JobDiscoveryService } from '../services/JobDiscoveryService';
import { AutonomousHunterService } from '../services/AutonomousHunterService';
import { QueueService } from '../services/QueueService';
import { resolvePlanForTier } from '../services/BillingService';
import { JobQuerySchema, JobSearchPreferenceSchema, QUEUE_NAMES } from '@hirvanta/shared';
import { AuthenticatedRequest } from '../middleware/auth';
import { attachCompanyCareerUrlsToJobs } from '../utils/jobEnrichment';
import { toCompanySlug } from '../utils/companyLinks';
import { assessJobRisk, computeListingRiskHash } from '../services/jobRiskScreening';
import { JobRiskReport } from '../models/JobRiskReport';
import { logAuditEvent } from '../middleware/audit';
import { logger } from '../utils/logger';

const discoveryService = new JobDiscoveryService();
const autopilotService = AutonomousHunterService.getInstance();
const queueService = QueueService.getInstance();

export class JobsController {
  public static async listJobs(req: Request, res: Response): Promise<void> {
    const query = JobQuerySchema.parse(req.query);

    const filter: Record<string, any> =
      query.listingStatus === 'expired' ? { isExpired: true } : { isExpired: false };
    const andClauses: any[] = [];

    if (query.query) {
      const escaped = query.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      andClauses.push({
        $or: [
          { title: { $regex: escaped, $options: 'i' } },
          { company: { $regex: escaped, $options: 'i' } },
          { inferredSkills: { $regex: escaped, $options: 'i' } },
          { skillsRequired: { $regex: escaped, $options: 'i' } },
        ],
      });
    }

    if (query.skills) {
      const skillTokens = query.skills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (skillTokens.length > 0) {
        andClauses.push({
          $or: skillTokens.flatMap((sk) => {
            const esc = sk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return ['skillsRequired', 'inferredSkills'].map(key => ({ [key]: { $regex: esc, $options: 'i' } }));
          }),
        });
      }
    }

    if (query.country) {
      filter.country = { $regex: query.country.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    }

    if (query.location) {
      const locEsc = query.location.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      andClauses.push({
        $or: [
          { location: { $regex: locEsc, $options: 'i' } },
          { country: { $regex: locEsc, $options: 'i' } },
        ],
      });
    }

    if (query.workplaceType && query.workplaceType !== 'any') {
      filter.workplaceType = query.workplaceType;
    }

    if (query.employmentType) {
      filter.employmentType = query.employmentType;
    }

    if (query.experienceLevel) {
      filter.experienceLevel = query.experienceLevel;
    }

    if (query.fresherOnly) {
      andClauses.push({
        $or: [
          { isFresherFriendly: true },
          { experienceLevel: { $in: ['fresher', 'internship', 'junior'] } },
          { minExperienceYears: { $lte: 1 } },
        ],
      });
    }

    if (query.experienceYears !== undefined) {
      const yoe = query.experienceYears;
      const fallbackLevels =
        yoe <= 1
          ? ['fresher', 'internship', 'junior']
          : yoe <= 4
          ? ['junior', 'mid']
          : yoe <= 8
          ? ['mid', 'senior']
          : ['senior', 'lead', 'executive'];

      andClauses.push({
        $or: [
          ...(yoe <= 1 ? [{ isFresherFriendly: true }] : []),
          {
            minExperienceYears: { $lte: yoe },
            $or: [
              { maxExperienceYears: { $gte: yoe } },
              { maxExperienceYears: { $exists: false } },
              { maxExperienceYears: null },
            ],
          },
          {
            minExperienceYears: { $exists: false },
            experienceLevel: { $in: fallbackLevels },
          },
        ],
      });
    }

    if (query.maxExperienceYears !== undefined) {
      andClauses.push({
        $or: [
          { minExperienceYears: { $lte: query.maxExperienceYears } },
          { minExperienceYears: { $exists: false } },
        ],
      });
    }

    const minInr =
      query.minSalaryInr ?? (query.minLpa !== undefined ? Math.round(query.minLpa * 100000) : undefined);
    if (minInr !== undefined && minInr > 0) {
      filter.salaryAnnualInrMax = { $gte: minInr };
    }

    if (query.indiaFirst) {
      andClauses.push({
        $or: [
          { country: 'India' },
          { workplaceType: 'remote', country: 'Worldwide' },
          { location: { $regex: 'india|bengaluru|bangalore|hyderabad|pune|mumbai|delhi|noida|gurgaon|chennai|remote', $options: 'i' } },
        ],
      });
    }

    if (query.employerVerifiedOnly) {
      filter.employerVerified = true;
    }

    if (query.verifiedOnly) {
      filter.listingStatus = 'active';
      filter.isExpired = false;
    } else if (query.listingStatus) {
      filter.listingStatus = query.listingStatus;
    }

    if (query.source) {
      filter.source = query.source;
    }

    if (andClauses.length > 0) {
      filter.$and = andClauses;
    }

    const [total, rawJobs] = await Promise.all([
      Job.countDocuments(filter),
      Job.find(filter)
        .select('-rawData -description -requirements -benefits -embedding')
        .sort({ employerVerified: -1, discoveredAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean(),
    ]);

    const jobs = await attachCompanyCareerUrlsToJobs(rawJobs);

    res.json({
      success: true,
      jobs,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    });
  }

  public static async linkedinReviews(req: AuthenticatedRequest, res: Response) {
    const scope = { userId: req.userId!, organizationId: req.organizationId ?? null };
    if (req.method === 'POST') {
      const url = typeof req.body?.url === 'string' && linkedinJobLink(req.body.url);
      if (!url) {
        res.status(400).json({ message: 'Enter a direct LinkedIn jobs/view link with a numeric ID.' });
        return;
      }
      await saveAlert(scope.userId, scope.organizationId, 'manual', 'manual', url);
    }
    const reviews = await ReviewNotification.find({ ...scope, 'metadata.kind': 'linkedin_review' })
      .sort({ createdAt: -1 }).limit(50).select('link createdAt').lean();
    res.json({ links: [...new Set(reviews.map(row => linkedinJobLink(row.link || '')).filter(Boolean))] });
  }

  public static async getSourceHealth(_req: AuthenticatedRequest, res: Response): Promise<void> {
    const health = await JobSourceHealth.find().sort({ source: 1 }).lean();
    res.json({ success: true, sources: health });
  }

  public static async previewSuspiciousDefaults(req: AuthenticatedRequest, res: Response): Promise<void> {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const report = await discoveryService.previewSuspiciousJobDefaults(limit);
    res.json({ success: true, ...report });
  }

  public static async listCompanies(req: AuthenticatedRequest, res: Response): Promise<void> {
    const indiaOnly = req.query.indiaOnly === 'true';
    const filter: Record<string, any> = {};
    if (indiaOnly) filter.isIndiaHiring = true;
    const companies = await Company.find(filter)
      .sort({ verificationStatus: 1, activeJobCount: -1 })
      .limit(100)
      .lean();
    res.json({ success: true, companies });
  }

  public static async getSearchPreferences(req: AuthenticatedRequest, res: Response): Promise<void> {
    const preferences = await JobSearchPreference.find({ organizationId: req.organizationId ?? null, userId: req.userId })
      .sort({ isDefault: -1, updatedAt: -1 })
      .lean();
    res.json({ success: true, preferences });
  }

  public static async saveSearchPreference(req: AuthenticatedRequest, res: Response): Promise<void> {
    const validated = JobSearchPreferenceSchema.parse(req.body);
    if (validated.isDefault) {
      await JobSearchPreference.updateMany({ organizationId: req.organizationId ?? null, userId: req.userId }, { $set: { isDefault: false } });
    }
    const preference = await JobSearchPreference.findOneAndUpdate(
      { organizationId: req.organizationId ?? null, userId: req.userId, name: validated.name },
      {
        userId: req.userId,
        organizationId: req.organizationId,
        ...validated,
      },
      { upsert: true, new: true }
    );
    res.json({ success: true, preference });
  }

  public static async getJobById(req: Request, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid job ID' });
      return;
    }
    const job = await Job.findById(req.params.id);
    if (!job) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }

    const currentHash = computeListingRiskHash(job);
    if (!job.riskAssessment || job.riskAssessment.listingHash !== currentHash) {
      job.riskAssessment = assessJobRisk(job, new Date(), job.riskAssessment);
      await job.save().catch(() => {});
    }

    const [enrichedJobs, company, verifications] = await Promise.all([
      attachCompanyCareerUrlsToJobs([job]),
      Company.findOne(
        job.companyId
          ? { _id: job.companyId }
          : { slug: toCompanySlug(job.company) }
      ).lean(),
      JobVerification.find({ jobId: job._id }).sort({ checkedAt: -1 }).limit(10).lean(),
    ]);

    res.json({
      success: true,
      job: enrichedJobs[0] || job,
      company: company || null,
      verifications,
    });
  }

  public static async verifyJob(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid job ID' });
      return;
    }
    const job = await Job.findById(req.params.id);
    if (!job) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }

    const result = await discoveryService.verifyJobListing(job);
    const [enrichedJobs, verifications] = await Promise.all([
      attachCompanyCareerUrlsToJobs([job]),
      JobVerification.find({ jobId: job._id }).sort({ checkedAt: -1 }).limit(10).lean(),
    ]);

    res.json({
      success: true,
      verification: result,
      job: enrichedJobs[0] || job,
      verifications,
    });
  }

  public static async reassessJobRisk(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid job ID' });
      return;
    }
    const job = await Job.findById(req.params.id);
    if (!job) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }
    job.riskAssessment = assessJobRisk(job, new Date(), job.riskAssessment);
    await job.save();
    res.json({
      success: true,
      riskAssessment: job.riskAssessment,
      job,
    });
  }

  public static async reportRiskFalsePositive(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid job ID' });
      return;
    }
    const schema = z.object({
      reportedReason: z.string().trim().min(3).max(200),
      notes: z.string().trim().max(1000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: 'Valid reportedReason (3-200 chars) is required.' });
      return;
    }
    const job = await Job.findById(req.params.id);
    if (!job) {
      res.status(404).json({ success: false, message: 'Job not found' });
      return;
    }
    const currentRisk = job.riskAssessment && job.riskAssessment.listingHash === computeListingRiskHash(job)
      ? job.riskAssessment
      : assessJobRisk(job, new Date(), job.riskAssessment);

    await JobRiskReport.findOneAndUpdate(
      { jobId: job._id, userId: req.userId, listingHash: currentRisk.listingHash },
      {
        $set: {
          organizationId: req.organizationId ? new mongoose.Types.ObjectId(req.organizationId) : undefined,
          assessmentVersion: currentRisk.version,
          reportedReason: parsed.data.reportedReason,
          notes: parsed.data.notes,
        },
      },
      { upsert: true, new: true }
    );

    const reportCount = await JobRiskReport.countDocuments({
      jobId: job._id,
      listingHash: currentRisk.listingHash,
    });

    job.riskAssessment = {
      ...currentRisk,
      falsePositiveReportCount: reportCount,
      lastFalsePositiveReportAt: new Date().toISOString(),
    };
    await job.save();

    await logAuditEvent(req, 'JOB_RISK_FALSE_POSITIVE_REPORT', 'Job', job._id.toString(), {
      status: currentRisk.status,
      listingHash: currentRisk.listingHash,
      reportCount,
    });

    res.json({
      success: true,
      message: 'False-positive report recorded for review.',
      riskAssessment: job.riskAssessment,
    });
  }

  public static async triggerDiscovery(req: AuthenticatedRequest, res: Response): Promise<void> {
    const result = await discoveryService.discoverForUser(req.userId!);
    res.json({
      success: true,
      message: `Job discovery completed. Discovered: ${result.totalDiscovered}, New: ${result.totalNew}`,
      ...result,
    });
  }

  public static async getAutopilotStatus(req: AuthenticatedRequest, res: Response): Promise<void> {
    const userId = req.userId!;
    const [engineStatus, settings, queueBackend, pendingHandoffs, failedTasks, activeWorkers] = await Promise.all([
      autopilotService.getDurableStatus(),
      AutomationSettings.findOne({ userId }),
      queueService.getBackendHealth(),
      Application.countDocuments({ userId, status: 'manual_handoff' }),
      BackgroundTask.find({ userId, status: { $in: ['failed', 'dead_letter'] } })
        .sort({ updatedAt: -1 })
        .limit(10),
      BackgroundTask.countDocuments({ userId, status: 'processing' }),
    ]);

    res.json({
      success: true,
      autopilot: {
        ...engineStatus,
        userEnabled: settings?.enabled ?? false,
        lastUserRunAt: settings?.lastAutonomousRunAt || null,
        pendingManualHandoffs: pendingHandoffs,
        activeBackgroundTasks: activeWorkers,
      },
      workerHealth: {
        ...queueBackend,
        activeTasks: activeWorkers,
        failedAlerts: failedTasks,
      },
    });
  }

  public static async triggerAutopilotCycle(req: AuthenticatedRequest, res: Response): Promise<void> {
    const userId = req.userId!;
    if (process.env.AUTOPILOT_EXECUTION !== 'inline' && await queueService.hasWorker(QUEUE_NAMES.JOB_DISCOVERY)) {
      await queueService.addJob(
        QUEUE_NAMES.JOB_DISCOVERY,
        'manual-autopilot-cycle',
        { userId, autopilotCycle: true },
        { userId, jobId: `autopilot:${userId}:${Math.floor(Date.now() / 60000)}` }
      );
    } else {
      // Single-process / MongoDB fallback execution (avoid duplicate execution when worker also polls)
      autopilotService.executeAutonomousCycle(userId).catch((err) => {
        logger.error(`Manual autopilot cycle failed for ${userId}: ${err.message}`);
      });
    }

    res.json({
      success: true,
      message: 'Autonomous job discovery, matching, and application cycle initiated for your account.',
    });
  }

  public static async toggleAutopilot(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);

    if (enabled) {
      const user = await User.findById(req.userId).select('subscriptionTier').lean().catch(() => null);
      const plan = resolvePlanForTier(user?.subscriptionTier);
      if (!plan.limits.allowAutonomousSubmission) {
        res.status(403).json({
          success: false,
          message: 'Autonomous autopilot requires a Starter, Pro, or Premium plan.',
        });
        return;
      }
    }

    const settings = await AutomationSettings.findOneAndUpdate(
      { userId: req.userId },
      { $set: { enabled } },
      { upsert: true, new: true }
    );

    if (enabled && !autopilotService.getStatus().isRunning) {
      autopilotService.startAutopilotLoop();
    }

    res.json({
      success: true,
      message: `Autopilot ${enabled ? 'enabled' : 'paused'} for your account.`,
      autopilot: {
        ...autopilotService.getStatus(),
        userEnabled: settings.enabled,
      },
    });
  }

  public static async stopAllTasks(req: AuthenticatedRequest, res: Response): Promise<void> {
    const userId = req.userId!;
    await AutomationSettings.findOneAndUpdate(
      { userId },
      { $set: { enabled: false } },
      { upsert: true }
    );
    const canceledCount = await queueService.cancelUserPendingTasks(userId);
    if (req.user?.role === 'admin') {
      autopilotService.stopAutopilotLoop();
    }

    res.json({
      success: true,
      message: `Autopilot stopped and ${canceledCount} pending background task(s) canceled.`,
      canceledCount,
    });
  }
}
