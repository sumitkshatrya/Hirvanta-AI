import mongoose from 'mongoose';
import {
  Application,
  CandidateFact,
  CandidateProfile,
  CareerMemory,
  DocumentGenerationHistory,
  FactVerification,
  ICandidateFactDocument,
  ICareerMemoryDocument,
  ResumeVersion,
  FactCategory,
} from '../models';

const createHttpError = (message: string, statusCode: number): Error =>
  Object.assign(new Error(message), { statusCode });

interface FactSeed {
  category: FactCategory;
  factKey: string;
  label: string;
  value: string;
  structuredData?: Record<string, any>;
  source: 'resume_upload' | 'manual_entry' | 'ai_extraction' | 'profile_sync';
  confidence: number;
}

export class CareerTwinService {
  private static instance: CareerTwinService;

  private constructor() {}

  public static getInstance(): CareerTwinService {
    if (!CareerTwinService.instance) {
      CareerTwinService.instance = new CareerTwinService();
    }
    return CareerTwinService.instance;
  }

  private normalizeKey(raw: string): string {
    const normalized = raw
      .toLowerCase()
      .replace(/\+\+/g, '_plus_plus')
      .replace(/\+/g, '_plus')
      .replace(/#/g, '_sharp')
      .replace(/\./g, '_dot')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80);
    if (normalized) return normalized;
    return `item_${Buffer.from(raw).toString('hex').slice(0, 16)}`;
  }

