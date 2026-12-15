import mongoose from 'mongoose';
import { config } from '../config';
import { ICandidateProfileDocument } from '../models/CandidateProfile';
import { IJobDocument } from '../models/Job';
import { JobMatch, IJobMatchDocument } from '../models/JobMatch';
import { AutomationSettings, IAutomationSettingsDocument } from '../models/AutomationSettings';
import {
  IJobMatchResult,
  MatchRecommendation,
  IMatchBreakdown,
  IScoringWeights,
  DEFAULT_SCORING_WEIGHTS,
  DEFAULT_MATCH_THRESHOLD,
  DEFAULT_STRONG_MATCH_THRESHOLD,
} from '@hirvanta/shared';
import { AIService } from './AIService';
import { logger } from '../utils/logger';

export interface IExtendedJobMatchResult extends IJobMatchResult {
  reasonsForMatching: string[];
  reasonsForRejection: string[];
  applicationRecommendation: 'auto_apply' | 'review_first' | 'skip';
}

export class JobMatchingService {
  private aiService: AIService;

  constructor() {
    this.aiService = AIService.getInstance();
  }

  /**
   * Evaluates candidate profile against a job posting, computing explainable weighted scores and vector similarity
   */
  public async evaluateMatch(
    profile: ICandidateProfileDocument,
    job: IJobDocument,
    settings?: IAutomationSettingsDocument | null
  ): Promise<IExtendedJobMatchResult> {
    let weights: IScoringWeights = settings?.scoringWeights || DEFAULT_SCORING_WEIGHTS;
    const totalWeightSum =
      (weights.skills || 0) +
      (weights.experience || 0) +
      (weights.jobTitle || 0) +
      (weights.location || 0) +
      (weights.seniority || 0) +
      (weights.keywords || 0);
    if (totalWeightSum < 95 || totalWeightSum > 105) {
      weights = DEFAULT_SCORING_WEIGHTS;
    }
    const threshold = settings?.autoApplyThreshold || DEFAULT_MATCH_THRESHOLD;

    // 1. Mandatory Eligibility Check (Domain, Seniority, Workplace, Location, Employment Type, Salary)
    const {
      isEligible,
      eligibilityReason,
      rejectionReasons,
      workModeCompatible,
      employmentTypeCompatible,
      salaryCompatible,
    } = this.checkEligibility(profile, job, settings);

    // 2. Comprehensive Skills & Project Tech Match (35%)
    const profileSkillNames = (profile.skills || []).map((s) => s.name).filter(Boolean);
    const projectTechNames = (profile.projects || []).flatMap((p) =>
      (p.technologiesUsed || []).filter(Boolean)
    );
    const workTechNames = (profile.workHistory || []).flatMap((w) =>
      (w.technologiesUsed || []).filter(Boolean)
    );
    const candidateSkillsRaw = Array.from(
      new Set([...profileSkillNames, ...projectTechNames, ...workTechNames].map((s) => s.trim()))
    );
    const candidateSkillNormMap = new Map<string, string>();
    for (const s of candidateSkillsRaw) {
      const norm = this.normalizeSkill(s);
      if (norm && !candidateSkillNormMap.has(norm)) {
        candidateSkillNormMap.set(norm, s);
      }
    }

    const fullJobText = `${job.title} ${job.description || ''} ${(job.skillsRequired || []).join(' ')} ${(job.requirements || []).join(' ')}`;
    const jobSpecifiedSkills = Array.from(
      new Set((job.skillsRequired || []).map((s) => s.trim()).filter(Boolean))
    );
    const effectiveJobSkills =
      jobSpecifiedSkills.length > 0
        ? jobSpecifiedSkills
        : this.extractSkillsFromText(fullJobText);

    const matchedSkillsRaw: string[] = [];
    const missingSkillsRaw: string[] = [];
    const seenMatchedNorm = new Set<string>();
    const seenMissingNorm = new Set<string>();

    for (const reqSkill of effectiveJobSkills) {
      const reqNorm = this.normalizeSkill(reqSkill);
      if (!reqNorm) continue;

      const matched =
        candidateSkillNormMap.has(reqNorm) ||
        this.isSkillMentionedInText(reqSkill, candidateSkillsRaw.join(' '));

      if (matched) {
        if (!seenMatchedNorm.has(reqNorm)) {
          seenMatchedNorm.add(reqNorm);
          matchedSkillsRaw.push(reqSkill);
        }
      } else if (!seenMissingNorm.has(reqNorm)) {
        seenMissingNorm.add(reqNorm);
        missingSkillsRaw.push(reqSkill);
      }
    }

    // Also include candidate skills that explicitly appear in the job text when no structured skills were listed
    if (jobSpecifiedSkills.length === 0) {
      for (const candSkill of candidateSkillsRaw) {
        const candNorm = this.normalizeSkill(candSkill);
        if (candNorm && !seenMatchedNorm.has(candNorm) && this.isSkillMentionedInText(candSkill, fullJobText)) {
          seenMatchedNorm.add(candNorm);
          matchedSkillsRaw.push(candSkill);
        }
      }
    }

    const totalEvaluatedSkills = matchedSkillsRaw.length + missingSkillsRaw.length;
    const skillMatchRatio =
      totalEvaluatedSkills > 0
        ? Math.max(0, Math.min(1, matchedSkillsRaw.length / totalEvaluatedSkills))
        : 0;
    const skillsScore = Math.round(skillMatchRatio * weights.skills);

    // 3. Experience Match (25%)
    const experienceScore = this.calculateExperienceScore(
      profile.yearsOfExperience || 0,
      job.experienceLevel,
      weights.experience
    );

    // 4. Job Title Match (15%)
    const jobTitleScore = this.calculateTitleScore(
      profile.headline || '',
      profile.preferences?.desiredJobTitles || [],
      job.title,
      weights.jobTitle
    );

    // 5. Location / Workplace Type Match (10%)
    const locationScore = this.calculateLocationScore(profile, job, weights.location);

    // 6. Seniority Match (10%)
    const seniorityScore = this.calculateSeniorityScore(
      profile.yearsOfExperience || 0,
      job.experienceLevel,
      weights.seniority
    );

    // 7. Keywords / Project & Education Alignment (5%)
    const keywordsScore = this.calculateKeywordsScore(profile, job, weights.keywords);

    let totalScore =
      skillsScore +
      experienceScore +
      jobTitleScore +
      locationScore +
      seniorityScore +
      keywordsScore;

    // Optional vector embedding similarity adjustment
    const vectorSimilarity = await this.computeVectorSimilarity(profile, job);
    if (vectorSimilarity !== undefined) {
      totalScore = Math.round(totalScore * 0.8 + vectorSimilarity * 100 * 0.2);
    }

    totalScore = Math.max(0, Math.min(100, totalScore));

    let recommendation: MatchRecommendation = 'not_recommended';
    if (!isEligible || totalScore < 50) {
      recommendation = 'not_recommended';
    } else if (totalScore >= DEFAULT_STRONG_MATCH_THRESHOLD) {
      recommendation = 'strong_match';
    } else if (totalScore >= threshold) {
      recommendation = 'moderate_match';
    } else {
      recommendation = 'weak_match';
    }

    const applicationRecommendation: 'auto_apply' | 'review_first' | 'skip' =
      !isEligible || totalScore < 50
        ? 'skip'
        : totalScore >= threshold
        ? 'auto_apply'
        : 'review_first';

    const reasonsForMatching: string[] = [];
    if (matchedSkillsRaw.length > 0) {
      reasonsForMatching.push(
        `Skills overlap (${matchedSkillsRaw.length}): ${matchedSkillsRaw.slice(0, 6).join(', ')}`
      );
    }
    if (jobTitleScore >= Math.round(weights.jobTitle * 0.75)) {
      reasonsForMatching.push(`Role title "${job.title}" aligns with target titles/headline.`);
    }
    if (locationScore >= weights.location) {
      reasonsForMatching.push(`Workplace (${job.workplaceType}) & location (${job.location}) fit candidate preference.`);
    }
    if (experienceScore >= Math.round(weights.experience * 0.8)) {
      reasonsForMatching.push(`Candidate experience (${profile.yearsOfExperience} yrs) meets ${job.experienceLevel} level.`);
    }
    if ((profile.education || []).length > 0) {
      reasonsForMatching.push(`Verified education credentials (${profile.education[0].degree}) on file.`);
    }
    if (employmentTypeCompatible) {
      reasonsForMatching.push(`Employment type (${job.employmentType || 'full_time'}) matches candidate preference.`);
    }
    if (salaryCompatible && (job.salaryAnnualInrMax || job.salaryMax)) {
      const salLabel = job.salaryLpaMax
        ? `INR ${job.salaryLpaMin || job.salaryLpaMax}-${job.salaryLpaMax} LPA`
        : `${job.salaryCurrency || 'USD'} ${(job.salaryMax || job.salaryMin || 0).toLocaleString()}`;
      reasonsForMatching.push(`Disclosed compensation (${salLabel}) satisfies salary expectation.`);
    }
    if (job.employerVerified) {
      reasonsForMatching.push(`Verified official employer ATS board (${job.source}).`);
    }

    const reasonsForRejection: string[] = [...rejectionReasons];
    if (missingSkillsRaw.length > 0) {
      reasonsForRejection.push(`Missing listed skills: ${missingSkillsRaw.slice(0, 5).join(', ')}`);
    }
    if (totalScore < threshold && isEligible) {
      reasonsForRejection.push(`Score (${totalScore}%) is below auto-apply threshold (${threshold}%).`);
    }

    const breakdown: IMatchBreakdown = {
      skillsScore,
      experienceScore,
      jobTitleScore,
      locationScore,
      seniorityScore,
      keywordsScore,
      workModeCompatible,
      employmentTypeCompatible,
      salaryCompatible,
    };

    const reasoning = this.generateReasoning({
      totalScore,
      recommendation,
      isEligible,
      eligibilityReason,
      matchedCount: matchedSkillsRaw.length,
      totalRequired: Math.max(matchedSkillsRaw.length, jobSpecifiedSkills.length),
      jobTitle: job.title,
      company: job.company,
    });

    const result: IExtendedJobMatchResult = {
      jobId: job._id.toString(),
      userId: profile.userId.toString(),
      matchScore: totalScore,
      recommendation,
      breakdown,
      matchedSkills: matchedSkillsRaw,
      missingSkills: missingSkillsRaw,
      eligibility: isEligible,
      eligibilityReason: isEligible ? undefined : eligibilityReason,
      reasoning,
      reasonsForMatching,
      reasonsForRejection,
      applicationRecommendation,
      vectorSimilarity,
      matchedAt: new Date().toISOString(),
    };

    if (mongoose.connection.readyState === 1) {
      await JobMatch.findOneAndUpdate(
        { userId: profile.userId, jobId: job._id },
        {
          userId: profile.userId,
          organizationId: profile.organizationId,
          jobId: job._id,
          matchScore: totalScore,
          recommendation,
          breakdown,
          matchedSkills: matchedSkillsRaw,
          missingSkills: missingSkillsRaw,
          eligibility: isEligible,
          eligibilityReason: isEligible ? undefined : eligibilityReason,
          reasoning,
          reasonsForMatching,
          reasonsForRejection,
          applicationRecommendation,
          vectorSimilarity,
          matchedAt: new Date(),
        },
        { upsert: true, new: true }
      );
    }

    return result;
  }

