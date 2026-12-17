import mongoose from 'mongoose';
import { Company } from '../models/Company';
import { Notification } from '../models/Notification';
import { resolveCompanyCareerPageUrl, toCompanySlug } from './companyLinks';

/**
 * Batch-resolves Company directory metadata and attaches `companyCareerPageUrl`
 * onto plain or Mongoose Job objects without N+1 queries.
 */
export async function attachCompanyCareerUrlsToJobs<T extends Record<string, any>>(
  jobs: T[]
): Promise<Array<T & { companyCareerPageUrl?: string }>> {
  if (!jobs.length) return jobs;

  const plainJobs = jobs.map((j) => (typeof j?.toObject === 'function' ? j.toObject() : { ...j }));
  const companyBySlug = new Map<string, any>();
  const companyById = new Map<string, any>();

  if (mongoose.connection.readyState === 1) {
    const slugs = Array.from(
      new Set(plainJobs.map((j) => toCompanySlug(j.company)).filter(Boolean))
    );
    const ids = Array.from(
      new Set(
        plainJobs
          .map((j) => (j.companyId ? String(j.companyId) : ''))
          .filter((id) => mongoose.Types.ObjectId.isValid(id))
      )
    );

    const orFilters: any[] = [];
    if (slugs.length > 0) orFilters.push({ slug: { $in: slugs } });
    if (ids.length > 0) orFilters.push({ _id: { $in: ids } });

    if (orFilters.length > 0) {
      const companies = await Company.find({ $or: orFilters })
        .select(
          'name slug website linkedinUrl careerPageUrl contactEmail contactPhone foundedYear fundingStage batch isStartup isRecentlyFounded atsProvider atsBoardSlug verificationStatus'
        )
        .lean()
        .catch(() => []);

      for (const c of companies) {
        if (c.slug) companyBySlug.set(c.slug, c);
        if (c._id) companyById.set(String(c._id), c);
      }
    }
  }

  return plainJobs.map((job) => {
    const matchedCompany =
      (job.companyId ? companyById.get(String(job.companyId)) : undefined) ||
      companyBySlug.get(toCompanySlug(job.company));

    const companyCareerPageUrl = resolveCompanyCareerPageUrl(job, matchedCompany);
    return {
      ...job,
      companyWebsite: job.companyWebsite || matchedCompany?.website,
      companyLinkedinUrl: job.companyLinkedinUrl || matchedCompany?.linkedinUrl,
      contactEmail: job.contactEmail || matchedCompany?.contactEmail,
      contactPhone: job.contactPhone || job.companyPhone || matchedCompany?.contactPhone,
      companyFoundedYear: matchedCompany?.foundedYear,
      companyFundingStage: matchedCompany?.fundingStage,
      companyBatch: matchedCompany?.batch,
      isStartupCompany: matchedCompany?.isStartup ?? false,
      isRecentlyFoundedCompany: matchedCompany?.isRecentlyFounded ?? false,
      companyCareerPageUrl,
    };
  });
}

/**
 * Enriches Application documents with job `companyCareerPageUrl` and synthesizes
 * fallback `offerDetails` / `rejectionDetails` from timeline & notifications for existing records.
 */
