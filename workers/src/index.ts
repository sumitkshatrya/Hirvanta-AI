import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { prepareMongoDns } from '@hirvanta/server/dist/utils/mongoDns';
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
let mongoPolling: Promise<void[]> | undefined;
let redisClient: IORedis | null = null;

/**
 * Executes real business logic for every queue task.
 */
export async function executeQueueTask(queueName: string, data: Record<string, any>): Promise<void> {
  const required: Record<string, string[]> = {
    [QUEUE_NAMES.JOB_MATCHING]: ['userId'],
    [QUEUE_NAMES.APPLICATION_GENERATION]: ['userId', 'jobId'],
    [QUEUE_NAMES.APPLICATION_PREPARATION]: ['userId', 'jobId'],
    [QUEUE_NAMES.COVER_LETTER_GENERATION]: ['userId', 'jobId'],
    [QUEUE_NAMES.APPLICATION_SUBMISSION]: ['applicationId'],
    [QUEUE_NAMES.RECRUITER_DISCOVERY]: ['userId', 'company'],
    [QUEUE_NAMES.EMAIL_OUTREACH]: ['userId', 'recruiterId'],
    [QUEUE_NAMES.WHATSAPP_OUTREACH]: ['userId', 'recipientPhone'],
    [QUEUE_NAMES.EMAIL_MONITORING]: ['userId'],
    [QUEUE_NAMES.INTERVIEW_DETECTION]: ['userId'],
    [QUEUE_NAMES.NOTIFICATIONS]: ['userId', 'title', 'message'],
    [QUEUE_NAMES.ANALYTICS]: ['userId'],
    [QUEUE_NAMES.APPLICATION_TRACKING]: ['applicationId'],
    [QUEUE_NAMES.RESUME_PROCESSING]: ['rawText'],
  };
  if (!Object.values(QUEUE_NAMES).some(name => name === queueName)) throw new Error('Unknown queue: ' + queueName);
  for (const key of required[queueName] || []) {
    if (typeof data?.[key] !== 'string' || !data[key].trim()) throw new Error(key + ' is required for ' + queueName);
  }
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
        // Legacy global schedules are superseded by the API's lease-guarded timer.
        if (!data.userId && data.recurringIntervalMs) return;
        if (typeof data.userId !== 'string' || !data.userId.trim()) throw new Error('userId is required for manual autopilot');
        await AutonomousHunterService.getInstance().executeAutonomousCycle(data.userId);
      } else {
        const approved = Array.isArray(data?.approvedSources) ? data.approvedSources : undefined;
        if (data?.userId) await discoveryService.discoverForUser(data.userId, approved);
        else await discoveryService.discoverAllJobs(approved);
      }
      break;
    }

    case QUEUE_NAMES.JOB_VERIFICATION: {
      await discoveryService.verifyActiveListingsBatch(data?.limit || 25);
      break;
    }

    case QUEUE_NAMES.JOB_MATCHING: {
      if (data.jobId) {
        const [profile, job, settings] = await Promise.all([
          CandidateProfile.findOne({ userId: data.userId }),
          Job.findById(data.jobId),
          AutomationSettings.findOne({ userId: data.userId }),
        ]);
        if (!profile || !job) throw new Error('Missing profile or job');
        await matchingService.evaluateMatch(profile, job, settings);
      } else {
        await orchestrator.runJobMatchingAgent(data.userId, data?.limit || 50);
      }
      break;
    }

    case QUEUE_NAMES.APPLICATION_GENERATION:
    case QUEUE_NAMES.APPLICATION_PREPARATION:
    case QUEUE_NAMES.COVER_LETTER_GENERATION: {
      const [profile, job] = await Promise.all([
        CandidateProfile.findOne({ userId: data.userId }),
        Job.findById(data.jobId),
      ]);
      if (!profile || !job) throw new Error('Missing profile or job');
      await generationService.generateApplicationPackage(
        profile,
        job,
        data.submissionMethod || 'playwright_browser'
      );
      break;
    }

    case QUEUE_NAMES.APPLICATION_SUBMISSION: {
      await submissionService.submitApplication(data.applicationId, {
        dryRun: Boolean(data?.dryRun),
      });
      break;
    }

    case QUEUE_NAMES.RECRUITER_DISCOVERY: {
      await recruiterService.discoverRecruiterContacts(
        data.userId,
        data.company,
        data.jobTitle || 'Software Engineer'
      );
      break;
    }

    case QUEUE_NAMES.EMAIL_OUTREACH: {
      await recruiterService.sendOutreachMessage(data.userId, data.recruiterId, data.jobId);
      break;
    }

    case QUEUE_NAMES.WHATSAPP_OUTREACH: {
      const res = await whatsAppService.sendTemplateMessage(data.userId, {
        recipientPhone: data.recipientPhone,
        templateName: data.templateName || 'application_submitted_alert',
        parameters: data.parameters || [],
      });
      if (!res.success) {
        throw new Error(res.error || 'WhatsApp dispatch failed');
      }
      break;
    }

    case QUEUE_NAMES.EMAIL_MONITORING:
    case QUEUE_NAMES.INTERVIEW_DETECTION: {
      await emailMonitoring.syncUserGmailInbox(data.userId);
      break;
    }

    case QUEUE_NAMES.NOTIFICATIONS: {
      await Notification.create({
        userId: data.userId,
        title: data.title,
        message: data.message,
        type: data.type || 'info',
        link: data.link,
        metadata: data.metadata,
      });
      break;
    }

    case QUEUE_NAMES.ANALYTICS: {
      await orchestrator.runCareerAnalyticsAgent(data.userId);
      break;
    }

    case QUEUE_NAMES.APPLICATION_TRACKING: {
      const application = await Application.findById(data.applicationId).select('userId').lean();
      if (!application || (data.userId && String(application.userId) !== data.userId)) {
        throw new Error('Application unavailable for tracking');
      }
      // Reconcile employer replies through the existing inbox matching service.
      await emailMonitoring.syncUserGmailInbox(String(application.userId));
      break;
    }

    case QUEUE_NAMES.RESUME_PROCESSING: {
      await orchestrator.runResumeIntelligenceAgent(data.rawText, data?.userId);
      break;
    }

    default:
      throw new Error('Unhandled queue: ' + queueName);
  }
}

