import { createHash } from 'node:crypto';
import { AutomationSettings } from '../models/AutomationSettings';

export function inputVersion(profile: any, job: any, application: any) {
  // Keep only the digest. Health checks and embedding updates aren't candidate edits.
  const facts = [
    profile.fullName, profile.email, profile.phone, profile.headline, profile.currentLocation,
    profile.skills, profile.workHistory, profile.education, profile.projects, profile.preferences,
    profile.yearsOfExperience, job.source, job.sourceId, job.title, job.company, job.applicationUrl,
    job.description, job.requirements, job.location, job.country, job.employmentType, job.workplaceType,
    job.salaryMin, job.salaryMax, job.salaryCurrency, application.coverLetter,
    application.tailoredResumeContent, application.tailoredResumeId,
    application.answers.map((answer: any) => [answer.question, answer.answer]),
  ];
  return createHash('sha256').update(JSON.stringify(facts)).digest('hex');
}

export function quotaDay(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

// A single settings document per user serializes competition for the final slot.
export async function reserveAttempt(userId: string, attempt: string, cap: number, now = new Date()) {
  const day = quotaDay(now);
  const attempts = { $cond: [{ $eq: ['$quotaDay', day] }, { $ifNull: ['$quotaAttempts', []] }, []] };
  const result = await AutomationSettings.updateOne({
    userId, enabled: true,
    $expr: { $and: [
      { $lt: [{ $size: attempts }, { $min: [cap, '$dailyApplicationLimit'] }] },
      { $not: [{ $in: [attempt, attempts] }] },
    ] },
  }, [{ $set: { quotaDay: day, quotaAttempts: { $concatArrays: [attempts, [attempt]] } } }]);
  return result.modifiedCount === 1;
}
