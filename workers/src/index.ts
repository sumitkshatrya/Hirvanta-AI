import dns from 'dns';
try {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
} catch {
  // Ignore
}

import mongoose from 'mongoose';
import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import { config } from './config';
import { BackgroundTask, IBackgroundTaskDocument } from './models/BackgroundTask';
import { QUEUE_NAMES } from '@hirvanta/shared';
import {
  AgentOrchestratorService,
  ApplicationGenerationService,
  ApplicationSubmissionService,
  AutonomousHunterService,
  EmailMonitoringService,
  JobDiscoveryService,
  JobMatchingService,
  QueueService,
  RecruiterOutreachService,
  WhatsAppBusinessService,
} from '@hirvanta/server/dist/services';
import {
  Application,
  AutomationSettings,
  CandidateProfile,
  Job,
  Notification,
} from '@hirvanta/server/dist/models';

const logger = {
  info: (msg: string, ...args: any[]) => console.log(`[WORKER-INFO] [${new Date().toISOString()}] ${msg}`, ...args),
  warn: (msg: string, ...args: any[]) => console.warn(`[WORKER-WARN] [${new Date().toISOString()}] ${msg}`, ...args),
  error: (msg: string, ...args: any[]) => console.error(`[WORKER-ERROR] [${new Date().toISOString()}] ${msg}`, ...args),
  debug: (msg: string, ...args: any[]) => console.debug(`[WORKER-DEBUG] [${new Date().toISOString()}] ${msg}`, ...args),
};

