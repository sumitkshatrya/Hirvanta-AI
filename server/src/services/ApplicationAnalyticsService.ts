export interface CohortFilterOptions {
  source?: string;
  role?: string;
  resumeVersionId?: string;
  fromDate?: Date;
  toDate?: Date;
  timezone?: string;
}

export interface CohortAnalyticsSummary {
  cohortTimezone: string;
  sampleSize: number;
  verifiedApplications: number;
  userReportedSubmissions: number;
  draftsAndHandoffsExcluded: number;
  uniqueReplies: number;
  uniqueInterviews: number;
  uniqueOffers: number;
  pendingOutcomes: number;
  replyRate: number | null;
  interviewRate: number | null;
  offerRate: number | null;
  avgTimeToFirstResponseHours: number | null;
  insufficientEvidence: boolean;
  metricDefinitions: Record<string, string>;
  rows: Array<{
    applicationId: string;
    role: string;
    source: string;
    status: string;
    appliedDate: string;
    hasReply: boolean;
    hasInterview: boolean;
    hasOffer: boolean;
  }>;
}

const VERIFIED_SUBMITTED_STATUSES = new Set(['applied', 'under_review', 'interview', 'offer', 'rejected']);

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const formulaSafe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export function computeCohortAnalytics(
  applications: any[],
  options: CohortFilterOptions = {}
): CohortAnalyticsSummary {
  const tz = options.timezone || 'UTC';
  const filtered = applications.filter((app) => {
    const job = app.jobId && typeof app.jobId === 'object' ? app.jobId : {};
    if (options.source && String(job.source || '').toLowerCase() !== options.source.toLowerCase()) {
      return false;
    }
    if (options.role && !String(job.title || '').toLowerCase().includes(options.role.toLowerCase())) {
      return false;
    }
    if (options.resumeVersionId && String(app.tailoredResumeId || '') !== options.resumeVersionId) {
      return false;
    }
    const eventDate = app.appliedAt ? new Date(app.appliedAt) : app.createdAt ? new Date(app.createdAt) : null;
    if (options.fromDate && (!eventDate || eventDate < options.fromDate)) return false;
    if (options.toDate && (!eventDate || eventDate > options.toDate)) return false;
    return true;
  });

  // Deduplicate by jobId (if present) or application _id so retries/re-queues never double count
  const dedupedByJob = new Map<string, any>();
  for (const app of filtered) {
    const jobKey =
      app.jobId && typeof app.jobId === 'object'
        ? String(app.jobId._id || app._id)
        : String(app.jobId || app._id);
    const existing = dedupedByJob.get(jobKey);
    if (!existing) {
      dedupedByJob.set(jobKey, app);
    } else if (VERIFIED_SUBMITTED_STATUSES.has(app.status) && !VERIFIED_SUBMITTED_STATUSES.has(existing.status)) {
      dedupedByJob.set(jobKey, app);
    }
  }

  let verifiedApplications = 0;
  let userReportedSubmissions = 0;
  let draftsAndHandoffsExcluded = 0;
  let uniqueReplies = 0;
  let uniqueInterviews = 0;
  let uniqueOffers = 0;
  let pendingOutcomes = 0;
  const ttfrHours: number[] = [];
  const rows: CohortAnalyticsSummary['rows'] = [];

  for (const app of dedupedByJob.values()) {
    const isSubmitted = VERIFIED_SUBMITTED_STATUSES.has(app.status);
    if (!isSubmitted) {
      draftsAndHandoffsExcluded++;
      continue;
    }

    const isUserReported = app.submissionResult?.evidenceType === 'manual_receipt';
    if (isUserReported) {
      userReportedSubmissions++;
      continue;
    }

    verifiedApplications++;

    const timeline: any[] = Array.isArray(app.timeline) ? app.timeline : [];
    const timelineStatuses = new Set(timeline.map((t) => String(t.status || '').toLowerCase()));

    // Preserve historical milestones even when current status changed later
    const hasOffer = app.status === 'offer' || timelineStatuses.has('offer') || Boolean(app.offerDetails?.receivedAt);
    const hasInterview =
      app.status === 'interview' ||
      timelineStatuses.has('interview') ||
      hasOffer ||
      Boolean(app.interviewDetails?.interviewDates?.length);
    const hasReply =
      hasInterview ||
      hasOffer ||
      app.status === 'rejected' ||
      app.status === 'under_review' ||
      timelineStatuses.has('rejected') ||
      timelineStatuses.has('under_review') ||
      timeline.some((t) => /reply/i.test(String(t.notes || '')));

    if (hasReply) uniqueReplies++;
    if (hasInterview) uniqueInterviews++;
    if (hasOffer) uniqueOffers++;
    if (!hasReply && app.status === 'applied') pendingOutcomes++;

    if (hasReply && app.appliedAt) {
      const appliedMs = new Date(app.appliedAt).getTime();
      const firstReplyEvent = timeline.find((t) =>
        ['under_review', 'interview', 'offer', 'rejected'].includes(String(t.status || '').toLowerCase()) ||
        /reply/i.test(String(t.notes || ''))
      );
      if (firstReplyEvent?.changedAt) {
        const diffHrs = (new Date(firstReplyEvent.changedAt).getTime() - appliedMs) / 3600000;
        if (diffHrs >= 0 && Number.isFinite(diffHrs)) {
          ttfrHours.push(diffHrs);
        }
      }
    }

    const job = app.jobId && typeof app.jobId === 'object' ? app.jobId : {};
    rows.push({
      applicationId: String(app._id),
      role: String(job.title || 'Unspecified Role'),
      source: String(job.source || 'unknown'),
      status: String(app.status),
      appliedDate: app.appliedAt ? new Date(app.appliedAt).toISOString().slice(0, 10) : '',
      hasReply,
      hasInterview,
      hasOffer,
    });
  }

  const avgTimeToFirstResponseHours =
    ttfrHours.length > 0 ? round1(ttfrHours.reduce((a, b) => a + b, 0) / ttfrHours.length) : null;

  return {
    cohortTimezone: tz,
    sampleSize: verifiedApplications,
    verifiedApplications,
    userReportedSubmissions,
    draftsAndHandoffsExcluded,
    uniqueReplies,
    uniqueInterviews,
    uniqueOffers,
    pendingOutcomes,
    replyRate: verifiedApplications > 0 ? round1((uniqueReplies / verifiedApplications) * 100) : null,
    interviewRate: verifiedApplications > 0 ? round1((uniqueInterviews / verifiedApplications) * 100) : null,
    offerRate: verifiedApplications > 0 ? round1((uniqueOffers / verifiedApplications) * 100) : null,
    avgTimeToFirstResponseHours,
    insufficientEvidence: verifiedApplications < 5,
    metricDefinitions: {
      verifiedApplications: 'Unique non-draft, non-manual-receipt submitted applications (denominator).',
      replyRate: 'Unique verified applications with a recruiter reply, review, interview, offer, or rejection / verifiedApplications.',
      interviewRate: 'Unique verified applications that reached interview (historical milestone preserved) / verifiedApplications.',
      offerRate: 'Unique verified applications that reached offer (historical milestone preserved) / verifiedApplications.',
    },
    rows,
  };
}

export function exportCohortCsv(summary: CohortAnalyticsSummary): string {
  const headers = ['Application ID', 'Role', 'Source', 'Current Status', 'Applied Date', 'Reply', 'Interview', 'Offer'];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of summary.rows) {
    lines.push(
      [
        r.applicationId,
        r.role,
        r.source,
        r.status,
        r.appliedDate,
        r.hasReply ? 'yes' : 'no',
        r.hasInterview ? 'yes' : 'no',
        r.hasOffer ? 'yes' : 'no',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}
