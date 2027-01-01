import { Response } from 'express';
import { Types } from 'mongoose';
import { AuthenticatedRequest } from '../middleware/auth';
import { Job } from '../models/Job';
import { JobMatch } from '../models/JobMatch';
import { Application } from '../models/Application';
import { OutreachMessage } from '../models/OutreachMessage';
import { Notification } from '../models/Notification';
import { enrichApplicationDocuments } from '../utils/jobEnrichment';
import { computeCohortAnalytics, exportCohortCsv } from '../services/ApplicationAnalyticsService';
import { IDashboardMetrics } from '@hirvanta/shared';

export class AnalyticsController {
  public static async getMetrics(req: AuthenticatedRequest, res: Response): Promise<void> {
    const userId = req.userId!;
    const userObjectId = new Types.ObjectId(userId);

    const [
      jobsDiscovered,
      verifiedActiveJobs,
      eligibleJobs,
      strongMatches,
      applicationsSubmitted,
      applicationsAwaitingResponse,
      failedSubmissions,
      pendingManualHandoffs,
      rejections,
      recruiterEmailsSent,
      whatsAppMessagesSent,
      repliesReceived,
      interviewsScheduled,
      offersReceived,
    ] = await Promise.all([
      Job.countDocuments(),
      Job.countDocuments({ isExpired: false, listingStatus: 'active' }),
      JobMatch.countDocuments({ userId, eligibility: true }),
      JobMatch.countDocuments({ userId, recommendation: 'strong_match' }),
      Application.countDocuments({ userId, status: { $in: ['applied', 'under_review', 'interview', 'offer', 'rejected'] } }),
      Application.countDocuments({ userId, status: { $in: ['applied', 'under_review'] } }),
      Application.countDocuments({ userId, status: 'failed' }),
      Application.countDocuments({ userId, status: 'manual_handoff' }),
      Application.countDocuments({ userId, status: 'rejected' }),
      OutreachMessage.countDocuments({ userId, channel: 'email', status: { $in: ['sent', 'delivered', 'replied'] } }),
      OutreachMessage.countDocuments({ userId, channel: 'whatsapp', status: { $in: ['sent', 'delivered', 'replied'] } }),
      OutreachMessage.countDocuments({ userId, status: 'replied' }),
      Application.countDocuments({ userId, status: 'interview' }),
      Application.countDocuments({ userId, status: 'offer' }),
    ]);

    const positiveResponses = interviewsScheduled + offersReceived;
    const applicationSuccessRate =
      applicationsSubmitted > 0
        ? Math.round((positiveResponses / applicationsSubmitted) * 1000) / 10
        : 0;

    const metrics: IDashboardMetrics = {
      jobsDiscovered,
      verifiedActiveJobs,
      eligibleJobs,
      strongMatches,
      applicationsSubmitted,
      applicationsAwaitingResponse,
      failedSubmissions,
      pendingManualHandoffs,
      rejections,
      recruiterEmailsSent,
      whatsAppMessagesSent,
      repliesReceived,
      interviewsScheduled,
      offersReceived,
      applicationSuccessRate,
    };

    // Detailed real database aggregations for Analytics page
    const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);