const workerId = `worker-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
let isRunning = true;
const bullWorkers: Worker[] = [];
let redisClient: IORedis | null = null;

/**
 * Executes real business logic for every queue task.
 */
export async function executeQueueTask(queueName: string, data: Record<string, any>): Promise<void> {
  const orchestrator = AgentOrchestratorService.getInstance();
  const discoveryService = new JobDiscoveryService();
  const matchingService = new JobMatchingService();
  const generationService = new ApplicationGenerationService();
  const submissionService = new ApplicationSubmissionService();
  const emailMonitoring = new EmailMonitoringService();
  const recruiterService = new RecruiterOutreachService();
  const whatsAppService = new WhatsAppBusinessService();

  switch (queueName) {
    case QUEUE_NAMES.JOB_DISCOVERY: {
      if (data?.autopilotCycle) {
        await AutonomousHunterService.getInstance().executeAutonomousCycle(data?.userId);
        if (typeof data?.recurringIntervalMs === 'number' && data.recurringIntervalMs > 0) {
          await QueueService.getInstance().addJob(
            QUEUE_NAMES.JOB_DISCOVERY,
            'autonomous-autopilot-cycle',
            { autopilotCycle: true, recurringIntervalMs: data.recurringIntervalMs },
            { delay: data.recurringIntervalMs, jobId: 'autopilot:global-cycle', allowSelfReschedule: true }
          );
        }
      } else {
        const approved = Array.isArray(data?.approvedSources) ? data.approvedSources : undefined;
        await discoveryService.discoverAllJobs(approved);
      }
      break;
    }

    case QUEUE_NAMES.JOB_VERIFICATION: {
      await discoveryService.verifyActiveListingsBatch(data?.limit || 25);
      break;
    }

    case QUEUE_NAMES.JOB_MATCHING: {
      if (data?.userId && data?.jobId) {
        const [profile, job, settings] = await Promise.all([
          CandidateProfile.findOne({ userId: data.userId }),
          Job.findById(data.jobId),
          AutomationSettings.findOne({ userId: data.userId }),
        ]);
        if (profile && job) {
          await matchingService.evaluateMatch(profile, job, settings);
        }
      } else if (data?.userId) {
        await orchestrator.runJobMatchingAgent(data.userId, data?.limit || 50);
      }
      break;
    }

    case QUEUE_NAMES.APPLICATION_GENERATION:
    case QUEUE_NAMES.APPLICATION_PREPARATION:
    case QUEUE_NAMES.COVER_LETTER_GENERATION: {
      if (data?.userId && data?.jobId) {
        const [profile, job] = await Promise.all([
          CandidateProfile.findOne({ userId: data.userId }),
          Job.findById(data.jobId),
        ]);
        if (profile && job) {
          await generationService.generateApplicationPackage(
            profile,
            job,
            data?.submissionMethod || 'playwright_browser'
          );
        }
      }
      break;
    }

    case QUEUE_NAMES.APPLICATION_SUBMISSION: {
      if (!data?.applicationId) {
        throw new Error('applicationId is required for application-submission task');
      }
      await submissionService.submitApplication(data.applicationId, {
        dryRun: Boolean(data?.dryRun),
      });
      break;
    }

    case QUEUE_NAMES.RECRUITER_DISCOVERY: {
      if (data?.userId && data?.company) {
        await recruiterService.discoverRecruiterContacts(
          data.userId,
          data.company,
          data.jobTitle || 'Software Engineer'
        );
      }
      break;
    }

    case QUEUE_NAMES.EMAIL_OUTREACH: {
      if (data?.userId && data?.recruiterId) {
        await recruiterService.sendOutreachMessage(data.userId, data.recruiterId, data.jobId);
      }
      break;
    }

    case QUEUE_NAMES.WHATSAPP_OUTREACH: {
      if (data?.userId && data?.recipientPhone) {
        const res = await whatsAppService.sendTemplateMessage(data.userId, {
          recipientPhone: data.recipientPhone,
          templateName: data.templateName || 'application_submitted_alert',
          parameters: data.parameters || [],
        });
        if (!res.success) {
          throw new Error(res.error || 'WhatsApp dispatch failed');
        }
      }
      break;
    }

    case QUEUE_NAMES.EMAIL_MONITORING:
    case QUEUE_NAMES.INTERVIEW_DETECTION: {
      if (data?.userId) {
        await emailMonitoring.syncUserGmailInbox(data.userId);
      }
      break;
    }

    case QUEUE_NAMES.NOTIFICATIONS: {
      if (data?.userId && data?.title && data?.message) {
        await Notification.create({
          userId: data.userId,
          title: data.title,
          message: data.message,
          type: data.type || 'info',
          link: data.link,
          metadata: data.metadata,
        });
      }
      break;
    }

    case QUEUE_NAMES.ANALYTICS: {
      if (data?.userId) {
        await orchestrator.runCareerAnalyticsAgent(data.userId);
      }
      break;
    }

    case QUEUE_NAMES.APPLICATION_TRACKING: {
      if (data?.applicationId) {
        await Application.findById(data.applicationId);
      }
      break;
    }

    case QUEUE_NAMES.RESUME_PROCESSING: {
      if (data?.rawText) {
        await orchestrator.runResumeIntelligenceAgent(data.rawText, data?.userId);
      }
      break;
    }

    default:
      logger.warn(`Unhandled queue task type: ${queueName}`);
      break;
  }
}

async function processNextMongoTask(): Promise<boolean> {
  try {
    const task = await BackgroundTask.findOneAndUpdate(
      {
        status: 'pending',
        dispatchBackend: { $ne: 'bullmq' },
        runAt: { $lte: new Date() },
      },
      {
        $set: {
          status: 'processing',
          lockedAt: new Date(),
          lockedBy: workerId,
        },
        $inc: { attempts: 1 },
      },
      { sort: { runAt: 1, createdAt: 1 }, new: true }
    );

    if (!task) return false;

    logger.info(`[${task.queueName}] Executing task: ${task.jobName} (ID: ${task._id})`);

    try {
      await executeQueueTask(task.queueName, task.data || {});
      task.status = 'completed';
      task.completedAt = new Date();
      await task.save();
      logger.info(`[${task.queueName}] Completed task: ${task.jobName} (ID: ${task._id})`);
    } catch (err: any) {
      logger.error(`[${task.queueName}] Failed task ${task.jobName}: ${err.message}`);
      if (task.attempts < task.maxAttempts) {
        const backoffMs = Math.pow(2, task.attempts) * 5000;
        task.status = 'pending';
        task.lastError = err.message;
        task.runAt = new Date(Date.now() + backoffMs);
        await task.save();
      } else {
        await QueueService.getInstance().moveToDeadLetter(task._id.toString(), err.message);
      }
    }

    return true;
  } catch (err: any) {
    logger.debug(`MongoDB task loop notice: ${err.message}`);
    return false;
  }
}

async function releaseStaleTasks(): Promise<void> {
  try {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    const retryableResult = await BackgroundTask.updateMany(
      {
        status: 'processing',
        lockedAt: { $lt: fiveMinutesAgo },
        $expr: { $lt: ['$attempts', '$maxAttempts'] },
      },
      { $set: { status: 'pending', lockedBy: undefined } }
    );
    if (retryableResult.modifiedCount > 0) {
      logger.warn(`Released ${retryableResult.modifiedCount} stale locked tasks back to queue.`);
    }

    const exhaustedResult = await BackgroundTask.updateMany(
      {
        status: 'processing',
        lockedAt: { $lt: fiveMinutesAgo },
        $expr: { $gte: ['$attempts', '$maxAttempts'] },
      },
      {
        $set: {
          status: 'dead_letter',
          lockedBy: undefined,
          lastError: 'Task exhausted maxAttempts while locked/stalled.',
        },
      }
    );
    if (exhaustedResult.modifiedCount > 0) {
      logger.warn(`Moved ${exhaustedResult.modifiedCount} exhausted stale tasks to dead_letter.`);
    }
  } catch (err: any) {
    logger.debug(`Stale lock cleanup notice: ${err.message}`);
  }
}

async function startBullMQWorkers(): Promise<boolean> {
  const shouldUseRedis = Boolean(config.redis.url || process.env.REDIS_HOST || config.env === 'production');
  if (!shouldUseRedis) return false;

  try {
    const connOpts: any = config.redis.url
      ? config.redis.url
      : {
          host: config.redis.host,
          port: config.redis.port,
          password: config.redis.password,
        };

    redisClient = new IORedis(connOpts, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
      lazyConnect: true,
      retryStrategy: (times) => (times > 3 ? null : Math.min(times * 500, 2000)),
    });

    redisClient.on('error', (err) => {
      logger.warn(`BullMQ Redis client error: ${err.message}`);
    });

    await redisClient.connect();

    for (const queueName of Object.values(QUEUE_NAMES)) {
      const worker = new Worker(
        queueName,
        async (job) => {
          const taskId = job.data?.taskId;
          if (taskId) {
            const locked = await BackgroundTask.findOneAndUpdate(
              { _id: taskId, status: { $nin: ['canceled', 'completed', 'dead_letter'] } },
              {
                status: 'processing',
                lockedAt: new Date(),
                lockedBy: workerId,
                $inc: { attempts: 1 },
              },
              { new: true }
            ).catch(() => null);
            if (!locked) {
              const existing = await BackgroundTask.findById(taskId).select('status').lean().catch(() => null);
              if (existing && ['canceled', 'completed', 'dead_letter'].includes(existing.status)) {
                logger.info(`[BullMQ:${queueName}] Skipping ${existing.status} task ${taskId}`);
                return;
              }
            }
          }
          await executeQueueTask(queueName, job.data || {});
          if (taskId) {
            await BackgroundTask.findOneAndUpdate(
              { _id: taskId, status: { $ne: 'canceled' } },
              {
                status: 'completed',
                completedAt: new Date(),
              }
            ).catch(() => {});
          }
        },
        {
          connection: redisClient as any,
          concurrency: config.concurrency,
        }
      );

      worker.on('failed', async (job, err) => {
        logger.error(`[BullMQ:${queueName}] Job ${job?.id} failed: ${err.message}`);
        const taskId = job?.data?.taskId;
        if (taskId && job && job.attemptsMade >= (job.opts.attempts || 3)) {
          await QueueService.getInstance().moveToDeadLetter(taskId, err.message);
        }
      });

      worker.on('error', (err) => {
        logger.error(`[BullMQ:${queueName}] Worker error: ${err.message}`);
      });

      bullWorkers.push(worker);
    }

    logger.info(`Started ${bullWorkers.length} BullMQ Redis workers (concurrency=${config.concurrency}).`);
    return true;
  } catch (err: any) {
    logger.warn(`BullMQ Redis unavailable (${err.message}); falling back to MongoDB queue polling.`);
    return false;
  }
}

async function main() {
  logger.info(`Initializing Hirvanta AI Dedicated Background Worker Engine (${workerId})...`);

  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 15000 });
  logger.info('Worker cluster connected to MongoDB database successfully.');
  await QueueService.getInstance().waitUntilReady();

  const redisActive = await startBullMQWorkers();
  const staleInterval = setInterval(releaseStaleTasks, 60000);

  if (!redisActive) {
    logger.info('Worker cluster active on MongoDB Persistent Queue with atomic distributed locking.');
    while (isRunning) {
      let hadWork = false;
      for (let i = 0; i < config.concurrency; i++) {
        const processed = await processNextMongoTask();
        if (processed) hadWork = true;
      }
      if (!hadWork) {
        await new Promise((resolve) => setTimeout(resolve, config.pollIntervalMs));
      }
    }
  } else {
    // Keep alive while BullMQ workers process events, also drain any MongoDB-only pending tasks
    while (isRunning) {
      await processNextMongoTask();
      await new Promise((resolve) => setTimeout(resolve, 10000));
    }
  }

  clearInterval(staleInterval);
}

const shutdown = async () => {
  logger.info('Shutting down background workers gracefully...');
  isRunning = false;
  for (const w of bullWorkers) {
    await w.close().catch(() => {});
  }
  await QueueService.getInstance().shutdown().catch(() => {});
  if (redisClient) {
    await redisClient.quit().catch(() => {});
  }
  await mongoose.disconnect();
  logger.info('All workers terminated cleanly.');
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

if (process.env.NODE_ENV !== 'test') {
  main().catch((err) => {
    logger.error('Worker bootstrap fatal error:', err);
    process.exit(1);
  });
}