async function runClaimedTask(task: IBackgroundTaskDocument, owner: string, bull = false) {
  const filter = { _id: task._id, status: 'processing' as const, lockedBy: owner };
  const unlock = { lockedAt: 1, lockedBy: 1 };
  const heartbeat = setInterval(() => {
    BackgroundTask.updateOne(filter, { $set: { lockedAt: new Date() } })
      .catch(err => logger.warn('Task heartbeat failed', err.message));
  }, 30000);
  try {
    try {
      await executeQueueTask(task.queueName, task.data || {});
    } catch (err: any) {
      logger.error('Task failed', task._id, err.message);
      if (task.attempts >= task.maxAttempts) {
        await QueueService.getInstance().moveToDeadLetter(String(task._id), err.message, owner);
      } else {
        const runAt = new Date(Date.now() + Math.pow(2, task.attempts) * 5000);
        await BackgroundTask.updateOne(filter, {
          $set: { status: 'pending', lastError: err.message, runAt },
          $unset: unlock,
        });
      }
      if (bull) throw err;
      return;
    }
    await BackgroundTask.updateOne(filter, {
      $set: { status: 'completed', completedAt: new Date() },
      $unset: unlock,
    });
  } finally {
    clearInterval(heartbeat);
  }
}

export async function processBullTask(queueName: string, data: Record<string, any>) {
  const taskId = data?.taskId;
  if (!taskId) {
    if (data?.autopilotCycle && !data.userId && queueName === QUEUE_NAMES.JOB_DISCOVERY) return;
    throw new Error('Missing taskId');
  }
  const owner = workerId + ':' + randomUUID();
  const task = await BackgroundTask.findOneAndUpdate(
    { _id: taskId, queueName, dispatchBackend: 'bullmq', status: 'pending' },
    { $set: { status: 'processing', lockedAt: new Date(), lockedBy: owner }, $inc: { attempts: 1 } },
    { new: true }
  );
  if (!task) {
    const existing = await BackgroundTask.findById(taskId).select('status dispatchBackend').lean();
    if (existing && (existing.dispatchBackend === 'mongodb' ||
      ['canceled', 'completed', 'dead_letter'].includes(existing.status))) return;
    throw new Error('Could not claim task ' + taskId);
  }
  await runClaimedTask(task, owner, true);
}

async function processNextMongoTask(): Promise<boolean> {
  try {
    const owner = workerId + ':' + randomUUID();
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
          lockedBy: owner,
        },
        $inc: { attempts: 1 },
      },
      { sort: { runAt: 1, createdAt: 1 }, new: true }
    );

    if (!task) return false;

    await runClaimedTask(task, owner);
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
      { $set: { status: 'pending', dispatchBackend: 'mongodb' }, $unset: { lockedBy: 1, lockedAt: 1 } }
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
  const shouldUseRedis = Boolean(config.redis.url || process.env.REDIS_HOST);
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
        async (job) => processBullTask(queueName, job.data),
        {
          connection: redisClient as any,
          concurrency: config.concurrency,
        }
      );

      worker.on('failed', async (job, err) => {
        logger.error(`[BullMQ:${queueName}] Job ${job?.id} failed: ${err.message}`);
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

  await prepareMongoDns(config.mongoUri);
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 15000 });
  if (process.env.AUTOPILOT_OWNER === 'worker') {
    AutonomousHunterService.getInstance().startAutopilotLoop(10 * 60 * 1000);
  }
  logger.info('Worker cluster connected to MongoDB database successfully.');
  await QueueService.getInstance().waitUntilReady();

  const redisActive = await startBullMQWorkers();
  const staleInterval = setInterval(releaseStaleTasks, 60000);

  logger.info(redisActive ? 'BullMQ and MongoDB polling active.' : 'MongoDB polling active.');
  const poll = async () => {
    while (isRunning) {
      if (!(await processNextMongoTask())) {
        await new Promise(resolve => setTimeout(resolve, config.pollIntervalMs));
      }
    }
  };
  mongoPolling = Promise.all(Array.from({ length: config.concurrency }, poll));
  await mongoPolling;

  clearInterval(staleInterval);
}

const shutdown = async () => {
  if (process.env.AUTOPILOT_OWNER === 'worker') AutonomousHunterService.getInstance().stopAutopilotLoop();
  logger.info('Shutting down background workers gracefully...');
  isRunning = false;
  for (const w of bullWorkers) {
    await w.close().catch(() => {});
  }
  await mongoPolling;
  await QueueService.getInstance().shutdown().catch(() => {});
  if (redisClient) {
    await redisClient.quit().catch(() => {});
  }
  await mongoose.disconnect();
  logger.info('All workers terminated cleanly.');
  process.exit(0);
};

if (process.env.NODE_ENV !== 'test') {
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  main().catch((err) => {
    logger.error('Worker bootstrap fatal error:', err);
    process.exit(1);
  });
}