  /**
   * Synchronize CandidateProfile and latest Resume facts into CandidateFact & CareerMemory
   * while preserving any user-verified, user-edited, or user-rejected decisions.
   */
  public async syncFromProfileAndResume(
    userId: string,
    organizationId?: string,
    sourceResumeId?: string,
    source: 'resume_upload' | 'profile_sync' = 'profile_sync'
  ): Promise<{ memory: ICareerMemoryDocument; syncedFactsCount: number }> {
    const profile = await CandidateProfile.findOne({ userId });
    if (!profile) {
      throw createHttpError('Candidate profile not found. Complete profile or upload a resume first.', 404);
    }

    const seeds: FactSeed[] = [];

    if (profile.fullName) {
      seeds.push({
        category: 'contact',
        factKey: 'contact_fullname',
        label: 'Full Name',
        value: profile.fullName,
        source,
        confidence: 0.99,
      });
    }
    if (profile.email) {
      seeds.push({
        category: 'contact',
        factKey: 'contact_email',
        label: 'Primary Email',
        value: profile.email,
        source,
        confidence: 0.99,
      });
    }
    if (profile.currentLocation) {
      seeds.push({
        category: 'contact',
        factKey: 'contact_location',
        label: 'Current Location',
        value: `${profile.currentLocation}${profile.country ? `, ${profile.country}` : ''}`,
        source,
        confidence: 0.95,
      });
    }

    if (profile.careerGoals || profile.headline) {
      seeds.push({
        category: 'goal',
        factKey: 'career_goal_primary',
        label: 'Career Goal & Target Positioning',
        value: profile.careerGoals || profile.headline,
        source,
        confidence: 0.92,
      });
    }

    for (const skill of profile.skills || []) {
      if (!skill?.name) continue;
      seeds.push({
        category: 'skill',
        factKey: `skill_${this.normalizeKey(skill.name)}`,
        label: skill.name,
        value: skill.level ? `${skill.name} (${skill.level})` : skill.name,
        structuredData: { name: skill.name, category: skill.category, level: skill.level },
        source,
        confidence: 0.94,
      });
    }

    for (let i = 0; i < (profile.workHistory || []).length; i++) {
      const w = profile.workHistory[i];
      if (!w?.company && !w?.role) continue;
      const key = `exp_${this.normalizeKey(`${w.company}_${w.role}_${w.startDate || i}`)}`;
      seeds.push({
        category: 'experience',
        factKey: key,
        label: `${w.role} @ ${w.company}`,
        value: `${w.role} at ${w.company} (${w.startDate || ''} - ${w.current ? 'Present' : w.endDate || ''}): ${w.description || ''}`,
        structuredData: {
          company: w.company,
          role: w.role,
          startDate: w.startDate,
          endDate: w.endDate,
          current: w.current,
          technologiesUsed: w.technologiesUsed || [],
        },
        source,
        confidence: 0.91,
      });
    }

    for (let i = 0; i < (profile.education || []).length; i++) {
      const ed = profile.education[i];
      if (!ed?.institution && !ed?.degree) continue;
      const key = `edu_${this.normalizeKey(`${ed.institution}_${ed.degree}`)}`;
      seeds.push({
        category: 'education',
        factKey: key,
        label: `${ed.degree} — ${ed.institution}`,
        value: `${ed.degree}${ed.fieldOfStudy ? ` in ${ed.fieldOfStudy}` : ''} at ${ed.institution} (${ed.startDate || ''}${ed.endDate ? ` - ${ed.endDate}` : ''})${ed.grade ? ` | Grade: ${ed.grade}` : ''}`,
        structuredData: {
          institution: ed.institution,
          degree: ed.degree,
          fieldOfStudy: ed.fieldOfStudy,
          startDate: ed.startDate,
          endDate: ed.endDate,
          grade: ed.grade,
        },
        source,
        confidence: 0.95,
      });
    }

    for (let i = 0; i < (profile.projects || []).length; i++) {
      const p = profile.projects[i];
      if (!p?.name) continue;
      const key = `proj_${this.normalizeKey(p.name)}`;
      seeds.push({
        category: 'project',
        factKey: key,
        label: p.name,
        value: `${p.name}: ${p.description || ''}`,
        structuredData: {
          name: p.name,
          role: p.role,
          technologiesUsed: p.technologiesUsed || [],
          repoUrl: p.repoUrl,
          liveUrl: p.liveUrl,
        },
        source,
        confidence: 0.92,
      });
    }

    for (let i = 0; i < (profile.certifications || []).length; i++) {
      const c = profile.certifications![i];
      if (!c?.name) continue;
      const key = `cert_${this.normalizeKey(c.name)}`;
      seeds.push({
        category: 'certification',
        factKey: key,
        label: c.name,
        value: `${c.name}${c.issuer ? ` (${c.issuer})` : ''}${c.issueDate ? ` — ${c.issueDate}` : ''}`,
        structuredData: c as any,
        source,
        confidence: 0.95,
      });
    }

    if (profile.preferences?.noticePeriodDays !== undefined) {
      seeds.push({
        category: 'authorization',
        factKey: 'notice_period_days',
        label: 'Notice Period',
        value: `${profile.preferences.noticePeriodDays} days`,
        structuredData: { noticePeriodDays: profile.preferences.noticePeriodDays },
        source,
        confidence: 0.98,
      });
    }

    if (profile.preferences?.workAuthorization?.length) {
      seeds.push({
        category: 'authorization',
        factKey: 'work_authorization',
        label: 'Work Authorization',
        value: profile.preferences.workAuthorization.join(', '),
        structuredData: { countries: profile.preferences.workAuthorization },
        source,
        confidence: 0.98,
      });
    }

    if (profile.preferences?.minSalary !== undefined || profile.preferences?.maxSalary !== undefined) {
      const cur = profile.preferences.currency || 'INR';
      seeds.push({
        category: 'preference',
        factKey: 'salary_expectation',
        label: 'Compensation Expectation',
        value: `${cur} ${profile.preferences.minSalary ?? 0} - ${profile.preferences.maxSalary ?? 'Flexible'}`,
        structuredData: {
          minSalary: profile.preferences.minSalary,
          maxSalary: profile.preferences.maxSalary,
          currency: cur,
        },
        source,
        confidence: 0.98,
      });
    }

    let syncedFactsCount = 0;
    for (const seed of seeds) {
      const existing = await CandidateFact.findOne({
        userId,
        category: seed.category,
        factKey: seed.factKey,
      });

      if (existing) {
        // Never overwrite facts that the user has manually verified, edited, or rejected
        if (
          existing.editedByUser ||
          existing.verificationStatus === 'edited' ||
          existing.verificationStatus === 'rejected'
        ) {
          continue;
        }
        existing.label = seed.label;
        existing.value = seed.value;
        existing.structuredData = seed.structuredData;
        if (sourceResumeId && mongoose.Types.ObjectId.isValid(sourceResumeId)) {
          existing.sourceResumeId = sourceResumeId as any;
        }
        await existing.save();
        syncedFactsCount++;
      } else {
        await CandidateFact.create({
          userId,
          organizationId: organizationId || profile.organizationId,
          category: seed.category,
          factKey: seed.factKey,
          label: seed.label,
          value: seed.value,
          structuredData: seed.structuredData,
          source: seed.source,
          sourceResumeId:
            sourceResumeId && mongoose.Types.ObjectId.isValid(sourceResumeId)
              ? sourceResumeId
              : undefined,
          confidence: seed.confidence,
          verificationStatus: profile.isVerified ? 'verified' : 'pending',
          verifiedAt: profile.isVerified ? new Date() : undefined,
          editedByUser: false,
        });
        syncedFactsCount++;
      }
    }

    const memory = await this.recomputeCareerMemory(userId, organizationId || profile.organizationId?.toString());
    return { memory, syncedFactsCount };
  }

