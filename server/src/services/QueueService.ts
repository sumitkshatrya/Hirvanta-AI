import { EventEmitter } from 'events';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { BackgroundTask } from '../models/BackgroundTask';
import { config } from '../config';
import { QUEUE_NAMES } from '@hirvanta/shared';
import { logger } from '../utils/logger';

export interface QueueBackendHealth {
  redisConfigured: boolean;
  redisConnected: boolean;
  mode: 'bullmq_redis' | 'mongodb_persistent_queue';
  lastError?: string;
  queuesInitialized: number;
}

export class QueueService extends EventEmitter {
  private static instance: QueueService;
  private redisClient: IORedis | null = null;
  private redisConnected = false;
  private lastRedisError?: string;
  private queues: Map<string, Queue> = new Map();
  private dlq: Queue | null = null;
  private readyPromise: Promise<void> = Promise.resolve();

  private constructor() {
    super();
    this.initRedisQueues();
  }

  public static getInstance(): QueueService {
    if (!QueueService.instance) {
      QueueService.instance = new QueueService();
    }
    return QueueService.instance;
  }

  public async waitUntilReady(): Promise<void> {
    await this.readyPromise;
  }

  public async hasWorker(queueName: string): Promise<boolean> {
    const queue = this.queues.get(queueName);
    if (!this.redisConnected || !queue) return false;
    try {
      return (await queue.getWorkersCount()) > 0;
    } catch (error) {
      logger.warn('Could not verify worker availability. Using local execution.');
      return false;
    }
  }

  private initRedisQueues(): void {
    const shouldConnect = Boolean(
      config.redis.url || process.env.REDIS_HOST
    );

    if (!shouldConnect) {
      logger.debug('Redis not configured: skipping external Redis connection.');
      return;
    }

    try {
      const connectionOpts: any = config.redis.url
        ? config.redis.url
        : {
            host: config.redis.host,
            port: config.redis.port,
            password: config.redis.password,
          };

      this.redisClient = new IORedis(connectionOpts, {
        maxRetriesPerRequest: null,
        enableReadyCheck: true,
        lazyConnect: true,
        retryStrategy: (times) => {
          if (times > 3) return null; // Stop hammering if Redis isn't running locally
          return Math.min(times * 500, 2000);
        },
      });

      this.redisClient.on('ready', () => {
        this.redisConnected = true;
        this.lastRedisError = undefined;
        logger.info('QueueService connected to Redis for BullMQ distributed queues.');
      });

      this.redisClient.on('error', (err) => {
        this.redisConnected = false;
        this.lastRedisError = err.message;
      });

      this.redisClient.on('close', () => {
        this.redisConnected = false;
      });

      // Attempt non-blocking connection and track readiness promise
      this.readyPromise = this.redisClient
        .connect()
        .then(() => {
          for (const qName of Object.values(QUEUE_NAMES)) {
            const q = new Queue(qName, {
              connection: this.redisClient as any,
              defaultJobOptions: {
                attempts: 3,
                backoff: { type: 'exponential', delay: 5000 },
                removeOnComplete: { age: 24 * 3600, count: 500 },
                removeOnFail: false,
              },
            });
            this.queues.set(qName, q);
          }
          this.dlq = new Queue('dead-letter-queue', {
            connection: this.redisClient as any,
          });
        })
        .catch((err) => {
          this.redisConnected = false;
          this.lastRedisError = err.message;
          logger.warn(
            `Redis unavailable (${err.message}); QueueService operating on persistent MongoDB BackgroundTask queue.`
          );
        });
    } catch (err: any) {
      this.redisConnected = false;
      this.lastRedisError = err.message;
    }
  }

