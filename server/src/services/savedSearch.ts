import { JobSearchPreference, IJobSearchPreferenceDocument } from '../models/JobSearchPreference';
import { AutomationSettings } from '../models/AutomationSettings';
import { CandidateProfile } from '../models/CandidateProfile';
import { User } from '../models/User';

function terms(values?: string[]) {
  return [...new Set((values || []).map(value => value.trim().slice(0, 80)).filter(Boolean))].slice(0, 8);
}

export function searchFilter(saved: Partial<Pick<IJobSearchPreferenceDocument,
  'titles' | 'skills' | 'locations' | 'workplaceTypes' | 'employmentTypes' | 'experienceLevels' |
  'indiaFirst' | 'minAnnualInr' | 'minLpa' | 'maxLpa' | 'fresherFriendly' | 'maxExperienceYears' | 'minExperienceYears'>>) {
  const titles = terms(saved.titles);
  const skills = terms(saved.skills);
  const locations = terms(saved.locations);
  const pattern = (words: string[]) => new RegExp(words.map(word => word.replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('|'), 'i');
  const modes = saved.workplaceTypes || [];
  const minimum = Math.max(saved.minAnnualInr || 0, (saved.minLpa || 0) * 100000);
  return {
    keywords: titles[0] || skills[0],
    location: locations[0],
    indiaFirst: saved.indiaFirst === true,
    configured: Boolean(titles.length || skills.length),
    filter: {
      ...(titles.length && { title: pattern(titles) }),
      ...(skills.length && { $or: ['title', 'skillsRequired', 'inferredSkills', 'description'].map(key => ({ [key]: pattern(skills) })) }),
      ...(locations.length && { location: pattern(locations) }),
      ...(modes.length && !modes.includes('any') && { workplaceType: { $in: modes } }),
      ...(saved.employmentTypes?.length && { employmentType: { $in: saved.employmentTypes } }),
      ...(saved.experienceLevels?.length && { experienceLevel: { $in: saved.experienceLevels } }),
      ...(saved.fresherFriendly && { isFresherFriendly: true }),
      ...(saved.maxExperienceYears != null && saved.maxExperienceYears < 50 && { minExperienceYears: { $lte: saved.maxExperienceYears } }),
      ...(saved.minExperienceYears && { maxExperienceYears: { $gte: saved.minExperienceYears } }),
      ...(minimum && { salaryAnnualInrMax: { $gte: minimum } }),
      ...(saved.maxLpa && { salaryAnnualInrMin: { $lte: saved.maxLpa * 100000 } }),
    },
  };
}

export async function resolveSearch(userId: string) {
  const user = await User.findById(userId).select('organizationId').lean();
  if (!user) throw new Error('Candidate account unavailable');
  const scope = { userId, organizationId: user.organizationId ?? null };
  const [saved, settings, profile] = await Promise.all([
    JobSearchPreference.findOne(scope).sort({ isDefault: -1, updatedAt: -1, _id: -1 }).lean(),
    AutomationSettings.findOne(scope).lean(),
    CandidateProfile.findOne(scope).select('preferences currentLocation').lean(),
  ]);
  const query = searchFilter(saved || {
    titles: profile?.preferences?.desiredJobTitles,
    locations: profile?.preferences?.desiredCountries?.length
      ? profile.preferences.desiredCountries : profile?.currentLocation ? [profile.currentLocation] : [],
  });
  return { ...query, sources: settings?.approvedSources || [], enabled: settings?.enabled === true };
}