  /**
   * Recompute CareerMemory aggregate counts, verified skills, and application history count.
   */
  public async recomputeCareerMemory(
    userId: string,
    organizationId?: string
  ): Promise<ICareerMemoryDocument> {
    const [profile, facts, totalApps] = await Promise.all([
      CandidateProfile.findOne({ userId }),
      CandidateFact.find({ userId }),
      Application.countDocuments({ userId, status: { $in: ['applied', 'under_review', 'interview', 'offer'] } }),
    ]);

    const verifiedSkills = facts
      .filter((f) => f.category === 'skill' && f.verificationStatus !== 'rejected')
      .map((f) => f.structuredData?.name || f.label);

    const verifiedFactsCount = facts.filter(
      (f) => f.verificationStatus === 'verified' || f.verificationStatus === 'edited'
    ).length;
    const pendingFactsCount = facts.filter((f) => f.verificationStatus === 'pending').length;

    const minSal = profile?.preferences?.minSalary;
    const maxSal = profile?.preferences?.maxSalary;
    const currency = profile?.preferences?.currency || 'INR';

    const minAnnualInr =
      currency.toUpperCase() === 'INR' && typeof minSal === 'number' ? minSal : undefined;
    const maxAnnualInr =
      currency.toUpperCase() === 'INR' && typeof maxSal === 'number' ? maxSal : undefined;

    const existingMemory = await CareerMemory.findOne({ userId });

    const updated = await CareerMemory.findOneAndUpdate(
      { userId },
      {
        $set: {
          userId,
          organizationId: organizationId || profile?.organizationId || existingMemory?.organizationId,
          headline: profile?.headline || existingMemory?.headline || '',
          careerGoals: profile?.careerGoals || existingMemory?.careerGoals || '',
          targetRoles: profile?.preferences?.desiredJobTitles || existingMemory?.targetRoles || [],
          preferredLocations: profile?.preferences?.desiredCountries || existingMemory?.preferredLocations || [],
          workplacePreference: profile?.preferences?.workplaceType || existingMemory?.workplacePreference || 'remote',
          verifiedSkills:
            verifiedSkills.length > 0
              ? Array.from(new Set(verifiedSkills))
              : (profile?.skills || []).map((s) => s.name),
          certifications: profile?.certifications || existingMemory?.certifications || [],
          salaryExpectation: {
            minAnnualInr: minAnnualInr ?? existingMemory?.salaryExpectation?.minAnnualInr,
            maxAnnualInr: maxAnnualInr ?? existingMemory?.salaryExpectation?.maxAnnualInr,
            minLpa:
              minAnnualInr !== undefined
                ? Number((minAnnualInr / 100000).toFixed(2))
                : existingMemory?.salaryExpectation?.minLpa,
            maxLpa:
              maxAnnualInr !== undefined
                ? Number((maxAnnualInr / 100000).toFixed(2))
                : existingMemory?.salaryExpectation?.maxLpa,
            currency,
          },
          noticePeriodDays:
            profile?.preferences?.noticePeriodDays ?? existingMemory?.noticePeriodDays ?? 30,
          workAuthorization:
            profile?.preferences?.workAuthorization || existingMemory?.workAuthorization || [],
          verifiedFactsCount,
          pendingFactsCount,
          totalApplicationsSubmitted: totalApps,
          lastSyncedAt: new Date(),
        },
      },
      { upsert: true, new: true }
    );

    return updated as unknown as ICareerMemoryDocument;
  }

