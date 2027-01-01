import { resolveSearch } from './savedSearch';
import mongoose from 'mongoose';
import { JobDiscoveryService } from './JobDiscoveryService';
import { JobMatchingService } from './JobMatchingService';
import { ApplicationGenerationService } from './ApplicationGenerationService';
import { ApplicationSubmissionService } from './ApplicationSubmissionService';
import { EmailMonitoringService } from './EmailMonitoringService';
import { CandidateProfile } from '../models/CandidateProfile';
import { AutomationSettings, IAutomationSettingsDocument } from '../models/AutomationSettings';
import { Job } from '../models/Job';
import { Application } from '../models/Application';
import { Notification } from '../models/Notification';
import { EmailAccount } from '../models/EmailAccount';
import { WhatsAppAccount } from '../models/WhatsAppAccount';
import { SchedulerState } from '../models/SchedulerState';
import { EmailNotificationService } from './EmailNotificationService';
import { WhatsAppBusinessService } from './WhatsAppBusinessService';
import { QueueService } from './QueueService';
import { PLAN_CATALOG } from './BillingService';
import { User } from '../models/User';
import { logger } from '../utils/logger';
import { assessJobRisk } from './jobRiskScreening';
import { QUEUE_NAMES, SubmissionMethod } from '@hirvanta/shared';

export interface AutopilotStats {
  isRunning: boolean;
  lastRunAt: Date | null;
  nextRunAt: Date | null;
  currentTask: string | null;
  totalCyclesExecuted: number;
  totalAutonomousApplicationsSubmitted: number;
  lastError: string | null;
}