  private checkEligibility(
    profile: ICandidateProfileDocument,
    job: IJobDocument,
    settings?: IAutomationSettingsDocument | null
  ): {
    isEligible: boolean;
    eligibilityReason?: string;
    rejectionReasons: string[];
    workModeCompatible: boolean;
    employmentTypeCompatible: boolean;
    salaryCompatible: boolean;
  } {
    const jTitle = job.title.toLowerCase();
    const rejectionReasons: string[] = [];
    let workModeCompatible = true;
    let employmentTypeCompatible = true;
    let salaryCompatible = true;

    const candidateIsTech =
      (profile.preferences?.desiredJobTitles || []).some((t: string) =>
        /developer|engineer|software|full\s*stack|frontend|backend|mern|react|node|tech/i.test(t)
      ) || /developer|engineer|software|full\s*stack|mern/i.test(profile.headline || '');

    if (candidateIsTech) {
      const isTechJob =
        /developer|engineer|software|full\s*stack|frontend|backend|mern|react|node|javascript|typescript|web|tech|programmer|architect|qa|devops|cloud|ai\b|data/i.test(
          jTitle
        );
      if (!isTechJob) {
        const reason = `Role '${job.title}' is outside candidate target software engineering domain`;
        return {
          isEligible: false,
          eligibilityReason: reason,
          rejectionReasons: [reason],
          workModeCompatible,
          employmentTypeCompatible,
          salaryCompatible,
        };
      }

      const isNonSoftwareDiscipline =
        /\b(mechanical|civil|chemical|structural|electrical|petroleum|aerospace|hardware|hvac|cfd|piping|metallurg|mining)\b/i.test(
          jTitle
        );
      if (isNonSoftwareDiscipline) {
        const reason = `Role '${job.title}' is a physical/mechanical engineering discipline, outside candidate software engineering scope`;
        return {
          isEligible: false,
          eligibilityReason: reason,
          rejectionReasons: [reason],
          workModeCompatible,
          employmentTypeCompatible,
          salaryCompatible,
        };
      }

      const isSalesOrBusiness =
        /\b(sales engineer|solutions architect - pre-sales|solutions consultant|account executive|recruiter|sales manager|operations expert)\b/i.test(
          jTitle
        );
      if (isSalesOrBusiness) {
        const reason = `Role '${job.title}' is a sales/pre-sales role outside candidate development scope`;
        return {
          isEligible: false,
          eligibilityReason: reason,
          rejectionReasons: [reason],
          workModeCompatible,
          employmentTypeCompatible,
          salaryCompatible,
        };
      }
    }

    if ((profile.yearsOfExperience || 0) <= 2) {
      const isSeniorExecutive =
        /\b(lead|principal|staff|director|head of|vp|architect|distinguished|engineering manager)\b/i.test(jTitle) ||
        ['lead', 'executive'].includes(job.experienceLevel);
      if (isSeniorExecutive) {
        const reason = `Candidate experience (${profile.yearsOfExperience} YOE) is not aligned with Staff/Lead/Principal level role '${job.title}'`;
        return {
          isEligible: false,
          eligibilityReason: reason,
          rejectionReasons: [reason],
          workModeCompatible,
          employmentTypeCompatible,
          salaryCompatible,
        };
      }
    }

    if (
      job.workplaceType === 'onsite' &&
      profile.preferences?.workplaceType === 'remote'
    ) {
      workModeCompatible = false;
      const reason = 'Job is strictly On-Site while candidate preference is 100% Remote';
      return {
        isEligible: false,
        eligibilityReason: reason,
        rejectionReasons: [reason],
        workModeCompatible,
        employmentTypeCompatible,
        salaryCompatible,
      };
    }

    if (
      settings?.allowedWorkplaceTypes?.length &&
      !settings.allowedWorkplaceTypes.includes('any') &&
      job.workplaceType &&
      job.workplaceType !== 'any' &&
      !settings.allowedWorkplaceTypes.includes(job.workplaceType)
    ) {
      workModeCompatible = false;
      const reason = `Work mode (${job.workplaceType}) is outside allowed settings (${settings.allowedWorkplaceTypes.join(', ')})`;
      return {
        isEligible: false,
        eligibilityReason: reason,
        rejectionReasons: [reason],
        workModeCompatible,
        employmentTypeCompatible,
        salaryCompatible,
      };
    }

    // Employment type check if specified
    if (
      job.employmentType &&
      profile.preferences?.employmentTypes &&
      profile.preferences.employmentTypes.length > 0 &&
      !profile.preferences.employmentTypes.includes(job.employmentType)
    ) {
      employmentTypeCompatible = false;
      rejectionReasons.push(
        `Employment type (${job.employmentType}) differs from preferred (${profile.preferences.employmentTypes.join(', ')})`
      );
    }

    // Salary expectation check with INR annual / LPA normalization
    if (profile.preferences?.minSalary && profile.preferences.minSalary > 0) {
      const candCurrency = (profile.preferences.currency || 'USD').toUpperCase();
      const fxToInr: Record<string, number> = { INR: 1, USD: 84, EUR: 91, GBP: 106, CAD: 61, AUD: 55, SGD: 63 };
      const candMinInr = Math.round(profile.preferences.minSalary * (fxToInr[candCurrency] || 84));
      const jobMaxInr =
        job.salaryAnnualInrMax ||
        (job.salaryMax ? Math.round(job.salaryMax * (fxToInr[(job.salaryCurrency || 'USD').toUpperCase()] || 84)) : undefined);

      if (jobMaxInr && jobMaxInr < candMinInr) {
        salaryCompatible = false;
        const reason = `Listed max salary (~INR ${(jobMaxInr / 100000).toFixed(1)} LPA) is below candidate minimum (~INR ${(candMinInr / 100000).toFixed(1)} LPA)`;
        return {
          isEligible: false,
          eligibilityReason: reason,
          rejectionReasons: [...rejectionReasons, reason],
          workModeCompatible,
          employmentTypeCompatible,
          salaryCompatible,
        };
      }
    }

    if (
      job.country &&
      job.country !== 'Worldwide' &&
      profile.country !== job.country &&
      !(profile.preferences?.desiredCountries || []).some(
        (c) => c.toLowerCase().includes((job.country || '').toLowerCase())
      ) &&
      job.workplaceType !== 'remote'
    ) {
      const reason = `Work location in ${job.country} is outside candidate authorized countries`;
      return {
        isEligible: false,
        eligibilityReason: reason,
        rejectionReasons: [...rejectionReasons, reason],
        workModeCompatible,
        employmentTypeCompatible,
        salaryCompatible,
      };
    }

    return {
      isEligible: true,
      rejectionReasons,
      workModeCompatible,
      employmentTypeCompatible,
      salaryCompatible,
    };
  }