  public async getCareerTwin(userId: string): Promise<{
    memory: ICareerMemoryDocument | null;
    facts: ICandidateFactDocument[];
    recentVerifications: any[];
    documentHistory: any[];
    recentApplications: any[];
    resumeVersions: any[];
  }> {
    let memory: ICareerMemoryDocument | null = await CareerMemory.findOne({ userId });
    const profile = await CandidateProfile.findOne({ userId });

    if (!memory && profile) {
      const synced = await this.syncFromProfileAndResume(userId, profile.organizationId?.toString());
      memory = synced.memory;
    }

    const [facts, recentVerifications, documentHistory, recentApplications, resumeVersions] =
      await Promise.all([
        CandidateFact.find({ userId }).sort({ category: 1, updatedAt: -1 }),
        FactVerification.find({ userId }).sort({ createdAt: -1 }).limit(30),
        DocumentGenerationHistory.find({ userId })
          .populate('jobId', 'title company')
          .sort({ createdAt: -1 })
          .limit(30),
        Application.find({ userId })
          .populate('jobId', 'title company location')
          .sort({ updatedAt: -1 })
          .limit(10)
          .select('status updatedAt jobId submissionResult.submittedAt submissionResult.confirmationId'),
        ResumeVersion.find({ userId })
          .populate('jobId', 'title company')
          .sort({ createdAt: -1 })
          .limit(20),
      ]);

    return {
      memory,
      facts,
      recentVerifications,
      documentHistory,
      recentApplications,
      resumeVersions,
    };
  }

  public async verifyOrEditFact(
    userId: string,
    factId: string,
    payload: {
      action: 'verified' | 'edited' | 'rejected' | 'restored';
      label?: string;
      value?: string;
      structuredData?: Record<string, any>;
      note?: string;
    }
  ): Promise<{ fact: ICandidateFactDocument; memory: ICareerMemoryDocument }> {
    const fact = await CandidateFact.findOne({ _id: factId, userId });
    if (!fact) {
      throw createHttpError('Candidate fact not found', 404);
    }

    const previousValue = fact.value;

    if (payload.label) fact.label = payload.label.trim();
    if (payload.value) fact.value = payload.value.trim();
    if (payload.structuredData) {
      fact.structuredData = { ...(fact.structuredData || {}), ...payload.structuredData };
    }

    if (payload.action === 'verified' || payload.action === 'restored') {
      fact.verificationStatus = 'verified';
      fact.verifiedAt = new Date();
    } else if (payload.action === 'edited') {
      fact.verificationStatus = 'edited';
      fact.editedByUser = true;
      fact.verifiedAt = new Date();
    } else if (payload.action === 'rejected') {
      fact.verificationStatus = 'rejected';
      fact.editedByUser = true;
    }

    await fact.save();

    await FactVerification.create({
      userId,
      organizationId: fact.organizationId,
      factId: fact._id,
      category: fact.category,
      action: payload.action,
      previousValue,
      newValue: fact.value,
      note: payload.note,
      verifiedByUserId: userId as any,
    });

    // Propagate user-verified edits/rejections back to CandidateProfile where directly mappable
    if (fact.category === 'skill') {
      const profile = await CandidateProfile.findOne({ userId });
      if (profile) {
        const originalSkillName = fact.structuredData?.name || fact.label;
        if (payload.action === 'rejected') {
          profile.skills = profile.skills.filter(
            (s) => s.name.toLowerCase() !== originalSkillName.toLowerCase()
          );
          await profile.save();
        } else if (payload.action === 'edited' && payload.label) {
          const idx = profile.skills.findIndex(
            (s) => s.name.toLowerCase() === originalSkillName.toLowerCase()
          );
          if (idx >= 0) {
            profile.skills[idx].name = payload.label.trim();
            fact.structuredData = { ...(fact.structuredData || {}), name: payload.label.trim() };
            await fact.save();
          } else {
            profile.skills.push({ name: payload.label.trim() });
          }
          await profile.save();
        }
      }
    } else if (fact.category === 'goal' && (payload.action === 'edited' || payload.action === 'verified')) {
      await CandidateProfile.updateOne({ userId }, { $set: { careerGoals: fact.value } });
    }

    const memory = await this.recomputeCareerMemory(userId, fact.organizationId?.toString());
    return { fact, memory };
  }