export class AutonomousHunterService {
  private static instance: AutonomousHunterService;
  private readonly instanceId = `hunter-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  private readonly schedulerKey = 'autonomous_hunter';
  private discoveryService: JobDiscoveryService;
  private matchingService: JobMatchingService;
  private generationService: ApplicationGenerationService;
  private submissionService: ApplicationSubmissionService;
  private emailMonitoringService: EmailMonitoringService;
  private whatsAppService: WhatsAppBusinessService;

  private isRunning: boolean = false;
  private isCycleInProgress: boolean = false;
  private activeUserCycles: Set<string> = new Set();
  private timer: NodeJS.Timeout | null = null;
  private intervalMs: number = 10 * 60 * 1000;
  private stats: AutopilotStats = {
    isRunning: false,
    lastRunAt: null,
    nextRunAt: null,
    currentTask: null,
    totalCyclesExecuted: 0,
    totalAutonomousApplicationsSubmitted: 0,
    lastError: null,
  };

  private constructor() {
    this.discoveryService = new JobDiscoveryService();
    this.matchingService = new JobMatchingService();
    this.generationService = new ApplicationGenerationService();
    this.submissionService = new ApplicationSubmissionService();
    this.emailMonitoringService = new EmailMonitoringService();
    this.whatsAppService = new WhatsAppBusinessService();
  }

  public static getInstance(): AutonomousHunterService {
    if (!AutonomousHunterService.instance) {
      AutonomousHunterService.instance = new AutonomousHunterService();
    }
    return AutonomousHunterService.instance;
  }

  public startAutopilotLoop(customIntervalMs?: number): void {
    if (this.isRunning) {
      logger.info('Autonomous Job Hunter Autopilot scheduler is already active.');
      return;
    }

    if (customIntervalMs) {
      this.intervalMs = customIntervalMs;
    }

    this.isRunning = true;
    this.stats.isRunning = true;
    this.stats.nextRunAt = new Date(Date.now() + this.intervalMs);
    logger.info(`[AUTOPILOT] Registering durable distributed scheduler (Interval: ${this.intervalMs / 1000}s)`);

    // The chosen process owns the lease-guarded timer. Retire legacy Bull schedules.
    if (mongoose.connection.readyState === 1) {
      SchedulerState.findOneAndUpdate(
        { schedulerKey: this.schedulerKey },
        {
          $set: {
            isRunning: true,
            intervalMs: this.intervalMs,
            nextRunAt: this.stats.nextRunAt,
          },
        },
        { upsert: true }
      ).catch((err) => logger.debug(`SchedulerState persist notice: ${err.message}`));

      const queue = QueueService.getInstance();
      queue.waitUntilReady()
        .then(() => queue.removeRecurringJob(QUEUE_NAMES.JOB_DISCOVERY, 'autopilot:global-cycle'))
        .catch((err) => logger.warn(`Schedule cleanup failed: ${err.message}`));
    }

    setTimeout(() => {
      if (this.isRunning) {
        this.executeAutonomousCycle().catch((err) => {
          logger.warn(`Initial autopilot cycle notice: ${err.message}`);
        });
      }
    }, 5000);

    this.timer = setInterval(() => {
      this.executeAutonomousCycle().catch((err) => {
        logger.error(`Autopilot background execution error: ${err.message}`);
      });
    }, this.intervalMs);
  }

  public stopAutopilotLoop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.isRunning = false;
    this.stats.isRunning = false;
    this.stats.nextRunAt = null;
    this.stats.currentTask = null;

    if (mongoose.connection.readyState === 1) {
      SchedulerState.findOneAndUpdate(
        { schedulerKey: this.schedulerKey },
        {
          $set: {
            isRunning: false,
            nextRunAt: null,
            currentTask: null,
          },
        }
      ).catch(() => {});

      QueueService.getInstance()
        .removeRecurringJob(QUEUE_NAMES.JOB_DISCOVERY, 'autopilot:global-cycle')
        .catch(() => {});
    }

    logger.info('[AUTOPILOT] Autonomous Job Hunter scheduler paused.');
  }

  public getStatus(): AutopilotStats {
    return { ...this.stats };
  }

  public async getDurableStatus(): Promise<AutopilotStats> {
    if (mongoose.connection.readyState !== 1) {
      return this.getStatus();
    }
    const state = await SchedulerState.findOne({ schedulerKey: this.schedulerKey }).lean();
    if (!state) return this.getStatus();
    return {
      isRunning: state.isRunning || this.isRunning,
      lastRunAt: state.lastRunAt || this.stats.lastRunAt,
      nextRunAt: state.nextRunAt || this.stats.nextRunAt,
      currentTask: state.currentTask ?? this.stats.currentTask,
      totalCyclesExecuted: Math.max(state.totalCyclesExecuted || 0, this.stats.totalCyclesExecuted),
      totalAutonomousApplicationsSubmitted: Math.max(
        state.totalAutonomousApplicationsSubmitted || 0,
        this.stats.totalAutonomousApplicationsSubmitted
      ),
      lastError: state.lastError ?? this.stats.lastError,
    };
  }

  private async acquireGlobalLease(): Promise<boolean> {
    if (mongoose.connection.readyState !== 1) return false;
    const now = new Date();
    const leaseDurationMs = Math.max(this.intervalMs - 15000, 2 * 60 * 1000);
    const leaseExpiresAt = new Date(Date.now() + leaseDurationMs);

    const acquired = await SchedulerState.findOneAndUpdate(
      {
        schedulerKey: this.schedulerKey,
        $and: [
          { $or: [{ lastRunAt: null }, { lastRunAt: { $lte: new Date(now.getTime() - this.intervalMs + 1000) } }] },
          { $or: [{ leaseExpiresAt: null }, { leaseExpiresAt: { $lt: now } }] },
        ],
      },
      {
        $set: {
          leaseOwner: this.instanceId,
          leaseExpiresAt,
          lastRunAt: now,
          currentTask: 'Acquiring distributed autopilot cycle',
        },
        $inc: { totalCyclesExecuted: 1 },
      },
      { upsert: true, new: true }
    ).catch(() => null);

    return Boolean(acquired && acquired.leaseOwner === this.instanceId);
  }

  private async releaseGlobalLease(error?: string | null): Promise<void> {
    if (mongoose.connection.readyState !== 1) return;
    await SchedulerState.findOneAndUpdate(
      { schedulerKey: this.schedulerKey, leaseOwner: this.instanceId },
      {
        $set: {
          leaseOwner: null,
          leaseExpiresAt: null,
          currentTask: null,
          nextRunAt: this.isRunning ? new Date(Date.now() + this.intervalMs) : null,
          lastError: error || null,
        },
      }
    ).catch(() => {});
  }

  private isWithinWorkingHours(settings: IAutomationSettingsDocument): boolean {
    const wh = settings.workingHours;
    if (!wh || !wh.enabled) return true;

    try {
      const now = new Date();
      const hourStr = new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        hourCycle: 'h23',
        timeZone: wh.timezone || 'UTC',
      }).format(now);
      const currentHour = parseInt(hourStr, 10);
      if (wh.startHour <= wh.endHour) {
        return currentHour >= wh.startHour && currentHour <= wh.endHour;
      }
      return currentHour >= wh.startHour || currentHour <= wh.endHour;
    } catch {
      return false;
    }
  }

  /**
   * Executes one complete autonomous job discovery, verification, matching, and application cycle.
   * When targetUserId is provided, runs only for that user; otherwise runs for all enabled candidates.
   */
  public async executeAutonomousCycle(targetUserId?: string): Promise<{
    discovered: number;
    verified: number;
    evaluated: number;
    matched: number;
    applied: number;
    manualHandoffs: number;
  }> {
    if (process.env.AUTOPILOT_STOP === 'true') {
      return { discovered: 0, verified: 0, evaluated: 0, matched: 0, applied: 0, manualHandoffs: 0 };
    }
    if (targetUserId) {
      if (this.activeUserCycles.has(targetUserId)) {
        logger.info(`[AUTOPILOT] User cycle already in progress for ${targetUserId}, skipping.`);
        return { discovered: 0, verified: 0, evaluated: 0, matched: 0, applied: 0, manualHandoffs: 0 };
      }
      this.activeUserCycles.add(targetUserId);
    } else {
      if (this.isCycleInProgress) {
        logger.info('[AUTOPILOT] Cycle already in progress locally, skipping overlapping execution.');
        return { discovered: 0, verified: 0, evaluated: 0, matched: 0, applied: 0, manualHandoffs: 0 };
      }
      const leaseAcquired = await this.acquireGlobalLease();
      if (!leaseAcquired) {
        logger.info('[AUTOPILOT] Another worker/instance holds the distributed autopilot lease; skipping.');
        return { discovered: 0, verified: 0, evaluated: 0, matched: 0, applied: 0, manualHandoffs: 0 };
      }
      this.isCycleInProgress = true;
    }

    let leaseLost = false;
    const renewal = targetUserId ? undefined : setInterval(() => {
      SchedulerState.updateOne(
        { schedulerKey: this.schedulerKey, leaseOwner: this.instanceId },
        { $set: { leaseExpiresAt: new Date(Date.now() + 120000) } }
      ).then(result => { if (!result.matchedCount) leaseLost = true; })
        .catch(() => { leaseLost = true; logger.warn('Lease renewal failed'); });
    }, 30000);

    this.stats.lastRunAt = new Date();
    this.stats.totalCyclesExecuted += 1;
    this.stats.lastError = null;

    let discoveredCount = 0;
    let verifiedCount = 0;
    let evaluatedCount = 0;
    let matchedCount = 0;
    let appliedCount = 0;
    let handoffCount = 0;

    try {
      const completedQueries = new Set<string>();
      // 3. Load enabled candidates
      const profileFilter = targetUserId ? { userId: targetUserId } : {};
      const candidateProfiles = await CandidateProfile.find(profileFilter);

      if (candidateProfiles.length === 0) {
        this.stats.nextRunAt = new Date(Date.now() + this.intervalMs);
        this.stats.currentTask = null;
        return { discovered: discoveredCount, verified: verifiedCount, evaluated: 0, matched: 0, applied: 0, manualHandoffs: 0 };
      }

      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);

      for (const profile of candidateProfiles) {
        if (leaseLost || process.env.AUTOPILOT_STOP === 'true') break;
        try {
          let settings = await AutomationSettings.findOne({ userId: profile.userId });
          if (!settings) {
            settings = await AutomationSettings.create({
              userId: profile.userId,
              organizationId: profile.organizationId,
              enabled: false,
              autoApplyThreshold: 75,
              dailyApplicationLimit: 30,
              requireApprovalBeforeSubmit: false,
              notificationEmail: profile.email,
            });
          }

          if (!settings.enabled && !targetUserId) {
            continue;
          }

          if (!this.isWithinWorkingHours(settings)) {
            logger.info(`[AUTOPILOT] Outside configured working hours for ${profile.fullName}. Skipping.`);
            continue;
          }

          const search = await resolveSearch(profile.userId.toString());
          if (!search.configured || !search.sources.length || (!targetUserId && !search.enabled)) continue;
          const key = JSON.stringify([search.sources, search.keywords, search.location]);
          if (!completedQueries.has(key)) {
            const result = await this.discoveryService.discoverAllJobs(search.sources, search);
            discoveredCount += result.totalDiscovered;
            completedQueries.add(key);
            verifiedCount += (await this.discoveryService.verifyActiveListingsBatch(15)).checked;
          }

          // Sync user's Gmail inbox if connected & verified
          const gmailAccount = await EmailAccount.findOne({
            userId: profile.userId,
            provider: 'gmail',
            isActive: true,
            isVerified: true,
          });
          if (gmailAccount) {
            this.stats.currentTask = `Syncing recruiter replies for ${profile.fullName}`;
            await this.emailMonitoringService.syncUserGmailInbox(profile.userId.toString()).catch((err) => {
              logger.debug(`Gmail sync notice for ${profile.email}: ${err.message}`);
            });
          }

          // Enforce subscription plan entitlements & daily limits
          const userDoc =
            mongoose.connection.readyState === 1
              ? await User.findById(profile.userId).select('subscriptionTier').lean().catch(() => null)
              : null;
          const tierKey = (userDoc?.subscriptionTier || 'free') as keyof typeof PLAN_CATALOG;
          const plan = PLAN_CATALOG[tierKey] || PLAN_CATALOG.free;

          // Respect global daily application limit (count applications submitted/attempted today)
          const todayAppliedCount = await Application.countDocuments({
            userId: profile.userId,
            status: { $in: ['applied', 'submitting', 'under_review', 'interview', 'offer', 'rejected'] },
            submissionMethod: { $ne: 'manual_handoff' },
            'submissionResult.evidenceType': { $ne: 'manual_receipt' },
            $or: [
              { 'submissionResult.submittedAt': { $gte: startOfDay } },
              { lastAttemptAt: { $gte: startOfDay } },
              { createdAt: { $gte: startOfDay } },
            ],
          });

          const dailyLimit = Math.min(
            settings.dailyApplicationLimit || 30,
            plan.limits.maxDailyApplications
          );
          if (todayAppliedCount >= dailyLimit) {
            logger.info(`[AUTOPILOT] Daily limit (${dailyLimit}) reached for ${profile.fullName}.`);
            continue;
          }

          let candidateRemainingAllowance = dailyLimit - todayAppliedCount;

          const activeJobs = async function* () {
            const regions = search.indiaFirst ? ['India', { $ne: 'India' }] : [undefined];
            for (const country of regions) {
              yield* Job.find({
                isExpired: false,
                source: { $in: search.sources },
                ...search.filter,
                ...(country ? { country } : {}),
              }).sort({ discoveredAt: -1, _id: -1 }).cursor({ batchSize: 50 });
            }
          };

          const existingApplications = await Application.find({ userId: profile.userId }).select('jobId status');
          const appliedJobIdSet = new Set(existingApplications.map((app) => app.jobId.toString()));

          for await (const job of activeJobs()) {
            if (leaseLost || process.env.AUTOPILOT_STOP === 'true') break;
            if (candidateRemainingAllowance <= 0) break;
            if (appliedJobIdSet.has(job._id.toString())) continue;

            this.stats.currentTask = `Matching ${job.title} at ${job.company}`;
            evaluatedCount++;

            const matchResult = await this.matchingService.evaluateMatch(profile, job, settings);
            const threshold = settings.autoApplyThreshold || 75;

            if (matchResult.eligibility && matchResult.matchScore >= threshold) {
              matchedCount++;

              let submissionMethod: SubmissionMethod = 'playwright_browser';
              if (job.source === 'greenhouse') submissionMethod = 'greenhouse_api';
              else if (job.source === 'lever') submissionMethod = 'lever_api';
              else if (job.source === 'ashby') submissionMethod = 'ashby_api';
              else if (job.source === 'workable') submissionMethod = 'workable_api';

              // Only auto-submit if enabled, plan permits autonomous submission, AND requireApprovalBeforeSubmit is false
              const risk = assessJobRisk(job);
              if (
                process.env.ENABLE_PROVIDER_SUBMISSION === 'true' && !leaseLost && search.enabled && settings.enabled &&
                job.employerVerified && job.listingStatus === 'active' &&
                risk.status !== 'high_risk' && risk.status !== 'review_required' &&
                plan.limits.allowAutonomousSubmission &&
                !settings.requireApprovalBeforeSubmit
              ) {
                this.stats.currentTask = `Applying to ${job.title} at ${job.company}`;

                const app = await this.generationService.generateApplicationPackage(
                  profile,
                  job,
                  submissionMethod,
                  { approved: true }
                );
                app.notes = 'autopilot';
                await app.save();

                if (leaseLost) break;
                const submittedApp = await this.submissionService.submitApplication(app._id.toString());
                appliedJobIdSet.add(job._id.toString());

                if (submittedApp.status === 'applied') {
                  appliedCount++;
                  this.stats.totalAutonomousApplicationsSubmitted += 1;
                  if (mongoose.connection.readyState === 1) {
                    SchedulerState.updateOne(
                      { schedulerKey: this.schedulerKey },
                      { $inc: { totalAutonomousApplicationsSubmitted: 1 } }
                    ).catch(() => {});
                  }
                  candidateRemainingAllowance--;

                  const confirmation = submittedApp.submissionResult?.confirmationId || 'VERIFIED';
                  await Notification.create({
                    userId: profile.userId,
                    organizationId: profile.organizationId,
                    title: `Applied to ${job.company}`,
                    message: `Submitted ${job.title} (${matchResult.matchScore}% match). Confirmation: ${confirmation}`,
                    type: 'success',
                    link: `/applications?applicationId=${submittedApp._id}`,
                    metadata: {
                      applicationId: submittedApp._id,
                      jobId: job._id,
                      company: job.company,
                      title: job.title,
                      score: matchResult.matchScore,
                      confirmationId: confirmation,
                    },
                  });

                  // Send email alert only if enabled and email configured (strictly tenant-scoped)
                  const recipientEmail = settings.notificationEmail || profile.email;
                  if (settings.sendEmailAlerts && recipientEmail) {
                    await EmailNotificationService.getInstance()
                      .sendApplicationNotification({
                        userId: profile.userId.toString(),
                        recipientEmail,
                        candidateName: profile.fullName,
                        jobTitle: job.title,
                        company: job.company,
                        portal: job.source,
                        location: job.location,
                        matchScore: matchResult.matchScore,
                        confirmationId: confirmation,
                        applyUrl: job.applicationUrl,
                        appliedAt: new Date(),
                        companyLinkedinUrl: job.companyLinkedinUrl,
                        contactNumber: job.contactPhone || job.companyPhone,
                        companyWebsite: job.companyWebsite,
                        contactEmail: job.contactEmail,
                      })
                      .catch(() => {});
                  }

                  // Send WhatsApp alert only if enabled AND user has verified WhatsApp account
                  if (settings.sendWhatsAppAlerts && profile.phone) {
                    const waAccount = await WhatsAppAccount.findOne({
                      userId: profile.userId,
                      isActive: true,
                      isVerified: true,
                    });
                    if (waAccount) {
                      await this.whatsAppService
                        .sendTemplateMessage(profile.userId.toString(), {
                          recipientPhone: profile.phone,
                          templateName: 'application_submitted_alert',
                          parameters: [
                            { type: 'text', text: profile.fullName },
                            { type: 'text', text: job.title },
                            { type: 'text', text: job.company },
                            { type: 'text', text: `${matchResult.matchScore}%` },
                            { type: 'text', text: confirmation },
                          ],
                        })
                        .catch(() => {});
                    }
                  }
                } else if (submittedApp.status === 'manual_handoff') {
                  handoffCount++;
                  await Notification.create({
                    userId: profile.userId,
                    organizationId: profile.organizationId,
                    title: `Manual Handoff Needed: ${job.company}`,
                    message: submittedApp.handoffReason || `Complete ${job.title} application manually.`,
                    type: 'warning',
                    link: `/applications?applicationId=${submittedApp._id}`,
                    metadata: {
                      applicationId: submittedApp._id,
                      jobId: job._id,
                      handoffReason: submittedApp.handoffReason,
                    },
                  });
                }
              } else {
                // Generate draft package ready for user approval and count against cycle allowance
                await this.generationService.generateApplicationPackage(
                  profile,
                  job,
                  submissionMethod,
                  { approved: false }
                );
                appliedJobIdSet.add(job._id.toString());
                candidateRemainingAllowance--;
              }
            }
          }

          settings.lastAutonomousRunAt = new Date();
          await settings.save();
        } catch (profileErr: any) {
          logger.error(`Error processing autonomous cycle for candidate ${profile.fullName}: ${profileErr.message}`);
          this.stats.lastError = profileErr.message;
        }
      }
    } catch (cycleErr: any) {
      logger.error(`Error during autonomous hunting cycle execution: ${cycleErr.message}`);
      this.stats.lastError = cycleErr.message;
    } finally {
      clearInterval(renewal);
      if (targetUserId) {
        this.activeUserCycles.delete(targetUserId);
      } else {
        this.isCycleInProgress = false;
        this.stats.currentTask = null;
        this.stats.nextRunAt = this.isRunning ? new Date(Date.now() + this.intervalMs) : null;
        await this.releaseGlobalLease(this.stats.lastError);
      }
    }

    logger.info(
      `[AUTOPILOT] Cycle completed. Discovered: ${discoveredCount}, Verified: ${verifiedCount}, Evaluated: ${evaluatedCount}, Matched: ${matchedCount}, Applied: ${appliedCount}, Handoffs: ${handoffCount}`
    );

    return {
      discovered: discoveredCount,
      verified: verifiedCount,
      evaluated: evaluatedCount,
      matched: matchedCount,
      applied: appliedCount,
      manualHandoffs: handoffCount,
    };
  }
}
