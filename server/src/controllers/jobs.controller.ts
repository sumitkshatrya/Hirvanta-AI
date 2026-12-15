import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Job } from '../models/Job';
import { AutomationSettings } from '../models/AutomationSettings';
import { CandidateProfile } from '../models/CandidateProfile';
import { BackgroundTask } from '../models/BackgroundTask';
import { Application } from '../models/Application';
import { JobSourceHealth } from '../models/JobSourceHealth';
import { Company } from '../models/Company';
import { JobSearchPreference } from '../models/JobSearchPreference';
import { JobDiscoveryService } from '../services/JobDiscoveryService';
import { AutonomousHunterService } from '../services/AutonomousHunterService';
import { QueueService } from '../services/QueueService';
import { JobQuerySchema, JobSearchPreferenceSchema, QUEUE_NAMES } from '@hirvanta/shared';
import { AuthenticatedRequest } from '../middleware/auth';
import { logger } from '../utils/logger';

const discoveryService = new JobDiscoveryService();
const autopilotService = AutonomousHunterService.getInstance();
const queueService = QueueService.getInstance();

export class JobsController {
  public static async listJobs(req: Request, res: Response): Promise<void> {
    const query = JobQuerySchema.parse(req.query);

    const filter: Record<string, any> = { isExpired: false };
    const andClauses: any[] = [];

    if (query.query) {
      const escaped = query.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      andClauses.push({
        $or: [
          { title: { $regex: escaped, $options: 'i' } },
          { company: { $regex: escaped, $options: 'i' } },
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
          $or: skillTokens.map((sk) => {
            const esc = sk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return { skillsRequired: { $regex: esc, $options: 'i' } };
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

    if (query.source) {
      filter.source = query.source;
    }

    if (andClauses.length > 0) {
      filter.$and = andClauses;
    }

    const [total, jobs] = await Promise.all([
      Job.countDocuments(filter),
      Job.find(filter)
        .select('-rawData -description -requirements -benefits -embedding')
        .sort({ employerVerified: -1, discoveredAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean(),
    ]);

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

  public static async getSourceHealth(_req: AuthenticatedRequest, res: Response): Promise<void> {
    const health = await JobSourceHealth.find().sort({ source: 1 }).lean();
    res.json({ success: true, sources: health });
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
    const preferences = await JobSearchPreference.find({ userId: req.userId })
      .sort({ isDefault: -1, updatedAt: -1 })
      .lean();
    res.json({ success: true, preferences });
  }

  public static async saveSearchPreference(req: AuthenticatedRequest, res: Response): Promise<void> {
    const validated = JobSearchPreferenceSchema.parse(req.body);
    if (validated.isDefault) {
      await JobSearchPreference.updateMany({ userId: req.userId }, { $set: { isDefault: false } });
    }
    const preference = await JobSearchPreference.findOneAndUpdate(
      { userId: req.userId, name: validated.name },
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

    res.json({ success: true, job });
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
    res.json({
      success: true,
      verification: result,
      job,
    });
  }

  public static async triggerDiscovery(req: AuthenticatedRequest, res: Response): Promise<void> {
    const [settings, profile] = await Promise.all([
      req.userId ? AutomationSettings.findOne({ userId: req.userId }).lean() : null,
      req.userId ? CandidateProfile.findOne({ userId: req.userId }).select('currentLocation preferences').lean() : null,
    ]);

    const approved = settings?.approvedSources?.length ? (settings.approvedSources as any) : undefined;
    const searchPrefs = {
      keywords: profile?.preferences?.desiredJobTitles?.[0],
      location: profile?.preferences?.desiredCountries?.[0] || profile?.currentLocation,
    };

    const result = await discoveryService.discoverAllJobs(approved, searchPrefs);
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
        lastUserRunAt: settings?.lastAutonomousRunAt || engineStatus.lastRunAt,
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
    const queueHealth = await queueService.getBackendHealth();

    if (queueHealth.redisConnected) {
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
    const enabled = Boolean(req.body?.enabled);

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
