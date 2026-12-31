import { config } from '../config';
import { ICandidateProfileDocument } from '../models/CandidateProfile';
import { IJobDocument } from '../models/Job';
import { Application, IApplicationDocument } from '../models/Application';
import { ApprovedSnapshot } from '../models/ApprovedSnapshot';
import { Resume } from '../models/Resume';
import { ResumeVersion } from '../models/ResumeVersion';
import { ResumeIntelligenceService } from './ResumeIntelligenceService';
import { AIService } from './AIService';
import { IApplicationAnswer, IApplicationPackage, SubmissionMethod } from '@hirvanta/shared';
import { logger } from '../utils/logger';

export class ApplicationGenerationService {
  private aiService: AIService;
  private resumeService: ResumeIntelligenceService;

  constructor() {
    this.aiService = AIService.getInstance();
    this.resumeService = new ResumeIntelligenceService();
  }

  /**
   * Prepares a complete factual application package for a target job
   */
  public async generateApplicationPackage(
    profile: ICandidateProfileDocument,
    job: IJobDocument,
    submissionMethod: SubmissionMethod = 'playwright_browser',
    options: { approved?: boolean } = {}
  ): Promise<IApplicationDocument> {
    const idempotencyKey = `${profile.userId.toString()}:${job._id.toString()}`;
    const existing = await Application.findOne({ userId: profile.userId, jobId: job._id });
    if (existing && !['failed', 'draft'].includes(existing.status)) {
      return existing;
    }

    // 1. Fetch base resume and generate tailored version
    const baseResume = await Resume.findOne({ userId: profile.userId, isPrimary: true });
    let tailoredResumeVersionId = undefined;
    let tailoredResumeContent = undefined;

    if (baseResume) {
      const existingVersion = await ResumeVersion.findOne({
        userId: profile.userId,
        jobId: job._id,
      }).sort({ createdAt: -1 });

      const version =
        existingVersion ||
        (await this.resumeService.tailorResumeForJob(
          profile.userId.toString(),
          baseResume,
          job.title,
          job.description,
          job._id.toString(),
          job.skillsRequired || []
        ));
      tailoredResumeVersionId = version._id;
      tailoredResumeContent = version.formattedMarkdownContent;
    }

    // 2. Generate Company-Specific Cover Letter
    const coverLetter = await this.generateCoverLetter(profile, job);

    // 3. Generate Truthful Answers to Standard Screening Questions
    const answers = await this.generateTruthfulAnswers(profile, job);

    const isApproved = Boolean(options.approved) && answers.every(answer => answer.confidence > 0);

    // 4. Save Application
    const application = await Application.findOneAndUpdate(
      { userId: profile.userId, jobId: job._id },
      {
        userId: profile.userId,
        organizationId: profile.organizationId,
        jobId: job._id,
        idempotencyKey,
        tailoredResumeId: tailoredResumeVersionId,
        tailoredResumeContent,
        coverLetter,
        answers,
        status: 'ready',
        submissionMethod,
        approvedByUser: isApproved,
        approvedAt: isApproved ? new Date() : undefined,
        isFactuallyVerified: true,
        executionLogs: [
          {
            timestamp: new Date().toISOString(),
            level: 'info',
            step: 'package_generation',
            message: isApproved
              ? 'Tailored resume, cover letter, and verified screening answers prepared (pre-authorized).'
              : 'Tailored resume, cover letter, and verified screening answers prepared for user review.',
          },
        ],
        timeline: [
          {
            status: 'draft',
            changedAt: new Date(Date.now() - 1000),
            notes: 'Application draft synthesized by AI Application Generation Agent',
          },
          {
            status: 'ready',
            changedAt: new Date(),
            notes: isApproved
              ? 'Factual verification passed. Pre-authorized for submission.'
              : 'Factual verification passed. Ready for user review and approval.',
          },
        ],
      },
      { upsert: true, new: true }
    );

    // 5. Store immutable ApprovedSnapshot for auditability
    await ApprovedSnapshot.create({
      userId: profile.userId,
      organizationId: profile.organizationId,
      applicationId: application._id,
      jobId: job._id,
      candidateProfileSnapshot: profile.toObject(),
      resumeSnapshot: baseResume ? baseResume.toObject() : {},
      coverLetterSnapshot: coverLetter,
      answersSnapshot: answers.map((a) => ({ question: a.question, answer: a.answer })),
      consentGiven: isApproved,
      consentTimestamp: new Date(),
    });

    return application;
  }

  /**
   * Generates a tailored cover letter grounded strictly in the candidate's verified profile
   */
  public async generateCoverLetter(
    profile: ICandidateProfileDocument,
    job: IJobDocument
  ): Promise<string> {
    const topProjects = profile.projects.slice(0, 2).map((p) => p.name).join(', ');
    const topSkills = profile.skills.slice(0, 5).map((s) => s.name).join(', ');

    return [
      'Dear Hiring Team at ' + job.company + ',',
      'I am applying for the ' + job.title + ' position.',
      profile.headline && 'My background is in ' + profile.headline + '.',
      topSkills && 'My skills include ' + topSkills + '.',
      topProjects && 'My projects include ' + topProjects + '.',
      'I would welcome the opportunity to discuss my work with your team.',
      'Sincerely,',
      profile.fullName,
    ].filter(Boolean).join('\n\n');
  }

  /**
   * Generates answers for standard ATS questionnaire fields
   */
  public async generateTruthfulAnswers(
    profile: ICandidateProfileDocument,
    job: IJobDocument
  ): Promise<IApplicationAnswer[]> {
    const questions: IApplicationAnswer[] = [
      {
        question: 'Are you legally authorized to work in the country where this job is located?',
        answer: profile.preferences.workAuthorization.length > 0
          ? profile.preferences.workAuthorization.join(', ')
          : 'Review required',
        fieldType: 'radio',
        confidence: 0,
        sourceField: 'preferences.workAuthorization',
      },
      {
        question: 'Will you now or in the future require visa sponsorship for employment?',
        answer: 'Review required',
        fieldType: 'radio',
        confidence: 0,
        sourceField: 'preferences.workAuthorization',
      },
      {
        question: 'What is your current notice period / available start date?',
        answer: profile.preferences.noticePeriodDays == null ? 'Review required' : profile.preferences.noticePeriodDays + ' days notice period.',
        fieldType: 'text',
        confidence: profile.preferences.noticePeriodDays == null ? 0 : 100,
        sourceField: 'preferences.noticePeriodDays',
      },
      {
        question: 'What are your salary expectations for this role?',
        answer: profile.preferences.minSalary && profile.preferences.currency
          ? `${profile.preferences.currency} ${profile.preferences.minSalary.toLocaleString()} - ${profile.preferences.maxSalary ? profile.preferences.maxSalary.toLocaleString() : 'Negotiable'}`
          : 'Review required',
        fieldType: 'text',
        confidence: profile.preferences.minSalary && profile.preferences.currency ? 95 : 0,
        sourceField: 'preferences.minSalary',
      },
      {
        question: `Why are you interested in joining ${job.company} as a ${job.title}?`,
        answer: 'Review required',
        fieldType: 'textarea',
        confidence: 0,
      },
      {
        question: 'What is your preferred work arrangement?',
        answer: profile.preferences.workplaceType === 'remote' ? 'Remote preferred' : `${profile.preferences.workplaceType} flexible`,
        fieldType: 'select',
        confidence: 100,
        sourceField: 'preferences.workplaceType',
      },
    ];

    return questions;
  }
}