  public async addManualFact(
    userId: string,
    organizationId: string | undefined,
    payload: {
      category: FactCategory;
      label: string;
      value: string;
      structuredData?: Record<string, any>;
      verificationStatus?: 'pending' | 'verified' | 'edited' | 'rejected';
    }
  ): Promise<{ fact: ICandidateFactDocument; memory: ICareerMemoryDocument }> {
    const factKey = `${payload.category}_${this.normalizeKey(payload.label)}_${Date.now()}`;
    const status = payload.verificationStatus || 'verified';

    const fact = await CandidateFact.create({
      userId,
      organizationId,
      category: payload.category,
      factKey,
      label: payload.label.trim(),
      value: payload.value.trim(),
      structuredData: payload.structuredData,
      source: 'manual_entry',
      confidence: 1,
      verificationStatus: status,
      verifiedAt: status === 'verified' ? new Date() : undefined,
      editedByUser: true,
    });

    await FactVerification.create({
      userId,
      organizationId,
      factId: fact._id,
      category: fact.category,
      action: 'verified',
      newValue: fact.value,
      note: 'Added directly by candidate',
      verifiedByUserId: userId as any,
    });

    if (payload.category === 'skill' && status !== 'rejected') {
      const profile = await CandidateProfile.findOne({ userId });
      if (profile && !profile.skills.some((s) => s.name.toLowerCase() === payload.label.trim().toLowerCase())) {
        profile.skills.push({ name: payload.label.trim(), level: 'intermediate' });
        await profile.save();
      }
    } else if (payload.category === 'certification') {
      const profile = await CandidateProfile.findOne({ userId });
      if (profile) {
        profile.certifications = profile.certifications || [];
        profile.certifications.push({
          name: payload.label.trim(),
          issuer: payload.structuredData?.issuer,
          issueDate: payload.structuredData?.issueDate,
          credentialId: payload.structuredData?.credentialId,
        });
        await profile.save();
      }
    }

    const memory = await this.recomputeCareerMemory(userId, organizationId);
    return { fact, memory };
  }