export async function enrichApplicationDocuments(
  applications: any[],
  userId?: string
): Promise<any[]> {
  if (!applications.length) return [];

  const plainApps = applications.map((a) =>
    typeof a?.toObject === 'function' ? a.toObject() : { ...a }
  );

  const jobEntries = plainApps
    .map((a, idx) => ({ idx, job: a.jobId }))
    .filter((entry) => entry.job && typeof entry.job === 'object' && entry.job.title);

  const enrichedJobs = await attachCompanyCareerUrlsToJobs(jobEntries.map((e) => e.job));
  const jobByAppIndex = new Map<number, any>();
  jobEntries.forEach((entry, i) => {
    jobByAppIndex.set(entry.idx, enrichedJobs[i]);
  });

  // Fetch recent email notifications as fallback context for legacy offer/rejection records
  let notifications: any[] = [];
  const needsOutcomeFallback = plainApps.some(
    (a) =>
      (a.status === 'offer' && !a.offerDetails?.emailSubject && !a.offerDetails?.summary) ||
      (a.status === 'rejected' && !a.rejectionDetails?.emailSubject && !a.rejectionDetails?.reason)
  );

  if (needsOutcomeFallback && userId && mongoose.connection.readyState === 1) {
    notifications = await Notification.find({
      userId,
      'metadata.classification': { $in: ['rejection', 'general_reply', 'interview_invitation'] },
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean()
      .catch(() => []);
  }

  return plainApps.map((app, idx) => {
    const jobObj = jobByAppIndex.get(idx) || app.jobId;

    const companyName = jobObj?.company || 'Employer';
    const companyLower = companyName.toLowerCase().trim();

    let offerDetails = app.offerDetails;
    if (app.status === 'offer' && (!offerDetails || (!offerDetails.summary && !offerDetails.emailSubject))) {
      const offerTimeline = [...(app.timeline || [])]
        .reverse()
        .find((t: any) => t.status === 'offer' || /offer/i.test(t.notes || ''));
      const matchedNotif = notifications.find((n) => {
        const text = `${n.title} ${n.message} ${n.metadata?.subject || ''} ${n.metadata?.sender || ''}`.toLowerCase();
        return (
          (/offer/i.test(text) || n.link === '/offers') &&
          companyLower.length >= 2 &&
          text.includes(companyLower)
        );
      });

      offerDetails = {
        companyName,
        recruiterEmail: offerDetails?.recruiterEmail || matchedNotif?.metadata?.sender,
        emailSubject: offerDetails?.emailSubject || matchedNotif?.metadata?.subject,
        summary:
          offerDetails?.summary ||
          offerTimeline?.notes ||
          matchedNotif?.message ||
          app.notes ||
          `Offer recorded for ${jobObj?.title || 'this role'} at ${companyName}.`,
        compensation: offerDetails?.compensation,
        nextSteps: offerDetails?.nextSteps || 'Review offer terms and confirm response timeline with the employer.',
        receivedAt: offerDetails?.receivedAt || offerTimeline?.changedAt || matchedNotif?.createdAt || app.updatedAt,
      };
    }

    let rejectionDetails = app.rejectionDetails;
    if (app.status === 'rejected' && (!rejectionDetails || (!rejectionDetails.reason && !rejectionDetails.emailSubject))) {
      const rejTimeline = [...(app.timeline || [])]
        .reverse()
        .find((t: any) => t.status === 'rejected' || /reject/i.test(t.notes || ''));
      const matchedNotif = notifications.find((n) => {
        const text = `${n.title} ${n.message} ${n.metadata?.subject || ''} ${n.metadata?.sender || ''}`.toLowerCase();
        return (
          n.metadata?.classification === 'rejection' &&
          companyLower.length >= 2 &&
          text.includes(companyLower)
        );
      });

      rejectionDetails = {
        companyName,
        recruiterEmail: rejectionDetails?.recruiterEmail || matchedNotif?.metadata?.sender,
        emailSubject: rejectionDetails?.emailSubject || matchedNotif?.metadata?.subject,
        reason:
          rejectionDetails?.reason ||
          rejTimeline?.notes ||
          matchedNotif?.message ||
          app.notes ||
          `Employer update recorded as not moving forward for ${jobObj?.title || 'this role'}.`,
        feedback: rejectionDetails?.feedback,
        receivedAt: rejectionDetails?.receivedAt || rejTimeline?.changedAt || matchedNotif?.createdAt || app.updatedAt,
      };
    }

    return {
      ...app,
      jobId: jobObj,
      ...(offerDetails ? { offerDetails } : {}),
      ...(rejectionDetails ? { rejectionDetails } : {}),
    };
  });
}