  /**
   * Adds a task with deduplication, retry policy, and persistent MongoDB tracking (+ BullMQ when Redis is active).
   */
  public async addJob(
    queueName: string,
    jobName: string,
    data: any,
    options?: {
      delay?: number;
      jobId?: string;
      maxAttempts?: number;
      userId?: string;
      allowSelfReschedule?: boolean;
    }
  ): Promise<{ id: string; backend: 'bullmq_redis' | 'mongodb'; deduplicated?: boolean }> {
    const runAt = options?.delay ? new Date(Date.now() + options.delay) : new Date();
    const dedupKey = options?.jobId;

    // Deduplication check against active/pending MongoDB tasks
    if (dedupKey) {
      const existing = await BackgroundTask.findOne({
        queueName,
        dedupKey,
        status: { $in: options?.allowSelfReschedule ? ['pending'] : ['pending', 'processing'] },
      });
      if (existing) {
        return {
          id: existing._id.toString(),
          backend: this.redisConnected ? 'bullmq_redis' : 'mongodb',
          deduplicated: true,
        };
      }
    }

    await this.readyPromise;
    const useBullMq = this.redisConnected && this.queues.has(queueName);
    const task = await BackgroundTask.create({
      queueName,
      jobName,
      userId: options?.userId || data?.userId,
      dedupKey,
      dispatchBackend: useBullMq ? 'bullmq' : 'mongodb',
      data: data || {},
      status: 'pending',
      attempts: 0,
      maxAttempts: options?.maxAttempts || 3,
      runAt,
    });

    if (useBullMq) {
      try {
        const queue = this.queues.get(queueName)!;
        await queue.add(
          jobName,
          { ...data, taskId: task._id.toString() },
          {
            jobId: task._id.toString(),
            delay: options?.delay,
            attempts: options?.maxAttempts || 3,
            backoff: { type: 'exponential', delay: 5000 },
          }
        );
        this.emit('task:added', task);
        return { id: task._id.toString(), backend: 'bullmq_redis' };
      } catch (err: any) {
        logger.warn(`BullMQ enqueue failed (${err.message}); falling back to MongoDB task polling.`);
        await BackgroundTask.updateOne({ _id: task._id }, { $set: { dispatchBackend: 'mongodb' } }).catch(() => {});
      }
    }

    this.emit('task:added', task);
    return { id: task._id.toString(), backend: 'mongodb' };
  }

  /**
   * Registers a durable recurring job via BullMQ repeat (when Redis connected) and/or MongoDB BackgroundTask.
   */
  public async scheduleRecurringJob(
    queueName: string,
    jobName: string,
    data: Record<string, any>,
    intervalMs: number,
    dedupKey: string
  ): Promise<{ backend: 'bullmq_redis' | 'mongodb'; scheduled: boolean }> {
    if (this.redisConnected && this.queues.has(queueName)) {
      const queue = this.queues.get(queueName)!;
      await queue.upsertJobScheduler(
        dedupKey,
        { every: intervalMs },
        { name: jobName, data }
      );
      return { backend: 'bullmq_redis', scheduled: true };
    }

    const existing = await BackgroundTask.findOne({
      queueName,
      dedupKey,
      status: { $in: ['pending', 'processing'] },
    });
    if (!existing) {
      await BackgroundTask.create({
        queueName,
        jobName,
        dedupKey,
        data: { ...data, recurringIntervalMs: intervalMs },
        status: 'pending',
        attempts: 0,
        maxAttempts: 3,
        runAt: new Date(Date.now() + 5000),
      });
    }
    return { backend: 'mongodb', scheduled: true };
  }

  /**
   * Cancels a recurring scheduled job from BullMQ and MongoDB BackgroundTask.
   */
  public async removeRecurringJob(queueName: string, dedupKey: string): Promise<void> {
    if (this.redisConnected && this.queues.has(queueName)) {
      const queue = this.queues.get(queueName)!;
      await queue.removeJobScheduler(dedupKey).catch(() => {});
    }
    await BackgroundTask.updateMany(
      { queueName, dedupKey, status: 'pending' },
      { $set: { status: 'canceled', lastError: 'Recurring schedule stopped' } }
    ).catch(() => {});
  }

  /**
   * Moves exhausted tasks to dead-letter state / DLQ
   */
  public async moveToDeadLetter(taskId: string, errorMessage: string, owner: string): Promise<void> {
    const task = await BackgroundTask.findOneAndUpdate(
      { _id: taskId, status: 'processing', lockedBy: owner },
      {
        $set: { status: 'dead_letter', lastError: errorMessage },
        $unset: { lockedAt: 1, lockedBy: 1 },
      },
      { new: true }
    );

    if (task && this.redisConnected && this.dlq) {
      await this.dlq.add(`${task.queueName}:${task.jobName}`, {
        originalTaskId: task._id.toString(),
        queueName: task.queueName,
        jobName: task.jobName,
        data: task.data,
        error: errorMessage,
        failedAt: new Date().toISOString(),
      });
    }
  }