  public async updateCareerMemory(
    userId: string,
    organizationId: string | undefined,
    updates: Record<string, any>
  ): Promise<ICareerMemoryDocument> {
    const profile = await CandidateProfile.findOne({ userId });
    if (profile) {
      if (typeof updates.careerGoals === 'string') {
        profile.careerGoals = updates.careerGoals;
      }
      if (typeof updates.headline === 'string' && updates.headline.trim()) {
        profile.headline = updates.headline.trim();
      }
      if (Array.isArray(updates.targetRoles)) {
        profile.preferences.desiredJobTitles = updates.targetRoles;
      }
      if (Array.isArray(updates.preferredLocations)) {
        profile.preferences.desiredCountries = updates.preferredLocations;
      }
      if (updates.workplacePreference) {
        profile.preferences.workplaceType = updates.workplacePreference;
      }
      if (typeof updates.noticePeriodDays === 'number') {
        profile.preferences.noticePeriodDays = updates.noticePeriodDays;
      }
      if (Array.isArray(updates.workAuthorization)) {
        profile.preferences.workAuthorization = updates.workAuthorization;
      }
      if (Array.isArray(updates.certifications)) {
        profile.certifications = updates.certifications;
      }
      if (updates.salaryExpectation) {
        if (updates.salaryExpectation.minAnnualInr === null || updates.salaryExpectation.minLpa === null) {
          profile.preferences.minSalary = undefined;
        } else if (typeof updates.salaryExpectation.minAnnualInr === 'number') {
          profile.preferences.minSalary = updates.salaryExpectation.minAnnualInr;
          profile.preferences.currency = updates.salaryExpectation.currency || 'INR';
        } else if (typeof updates.salaryExpectation.minLpa === 'number') {
          profile.preferences.minSalary = Math.round(updates.salaryExpectation.minLpa * 100000);
          profile.preferences.currency = 'INR';
        }
        if (updates.salaryExpectation.maxAnnualInr === null || updates.salaryExpectation.maxLpa === null) {
          profile.preferences.maxSalary = undefined;
        } else if (typeof updates.salaryExpectation.maxAnnualInr === 'number') {
          profile.preferences.maxSalary = updates.salaryExpectation.maxAnnualInr;
        } else if (typeof updates.salaryExpectation.maxLpa === 'number') {
          profile.preferences.maxSalary = Math.round(updates.salaryExpectation.maxLpa * 100000);
        }
      }
      await profile.save();
    }

    await CareerMemory.findOneAndUpdate(
      { userId },
      {
        $set: {
          userId,
          organizationId: organizationId || profile?.organizationId,
          ...(updates.summary !== undefined ? { summary: updates.summary } : {}),
          ...(updates.careerGoals !== undefined ? { careerGoals: updates.careerGoals } : {}),
          ...(updates.approvedMemoryNotes !== undefined
            ? {
                approvedMemoryNotes: updates.approvedMemoryNotes.map((n: any) => ({
                  ...n,
                  updatedAt: new Date(),
                })),
              }
            : {}),
        },
      },
      { upsert: true }
    );

    return this.recomputeCareerMemory(userId, organizationId);
  }

  /**
   * Anti-hallucination guard: checks AI-generated resume highlighted skills / claims
   * against verified candidate skills and non-rejected CandidateFacts.
   */
  public async guardNoHallucinatedFacts(
    userId: string,
    proposedSkills: string[],
    fallbackVerifiedSkills: string[]
  ): Promise<{
    verifiedOnlySkills: string[];
    blockedClaims: string[];
    factGrounded: boolean;
  }> {
    const facts = await CandidateFact.find({
      userId,
      verificationStatus: { $ne: 'rejected' },
    });

    const verifiedSkillSet = new Set<string>(
      fallbackVerifiedSkills.map((s) => s.toLowerCase().trim())
    );
    const verifiedCorpusParts: string[] = [...fallbackVerifiedSkills];

    for (const f of facts) {
      verifiedCorpusParts.push(f.label, f.value);
      if (f.category === 'skill') {
        verifiedSkillSet.add((f.structuredData?.name || f.label).toLowerCase().trim());
      }
    }

    const corpus = verifiedCorpusParts.join(' \n ');
    const verifiedOnlySkills: string[] = [];
    const blockedClaims: string[] = [];

    const hasToken = (text: string, token: string): boolean => {
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(^|[^a-zA-Z0-9+#.])${escaped}(?=$|[^a-zA-Z0-9+#.]|\\.(?!\\w))`, 'i').test(text);
    };

    for (const skill of proposedSkills) {
      const clean = skill.trim();
      const lower = clean.toLowerCase();
      if (!clean) continue;
      if (verifiedSkillSet.has(lower) || hasToken(corpus, clean)) {
        verifiedOnlySkills.push(clean);
      } else {
        blockedClaims.push(clean);
      }
    }

    return {
      verifiedOnlySkills,
      blockedClaims,
      factGrounded: blockedClaims.length === 0,
    };
  }
}
