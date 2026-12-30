import { Response } from 'express';
import type { JobSource } from '@hirvanta/shared';
import { AuthenticatedRequest } from '../middleware/auth';
import { User } from '../models/User';
import { Job } from '../models/Job';
import { Application } from '../models/Application';
import { AuditLog } from '../models/AuditLog';
import { ConnectorConfiguration } from '../models/ConnectorConfiguration';
import { QueueService } from '../services/QueueService';

const queueService = QueueService.getInstance();

export class AdminController {
  public static async getSystemOverview(req: AuthenticatedRequest, res: Response): Promise<void> {
    const [totalUsers, totalJobs, activeJobs, totalApplications, totalAuditLogs, jobsBySource] =
      await Promise.all([
        User.countDocuments(),
        Job.countDocuments(),
        Job.countDocuments({ isExpired: false }),
        Application.countDocuments(),
        AuditLog.countDocuments(),
        Job.aggregate([
          {
            $group: {
              _id: '$source',
              count: { $sum: 1 },
              activeCount: { $sum: { $cond: [{ $eq: ['$isExpired', false] }, 1, 0] } },
              lastDiscovered: { $max: '$discoveredAt' },
            },
          },
        ]),
      ]);

    const queueMetrics = await queueService.getQueueMetrics();
    const queueBackend = await queueService.getBackendHealth();

    const sourceStatsMap = new Map<string, { count: number; activeCount: number; lastDiscovered?: Date }>();
    for (const row of jobsBySource) {
      sourceStatsMap.set(row._id, {
        count: row.count,
        activeCount: row.activeCount,
        lastDiscovered: row.lastDiscovered,
      });
    }

    const defaultConnectors: Array<{ source: JobSource; displayName: string; isEnabled: boolean }> = [
      { source: 'greenhouse', displayName: 'Greenhouse Job Board API', isEnabled: true },
      { source: 'lever', displayName: 'Lever Postings API', isEnabled: true },
      { source: 'ashby', displayName: 'Ashby Public Job Postings', isEnabled: true },
      { source: 'workable', displayName: 'Workable Public Job Listings', isEnabled: true },
      { source: 'remotive', displayName: 'Remotive Global Remote API', isEnabled: true },
      { source: 'arbeitnow', displayName: 'Arbeitnow Tech Board API', isEnabled: true },
      { source: 'jobicy', displayName: 'Jobicy Remote Engineering API', isEnabled: true },
      { source: 'remoteok', displayName: 'RemoteOK Public API', isEnabled: true },
      { source: 'weworkremotely', displayName: 'WeWorkRemotely RSS Feed', isEnabled: true },
      { source: 'ycombinator', displayName: 'HN / YC Hiring Feed', isEnabled: true },
      { source: 'linkedin', displayName: 'LinkedIn Public Guest Job Search', isEnabled: false },
      { source: 'indeed', displayName: 'Indeed (Authorized Feed Required)', isEnabled: false },
      { source: 'naukri', displayName: 'Naukri (Authorized Feed Required)', isEnabled: false },
      { source: 'wellfound', displayName: 'Wellfound (Public Listing Feed)', isEnabled: true },
      { source: 'internshala', displayName: 'Internshala Public Feed', isEnabled: true },
    ];

    await Promise.all(
      defaultConnectors.map((c) => {
        const stats = sourceStatsMap.get(c.source);
        return ConnectorConfiguration.findOneAndUpdate(
          { source: c.source },
          {
            $setOnInsert: {
              source: c.source,
              displayName: c.displayName,
              isEnabled: c.isEnabled,
              rateLimitPerMinute: 30,
              lastSyncStatus: stats?.count ? 'success' : 'idle',
            },
            ...(stats
              ? {
                  $set: {
                    jobsFetchedTotal: stats.count,
                    lastSyncAt: stats.lastDiscovered,
                  },
                }
              : {}),
          },
          { upsert: true }
        );
      })
    );

    const connectors = await ConnectorConfiguration.find().sort({ jobsFetchedTotal: -1, source: 1 });

    res.json({
      success: true,
      stats: {
        totalUsers,
        totalJobs,
        activeJobs,
        totalApplications,
        totalAuditLogs,
      },
      queueBackend,
      queueMetrics,
      connectors,
    });
  }

  public static async listAuditLogs(req: AuthenticatedRequest, res: Response): Promise<void> {
    const logs = await AuditLog.find().sort({ createdAt: -1 }).limit(100);
    res.json({ success: true, logs });
  }

  public static async listUsers(req: AuthenticatedRequest, res: Response): Promise<void> {
    const users = await User.find().select('-passwordHash').sort({ createdAt: -1 }).limit(100);
    res.json({ success: true, users });
  }
}