    const [bySource, matchDistribution, discoveryTrends, byRole, bestResumes] = await Promise.all([
      Application.aggregate([
        { $match: { userId: userObjectId } },
        { $lookup: { from: 'jobs', localField: 'jobId', foreignField: '_id', as: 'job' } },
        { $unwind: { path: '$job', preserveNullAndEmptyArrays: true } },
        {
          $group: {
            _id: { $ifNull: ['$job.source', 'unknown'] },
            total: { $sum: 1 },
            applied: {
              $sum: {
                $cond: [{ $in: ['$status', ['applied', 'under_review', 'interview', 'offer', 'rejected']] }, 1, 0],
              },
            },
            interviews: { $sum: { $cond: [{ $eq: ['$status', 'interview'] }, 1, 0] } },
            offers: { $sum: { $cond: [{ $eq: ['$status', 'offer'] }, 1, 0] } },
          },
        },
        { $sort: { total: -1 } },
      ]),
      JobMatch.aggregate([
        { $match: { userId: userObjectId } },
        {
          $bucket: {
            groupBy: '$matchScore',
            boundaries: [0, 50, 70, 85, 101],
            default: 'Other',
            output: { count: { $sum: 1 } },
          },
        },
      ]),
      Job.aggregate([
        { $match: { discoveredAt: { $gte: fourteenDaysAgo } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$discoveredAt' } },
            discovered: { $sum: 1 },
            active: { $sum: { $cond: [{ $eq: ['$isExpired', false] }, 1, 0] } },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Application.aggregate([
        { $match: { userId: userObjectId } },
        { $lookup: { from: 'jobs', localField: 'jobId', foreignField: '_id', as: 'job' } },
        { $unwind: { path: '$job', preserveNullAndEmptyArrays: true } },
        {
          $group: {
            _id: { $ifNull: ['$job.title', 'Unspecified Role'] },
            count: { $sum: 1 },
            interviews: { $sum: { $cond: [{ $eq: ['$status', 'interview'] }, 1, 0] } },
          },
        },
        { $sort: { count: -1 } },
        { $limit: 8 },
      ]),
      Application.aggregate([
        { $match: { userId: userObjectId, tailoredResumeId: { $ne: null } } },
        { $lookup: { from: 'resumeversions', localField: 'tailoredResumeId', foreignField: '_id', as: 'rv' } },
        { $unwind: { path: '$rv', preserveNullAndEmptyArrays: true } },
        {
          $group: {
            _id: '$tailoredResumeId',
            headline: { $first: '$rv.tailoredHeadline' },
            atsScore: { $first: '$rv.atsScore' },
            applications: { $sum: 1 },
            interviews: { $sum: { $cond: [{ $in: ['$status', ['interview', 'offer']] }, 1, 0] } },
          },
        },
        { $sort: { interviews: -1, applications: -1 } },
        { $limit: 5 },
      ]),
    ]);

    const responseRate =
      applicationsSubmitted > 0
        ? Math.round(((interviewsScheduled + offersReceived + rejections) / applicationsSubmitted) * 1000) / 10
        : 0;
    const interviewConversionRate =
      applicationsSubmitted > 0
        ? Math.round((interviewsScheduled / applicationsSubmitted) * 1000) / 10
        : 0;
    const rejectionRate =
      applicationsSubmitted > 0
        ? Math.round((rejections / applicationsSubmitted) * 1000) / 10
        : 0;

    // Actionable insights strictly derived from observed database numbers
    const insights: string[] = [];
    if (verifiedActiveJobs === 0) {
      insights.push('No active jobs discovered yet. Run Job Discovery to populate verified opportunities.');
    } else if (eligibleJobs === 0) {
      insights.push(`${verifiedActiveJobs} active jobs are indexed, but none have been matched to your profile yet. Run AI Matching.`);
    } else {
      insights.push(`${strongMatches} strong matches (≥85%) found out of ${eligibleJobs} eligible opportunities.`);
    }
    if (pendingManualHandoffs > 0) {
      insights.push(`${pendingManualHandoffs} application(s) require manual handoff due to CAPTCHA/MFA or missing mandatory fields.`);
    }
    if (applicationsSubmitted > 0) {
      insights.push(`Current interview conversion is ${interviewConversionRate}% across ${applicationsSubmitted} submitted applications.`);
    }

    res.json({
      success: true,
      metrics,
      analytics: {
        rates: {
          responseRate,
          interviewConversionRate,
          rejectionRate,
          successRate: applicationSuccessRate,
        },
        bySource,
        byRole,
        matchDistribution,
        discoveryTrends,
        bestResumes,
        insights,
      },
    });
  }

  public static async getActivityFeed(req: AuthenticatedRequest, res: Response): Promise<void> {
    const notifications = await Notification.find({ userId: req.userId })
      .sort({ createdAt: -1 })
      .limit(20);

    const rawRecentApps = await Application.find({ userId: req.userId })
      .select('-tailoredResumeContent -executionLogs -coverLetter -answers')
      .populate(
        'jobId',
        'title company location workplaceType source applicationUrl companyWebsite companyLinkedinUrl employerVerified listingStatus lastVerifiedAt verificationHttpStatus'
      )
      .sort({ updatedAt: -1 })
      .limit(10)
      .lean();

    const recentApps = await enrichApplicationDocuments(rawRecentApps, req.userId);

    res.json({
      success: true,
      feed: notifications,
      recentApplications: recentApps,
    });
  }

  public static async getCohortAnalytics(req: AuthenticatedRequest, res: Response): Promise<void> {
    const apps = await Application.find({ userId: req.userId })
      .select('jobId status appliedAt createdAt submissionResult tailoredResumeId timeline interviewDetails offerDetails')
      .populate('jobId', 'title source')
      .lean();

    const cohort = computeCohortAnalytics(apps, {
      source: typeof req.query.source === 'string' ? req.query.source : undefined,
      role: typeof req.query.role === 'string' ? req.query.role : undefined,
      resumeVersionId: typeof req.query.resumeVersionId === 'string' ? req.query.resumeVersionId : undefined,
      fromDate: typeof req.query.from === 'string' ? new Date(req.query.from) : undefined,
      toDate: typeof req.query.to === 'string' ? new Date(req.query.to) : undefined,
      timezone: typeof req.query.timezone === 'string' ? req.query.timezone : 'UTC',
    });

    res.json({ success: true, cohort });
  }

  public static async exportCohortCsv(req: AuthenticatedRequest, res: Response): Promise<void> {
    const apps = await Application.find({ userId: req.userId })
      .select('jobId status appliedAt createdAt submissionResult tailoredResumeId timeline interviewDetails offerDetails')
      .populate('jobId', 'title source')
      .lean();

    const cohort = computeCohortAnalytics(apps, {
      source: typeof req.query.source === 'string' ? req.query.source : undefined,
      role: typeof req.query.role === 'string' ? req.query.role : undefined,
      resumeVersionId: typeof req.query.resumeVersionId === 'string' ? req.query.resumeVersionId : undefined,
      timezone: typeof req.query.timezone === 'string' ? req.query.timezone : 'UTC',
    });

    const csv = exportCohortCsv(cohort);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="application-cohort.csv"');
    res.send(csv);
  }
}
