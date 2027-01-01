import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { Application } from '../models/Application';
import { ResumeExperiment } from '../models/ResumeExperiment';
import { ResumeVersion } from '../models/ResumeVersion';

export function computeVersionDiff(contentA: string, contentB: string) {
  const linesA = new Set(contentA.split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
  const linesB = new Set(contentB.split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
  const addedInB = Array.from(linesB).filter((l) => !linesA.has(l)).slice(0, 20);
  const removedFromA = Array.from(linesA).filter((l) => !linesB.has(l)).slice(0, 20);
  return { addedInB, removedFromA, hasChanges: addedInB.length > 0 || removedFromA.length > 0 };
}

export class ResumeExperimentService {
  public async createExperiment(params: {
    userId: string;
    organizationId?: string;
    name: string;
    targetRoleCohort: string;
    variantAVersionId: string;
    variantBVersionId: string;
    primaryMetric?: 'reply_rate' | 'interview_rate';
    observationWindowDays?: number;
    minSamplePerVariant?: number;
  }) {
    if (params.variantAVersionId === params.variantBVersionId) {
      throw Object.assign(new Error('Variant A and Variant B must be two distinct resume versions.'), { statusCode: 400 });
    }

    const [vA, vB] = await Promise.all([
      ResumeVersion.findOne({ _id: params.variantAVersionId, userId: params.userId }),
      ResumeVersion.findOne({ _id: params.variantBVersionId, userId: params.userId }),
    ]);

    if (!vA || !vB) {
      throw Object.assign(new Error('Both resume versions must exist and belong to your account.'), { statusCode: 404 });
    }
    if (!vA.isFactuallyAccurate || !vB.isFactuallyAccurate || vA.isArchived || vB.isArchived) {
      throw Object.assign(
        new Error('Only non-archived, fact-checked resume versions can be used in an experiment.'),
        { statusCode: 400 }
      );
    }

    const diff = computeVersionDiff(vA.formattedMarkdownContent || '', vB.formattedMarkdownContent || '');
    const experiment = await ResumeExperiment.create({
      userId: params.userId,
      organizationId:
        params.organizationId && mongoose.Types.ObjectId.isValid(params.organizationId)
          ? new mongoose.Types.ObjectId(params.organizationId)
          : undefined,
      name: params.name,
      targetRoleCohort: params.targetRoleCohort,
      primaryMetric: params.primaryMetric || 'reply_rate',
      observationWindowDays: params.observationWindowDays || 14,
      minSamplePerVariant: params.minSamplePerVariant || 15,
      variantAVersionId: vA._id,
      variantBVersionId: vB._id,
      status: 'active',
      assignments: [],
    });

    return { experiment, diff };
  }

  public async assignVariant(params: {
    userId: string;
    experimentId: string;
    job: { _id?: string; duplicateHash?: string; title?: string; source?: string };
    applicationId?: string;
  }) {
    const exp = await ResumeExperiment.findOne({ _id: params.experimentId, userId: params.userId });
    if (!exp) {
      throw Object.assign(new Error('Experiment not found'), { statusCode: 404 });
    }
    if (exp.status !== 'active') {
      return { assigned: false, pausedOrEnded: true, status: exp.status, pauseReason: exp.pauseReason };
    }

    const [vA, vB] = await Promise.all([
      ResumeVersion.findById(exp.variantAVersionId).lean(),
      ResumeVersion.findById(exp.variantBVersionId).lean(),
    ]);
    if (!vA || !vB || vA.isArchived || vB.isArchived || !vA.isFactuallyAccurate || !vB.isFactuallyAccurate) {
      exp.status = 'paused';
      exp.pauseReason = 'Experiment automatically paused because one of the resume versions was archived or invalidated.';
      await exp.save();
      return { assigned: false, pausedOrEnded: true, status: 'paused', pauseReason: exp.pauseReason };
    }

    const assignmentKey = params.job.duplicateHash || String(params.job._id || '');
    if (!assignmentKey) {
      throw Object.assign(new Error('Job identifier or duplicateHash is required for stable assignment.'), { statusCode: 400 });
    }

    // Retry & cross-board duplicate stability
    const existing = exp.assignments.find(
      (a) =>
        a.assignmentKey === assignmentKey ||
        (params.job.duplicateHash && a.duplicateHash === params.job.duplicateHash)
    );
    if (existing) {
      return {
        assigned: true,
        reusedExisting: true,
        variant: existing.variant,
        resumeVersionId: existing.resumeVersionId.toString(),
      };
    }

    // Balanced assignment within role/source stratum
    const stratum = exp.assignments.filter(
      (a) => !a.overridden && a.source === (params.job.source || 'unknown')
    );
    const countA = stratum.filter((a) => a.variant === 'A').length;
    const countB = stratum.filter((a) => a.variant === 'B').length;

    let variant: 'A' | 'B';
    if (countA < countB) {
      variant = 'A';
    } else if (countB < countA) {
      variant = 'B';
    } else {
      const digest = createHash('sha256').update(`${exp._id}:${assignmentKey}`).digest()[0];
      variant = digest % 2 === 0 ? 'A' : 'B';
    }

    const chosenVersionId = variant === 'A' ? exp.variantAVersionId : exp.variantBVersionId;
    exp.assignments.push({
      assignmentKey,
      jobId: params.job._id ? String(params.job._id) : undefined,
      duplicateHash: params.job.duplicateHash,
      role: params.job.title,
      source: params.job.source || 'unknown',
      variant,
      resumeVersionId: chosenVersionId,
      overridden: false,
      applicationId: params.applicationId,
      assignedAt: new Date(),
    });
    await exp.save();

    return {
      assigned: true,
      reusedExisting: false,
      variant,
      resumeVersionId: chosenVersionId.toString(),
    };
  }

  public async recordManualOverride(params: {
    userId: string;
    experimentId: string;
    assignmentKey: string;
    variant: 'A' | 'B';
    reason?: string;
  }) {
    const exp = await ResumeExperiment.findOne({ _id: params.experimentId, userId: params.userId });
    if (!exp) {
      throw Object.assign(new Error('Experiment not found'), { statusCode: 404 });
    }
    const item = exp.assignments.find((a) => a.assignmentKey === params.assignmentKey);
    if (!item) {
      throw Object.assign(new Error('Assignment not found'), { statusCode: 404 });
    }
    item.variant = params.variant;
    item.resumeVersionId = params.variant === 'A' ? exp.variantAVersionId : exp.variantBVersionId;
    item.overridden = true;
    item.overrideReason = params.reason || 'Manual user override';
    await exp.save();
    return exp;
  }

  public async updateStatus(params: {
    userId: string;
    experimentId: string;
    status: 'active' | 'paused' | 'ended';
  }) {
    const exp = await ResumeExperiment.findOneAndUpdate(
      { _id: params.experimentId, userId: params.userId },
      { $set: { status: params.status } },
      { new: true }
    );
    if (!exp) {
      throw Object.assign(new Error('Experiment not found'), { statusCode: 404 });
    }
    return exp;
  }

  public async evaluateExperiment(userId: string, experimentId: string) {
    const exp = await ResumeExperiment.findOne({ _id: experimentId, userId }).lean();
    if (!exp) {
      throw Object.assign(new Error('Experiment not found'), { statusCode: 404 });
    }

    const appIds = exp.assignments
      .map((a) => a.applicationId)
      .filter((id): id is string => Boolean(id));
    const apps = appIds.length
      ? await Application.find({ _id: { $in: appIds }, userId }).select('_id status timeline').lean()
      : [];
    const appMap = new Map(apps.map((a: any) => [String(a._id), a]));

    const nonOverridden = exp.assignments.filter((a) => !a.overridden);
    const overriddenCount = exp.assignments.filter((a) => a.overridden).length;

    const statsFor = (variant: 'A' | 'B') => {
      const items = nonOverridden.filter((a) => a.variant === variant);
      let replies = 0;
      let interviews = 0;
      for (const item of items) {
        const app = item.applicationId ? appMap.get(item.applicationId) : null;
        if (!app) continue;
        const hasInterview = app.status === 'interview' || app.status === 'offer';
        const hasReply = hasInterview || app.status === 'under_review' || app.status === 'rejected';
        if (hasReply) replies++;
        if (hasInterview) interviews++;
      }
      const n = items.length;
      return {
        assigned: n,
        replies,
        interviews,
        replyRate: n > 0 ? Math.round((replies / n) * 1000) / 10 : null,
        interviewRate: n > 0 ? Math.round((interviews / n) * 1000) / 10 : null,
      };
    };

    const a = statsFor('A');
    const b = statsFor('B');
    const isMatureCohort = a.assigned >= exp.minSamplePerVariant && b.assigned >= exp.minSamplePerVariant;

    return {
      experiment: exp,
      variantA: a,
      variantB: b,
      overriddenCount,
      isMatureCohort,
      winnerDeclared: false,
      autoPromoteEnabled: false,
      uncertaintyNote: isMatureCohort
        ? 'Mature cohort reached. Compare rates alongside role/source confounding before deciding manually.'
        : `Insufficient evidence: need at least ${exp.minSamplePerVariant} non-overridden applications per variant before interpreting results.`,
      confoundingNote:
        overriddenCount > 0
          ? `${overriddenCount} manual override(s) excluded from primary comparison to avoid selection bias.`
          : 'Balanced assignment by source stratum; differences in employer timing may still confound small cohorts.',
    };
  }
}