  private calculateExperienceScore(
    candidateYears: number,
    level: string,
    maxWeight: number
  ): number {
    let targetYears = 2;
    switch (level) {
      case 'fresher':
      case 'internship':
        targetYears = 0;
        break;
      case 'junior':
        targetYears = 1;
        break;
      case 'mid':
        targetYears = 2;
        break;
      case 'senior':
        targetYears = 5;
        break;
      case 'lead':
      case 'executive':
        targetYears = 8;
        break;
    }

    if (candidateYears >= targetYears) {
      return maxWeight;
    }
    if (candidateYears <= 0) {
      return 0;
    }
    const ratio = Math.max(0, Math.min(1, candidateYears / Math.max(1, targetYears)));
    return Math.round(ratio * maxWeight);
  }

  private calculateTitleScore(
    headline: string,
    desiredTitles: string[],
    jobTitle: string,
    maxWeight: number
  ): number {
    const jTitle = jobTitle.toLowerCase();

    // 1. Direct or partial match with candidate desired titles
    const matchesDesired = (desiredTitles || []).some((t) => {
      const lower = t.toLowerCase();
      return jTitle.includes(lower) || lower.includes(jTitle);
    });
    if (matchesDesired) return maxWeight;

    // 2. High-value technical role alignment (full stack, mern, frontend, backend, react, node, software engineer)
    const coreTechRoles = [
      'full stack',
      'fullstack',
      'mern',
      'frontend',
      'backend',
      'software engineer',
      'web developer',
      'react',
      'node',
    ];
    const matchesCoreTech = coreTechRoles.some((r) => jTitle.includes(r));
    if (matchesCoreTech) return Math.round(maxWeight * 0.9);

    // 3. Match with words in headline
    const matchesHeadline = (headline || '')
      .toLowerCase()
      .split(' ')
      .some((word) => word.length > 3 && jTitle.includes(word));
    if (matchesHeadline) return Math.round(maxWeight * 0.75);

    // 4. General developer / engineer title match
    if (/developer|engineer|software/i.test(jTitle)) {
      return Math.round(maxWeight * 0.5);
    }

    return 0; // Completely non-matching titles get 0
  }