  /**
   * Cancels pending tasks for a user (e.g. emergency stop)
   */
  public async cancelUserPendingTasks(userId: string): Promise<number> {
    const pendingTasks = await BackgroundTask.find({ userId, status: 'pending' })
      .select('_id queueName dedupKey dispatchBackend')
      .lean();

    if (this.redisConnected && pendingTasks.length > 0) {
      for (const t of pendingTasks) {
        if (t.dispatchBackend === 'bullmq' && this.queues.has(t.queueName)) {
          const q = this.queues.get(t.queueName)!;
          await q.remove(t._id.toString()).catch(() => {});
          if (t.dedupKey) {
            await q.remove(t.dedupKey).catch(() => {});
          }
        }
      }
    }

    const res = await BackgroundTask.updateMany(
      { userId, status: 'pending' },
      { $set: { status: 'canceled', lastError: 'Canceled by user stop-all command' } }
    );
    return res.modifiedCount || 0;
  }

  public async getBackendHealth(): Promise<QueueBackendHealth> {
    return {
      redisConfigured: Boolean(config.redis.url || process.env.REDIS_HOST),
      redisConnected: this.redisConnected,
      mode: this.redisConnected ? 'bullmq_redis' : 'mongodb_persistent_queue',
      lastError: this.lastRedisError,
      queuesInitialized: this.queues.size,
    };
  }

  /**
   * Get real queue metrics aggregated from BullMQ (when connected) and MongoDB BackgroundTask records
   */
  public async getQueueMetrics(): Promise<Record<string, any>> {
    const metrics: Record<string, any> = {};

    try {
      const counts = await BackgroundTask.aggregate([
        {
          $group: {
            _id: { queueName: '$queueName', status: '$status' },
            count: { $sum: 1 },
          },
        },
      ]);

      const countMap: Record<string, Record<string, number>> = {};
      for (const item of counts) {
        const qName = item._id.queueName;
        const status = item._id.status;
        if (!countMap[qName]) {
          countMap[qName] = { active: 0, completed: 0, failed: 0, waiting: 0, delayed: 0, deadLetter: 0 };
        }
        if (status === 'processing') countMap[qName].active = item.count;
        else if (status === 'completed') countMap[qName].completed = item.count;
        else if (status === 'failed') countMap[qName].failed = item.count;
        else if (status === 'dead_letter') countMap[qName].deadLetter = item.count;
        else if (status === 'pending') countMap[qName].waiting = item.count;
      }

      for (const qKey of Object.values(QUEUE_NAMES)) {
        const base = countMap[qKey] || {
          active: 0,
          completed: 0,
          failed: 0,
          delayed: 0,
          waiting: 0,
          deadLetter: 0,
        };

        if (this.redisConnected && this.queues.has(qKey)) {
          try {
            const q = this.queues.get(qKey)!;
            const bullCounts = await q.getJobCounts('wait', 'active', 'completed', 'failed', 'delayed');
            metrics[qKey] = {
              active: Math.max(base.active, bullCounts.active || 0),
              completed: Math.max(base.completed, bullCounts.completed || 0),
              failed: Math.max(base.failed, bullCounts.failed || 0),
              delayed: bullCounts.delayed || 0,
              waiting: Math.max(base.waiting, bullCounts.wait || 0),
              deadLetter: base.deadLetter,
              status: 'healthy (BullMQ + Redis)',
            };
            continue;
          } catch {
            // Fall through to MongoDB counts
          }
        }

        metrics[qKey] = {
          ...base,
          status: 'healthy (MongoDB persistent queue)',
        };
      }
    } catch {
      for (const qKey of Object.values(QUEUE_NAMES)) {
        metrics[qKey] = {
          active: 0,
          completed: 0,
          failed: 0,
          delayed: 0,
          waiting: 0,
          deadLetter: 0,
          status: 'degraded',
        };
      }
    }

    return metrics;
  }

  public async shutdown(): Promise<void> {
    for (const q of this.queues.values()) {
      await q.close().catch(() => {});
    }
    if (this.dlq) {
      await this.dlq.close().catch(() => {});
    }
    if (this.redisClient) {
      await this.redisClient.quit().catch(() => {});
    }
  }
}
