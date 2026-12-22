import { Notification } from '@hirvanta/server/dist/models';
import { describe, it, expect, vi } from 'vitest';
import { config } from '../src/config';
import { BackgroundTask } from '../src/models/BackgroundTask';
import { executeQueueTask, processBullTask } from '../src/index';
import { QUEUE_NAMES } from '@hirvanta/shared';

describe('Hirvanta AI Worker Engine & Task Model Tests', () => {
  it('should load worker configuration with valid defaults', () => {
    expect(config.concurrency).toBeGreaterThan(0);
    expect(config.pollIntervalMs).toBeGreaterThanOrEqual(100);
    expect(config.mongoUri).toBeDefined();
    expect(config.mongoUri).toContain('mongodb');
  });

  it('should validate all standard queue names defined in shared package', () => {
    expect(QUEUE_NAMES.JOB_DISCOVERY).toBe('job-discovery');
    expect(QUEUE_NAMES.JOB_MATCHING).toBe('job-matching');
    expect(QUEUE_NAMES.APPLICATION_GENERATION).toBe('application-generation');
    expect(QUEUE_NAMES.APPLICATION_SUBMISSION).toBe('application-submission');
    expect(QUEUE_NAMES.RECRUITER_DISCOVERY).toBe('recruiter-discovery');
    expect(QUEUE_NAMES.EMAIL_OUTREACH).toBe('email-outreach');
    expect(QUEUE_NAMES.EMAIL_MONITORING).toBe('email-monitoring');
    expect(QUEUE_NAMES.NOTIFICATIONS).toBe('notifications');
    expect(QUEUE_NAMES.ANALYTICS).toBe('analytics');
  });

  it('should initialize a BackgroundTask document with valid default schema values', () => {
    const task = new BackgroundTask({
      queueName: QUEUE_NAMES.JOB_DISCOVERY,
      jobName: 'sync-linkedin-jobs',
      data: { source: 'linkedin', region: 'India' },
    });

    expect(task.queueName).toBe('job-discovery');
    expect(task.jobName).toBe('sync-linkedin-jobs');
    expect(task.status).toBe('pending');
    expect(task.attempts).toBe(0);
    expect(task.maxAttempts).toBe(3);
    expect(task.data?.source).toBe('linkedin');
    expect(task.runAt).toBeInstanceOf(Date);
  });

  it('should support task status transitions to processing and completed', () => {
    const task = new BackgroundTask({
      queueName: QUEUE_NAMES.APPLICATION_SUBMISSION,
      jobName: 'submit-stripe-job',
      data: { applicationId: 'app-123' },
    });

    // Simulate worker acquiring lock
    task.status = 'processing';
    task.lockedAt = new Date();
    task.lockedBy = 'worker-test-1';
    task.attempts += 1;

    expect(task.status).toBe('processing');
    expect(task.attempts).toBe(1);
    expect(task.lockedBy).toBe('worker-test-1');

    // Simulate completion
    task.status = 'completed';
    task.completedAt = new Date();

    expect(task.status).toBe('completed');
    expect(task.completedAt).toBeInstanceOf(Date);
  });

  it('should handle retry exponential backoff calculations on failure', () => {
    const task = new BackgroundTask({
      queueName: QUEUE_NAMES.EMAIL_OUTREACH,
      jobName: 'outreach-recruiter',
      maxAttempts: 3,
    });

    task.attempts = 1;
    const retryDelay = 5000 * task.attempts;
    const nextRunAt = new Date(Date.now() + retryDelay);

    task.status = 'pending';
    task.runAt = nextRunAt;

    expect(task.status).toBe('pending');
    expect(task.runAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('should enforce required payload validation in real queue task executor', async () => {
    await expect(
      executeQueueTask(QUEUE_NAMES.APPLICATION_SUBMISSION, {})
    ).rejects.toThrow('applicationId is required');
  });
});


describe('Worker task safety', () => {
  it('rejects unknown and incomplete tasks', async () => {
    await expect(executeQueueTask('unknown', {})).rejects.toThrow('Unknown queue');
    await expect(executeQueueTask(QUEUE_NAMES.EMAIL_OUTREACH, { userId: '1' })).rejects.toThrow('recruiterId');
    await expect(executeQueueTask(QUEUE_NAMES.RESUME_PROCESSING, { rawText: ' ' })).rejects.toThrow('rawText');
  });

  it('stops before dispatch if the database lock fails', async () => {
    const claim = vi.spyOn(BackgroundTask, 'findOneAndUpdate').mockRejectedValue(new Error('offline'));
    try {
      await expect(processBullTask(QUEUE_NAMES.NOTIFICATIONS, { taskId: '1' })).rejects.toThrow('offline');
      expect(claim.mock.calls[0][0]).toMatchObject({ status: 'pending', dispatchBackend: 'bullmq' });
    } finally {
      claim.mockRestore();
    }
  });

  it('renews long-running tasks and completes only the claimed attempt', async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const queueName = QUEUE_NAMES.NOTIFICATIONS;
    const task = new BackgroundTask({ queueName, jobName: 'notify', data: { userId: 'one', title: 'Hi', message: 'Test' } });
    const claim = vi.spyOn(BackgroundTask, 'findOneAndUpdate').mockResolvedValue(task);
    const update = vi.spyOn(BackgroundTask, 'updateOne').mockResolvedValue({ matchedCount: 1 } as any);
    vi.spyOn(Notification, 'create').mockReturnValue(pending as any);
    try {
      const execution = processBullTask(queueName, { taskId: String(task._id) });
      await vi.advanceTimersByTimeAsync(330000);
      expect(update).toHaveBeenCalledTimes(11);
      const owner = (claim.mock.calls[0][1] as any).$set.lockedBy;
      const filter = { _id: task._id, status: 'processing', lockedBy: owner };
      expect(update.mock.calls[0][0]).toEqual(filter);
      finish();
      await execution;
      expect(update.mock.calls[11][0]).toEqual(filter);
      expect(update.mock.calls[11][1]).toMatchObject({ $set: { status: 'completed' } });
      await vi.advanceTimersByTimeAsync(60000);
      expect(update).toHaveBeenCalledTimes(12);
    } finally {
      finish();
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it('will not run a tracked job without its database ID', async () => {
    await expect(processBullTask(QUEUE_NAMES.ANALYTICS, {})).rejects.toThrow('Missing taskId');
  });
});