  private calculateLocationScore(
    profile: ICandidateProfileDocument,
    job: IJobDocument,
    maxWeight: number
  ): number {
    if (job.workplaceType === 'remote') return maxWeight;
    const jobLoc = (job.location || '').trim().toLowerCase();
    const jobCountry = (job.country || '').trim().toLowerCase();
    const candLoc = (profile.currentLocation || '').trim().toLowerCase();
    const candCountry = (profile.country || '').trim().toLowerCase();

    if (
      (candLoc && jobLoc && (jobLoc.includes(candLoc) || candLoc.includes(jobLoc))) ||
      (candCountry && jobCountry && jobCountry === candCountry) ||
      (profile.preferences?.desiredCountries || []).some(
        (c) => c && jobCountry && c.trim().toLowerCase() === jobCountry
      )
    ) {
      return maxWeight;
    }
    return Math.round(maxWeight * 0.4);
  }

  private normalizeSkill(skill: string): string {
    const cleaned = (skill || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const aliasMap: Record<string, string> = {
      'react.js': 'react',
      reactjs: 'react',
      'node.js': 'node',
      nodejs: 'node',
      'express.js': 'express',
      expressjs: 'express',
      'next.js': 'nextjs',
      'vue.js': 'vue',
      vuejs: 'vue',
      js: 'javascript',
      ts: 'typescript',
      'rest api': 'rest apis',
      restful: 'rest apis',
      postgres: 'postgresql',
      mongo: 'mongodb',
      k8s: 'kubernetes',
      'c#': 'csharp',
      'c++': 'cpp',
      golang: 'go',
    };
    return aliasMap[cleaned] || cleaned;
  }

  private isSkillMentionedInText(skill: string, text: string): boolean {
    const normSkill = this.normalizeSkill(skill);
    if (!normSkill || !text) return false;
    const rawLower = skill.trim().toLowerCase();
    const escapedRaw = rawLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedNorm = normSkill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(
      `(?:^|[^a-z0-9_+#.])(?:${escapedRaw}|${escapedNorm})(?:$|[^a-z0-9_+#.])`,
      'i'
    );
    return pattern.test(text);
  }

  private extractSkillsFromText(text: string): string[] {
    const dictionary = [
      'TypeScript', 'JavaScript', 'React', 'Next.js', 'Node.js', 'Express', 'MongoDB',
      'PostgreSQL', 'MySQL', 'Redis', 'Docker', 'Kubernetes', 'AWS', 'GCP', 'Azure',
      'Python', 'Java', 'Go', 'C++', 'C#', 'GraphQL', 'REST APIs', 'Tailwind CSS',
      'HTML', 'CSS', 'Git', 'CI/CD', 'Microservices', 'Playwright', 'Linux',
    ];
    return dictionary.filter((skill) => this.isSkillMentionedInText(skill, text));
  }

  private calculateSeniorityScore(
    years: number,
    level: string,
    maxWeight: number
  ): number {
    if (level === 'senior' && years >= 5) return maxWeight;
    if (level === 'senior' && years < 3) return Math.round(maxWeight * 0.2);
    if (level === 'mid' && years >= 2) return maxWeight;
    if (level === 'mid' && years < 2) return Math.round(maxWeight * 0.7);
    if ((level === 'junior' || level === 'fresher' || level === 'internship') && years <= 3) return maxWeight;
    return Math.round(maxWeight * 0.5);
  }

  private calculateKeywordsScore(
    profile: ICandidateProfileDocument,
    job: IJobDocument,
    maxWeight: number
  ): number {
    const desc = `${job.title || ''} ${job.description || ''}`;
    let hitCount = 0;
    for (const skill of profile.skills || []) {
      if (this.isSkillMentionedInText(skill.name, desc)) {
        hitCount++;
      }
    }
    const ratio = Math.min(1, hitCount / 5);
    return Math.round(ratio * maxWeight);
  }

  private async computeVectorSimilarity(
    profile: ICandidateProfileDocument,
    job: IJobDocument
  ): Promise<number | undefined> {
    try {
      if (mongoose.connection.readyState !== 1) return undefined;
      if (!job.embedding || job.embedding.length === 0) {
        // Generate embedding for job summary
        const jobText = `${job.title} at ${job.company}. Requirements: ${job.skillsRequired.join(', ')}. ${(job.description || '').slice(0, 1000)}`;
        const emb = await this.aiService.generateEmbedding(jobText);
        if (emb && typeof job.save === 'function') {
          job.embedding = emb;
          await job.save();
        }
      }

      if (!profile.embedding || profile.embedding.length === 0) {
        const profileText = `${profile.headline}. Skills: ${profile.skills.map((s) => s.name).join(', ')}. Summary: ${(profile.workHistory || []).map((w) => w.role + ' ' + w.company).join('; ')}`;
        const emb = await this.aiService.generateEmbedding(profileText);
        if (emb && typeof profile.save === 'function') {
          profile.embedding = emb;
          await profile.save();
        }
      }

      if (profile.embedding && job.embedding && profile.embedding.length === job.embedding.length) {
        return this.cosineSimilarity(profile.embedding, job.embedding);
      }
      return undefined;
    } catch (err: any) {
      logger.debug('Vector embedding similarity skipped:', err.message);
      return undefined;
    }
  }

  private cosineSimilarity(vecA: number[], vecB: number[]): number {
    if (vecA.length !== vecB.length) return 0;
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < vecA.length; i++) {
      dotProduct += vecA[i] * vecB[i];
      normA += vecA[i] * vecA[i];
      normB += vecB[i] * vecB[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  private generateReasoning(ctx: {
    totalScore: number;
    recommendation: MatchRecommendation;
    isEligible: boolean;
    eligibilityReason?: string;
    matchedCount: number;
    totalRequired: number;
    jobTitle: string;
    company: string;
  }): string {
    if (!ctx.isEligible) {
      return `Ineligible: ${ctx.eligibilityReason}`;
    }

    if (ctx.recommendation === 'strong_match') {
      return `Exceptional alignment with ${ctx.jobTitle} at ${ctx.company}. Candidate demonstrates ${ctx.matchedCount} of ${ctx.totalRequired} primary core competencies with matching seniority, title expectation, and workplace compatibility.`;
    }

    if (ctx.recommendation === 'moderate_match') {
      return `Solid fit for ${ctx.jobTitle} at ${ctx.company}. Candidate fulfills primary requirements with satisfactory skills overlap (${ctx.matchedCount}/${ctx.totalRequired}).`;
    }

    return `Partial alignment for ${ctx.jobTitle} at ${ctx.company}. Several core requirements or keywords are unfulfilled in candidate background.`;
  }
}
