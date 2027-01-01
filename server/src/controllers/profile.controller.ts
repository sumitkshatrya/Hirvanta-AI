import { Response } from 'express';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { AuthenticatedRequest } from '../middleware/auth';
import { ResumeExperiment } from '../models/ResumeExperiment';
import { ResumeExperimentService } from '../services/ResumeExperimentService';
import {
  AgentExecutionState,
  Application,
  ApprovedSnapshot,
  AuditLog,
  AutomationSettings,
  BackgroundTask,
  CandidateFact,
  CandidateProfile,
  CareerMemory,
  CareerRoadmap,
  DocumentGenerationHistory,
  EmailAccount,
  FactVerification,
  InterviewSession,
  Job,
  JobSearchPreference,
  Membership,
  Notification,
  Organization,
  OutreachMessage,
  RecruiterContact,
  Resume,
  ResumeVersion,
  SkillGapReport,
  Subscription,
  UsageEvent,
  User,
  WhatsAppAccount,
} from '../models';
import { QueueService } from '../services/QueueService';
import { CareerTwinService } from '../services/CareerTwinService';
import { ResumeIntelligenceService } from '../services/ResumeIntelligenceService';
import {
  AtsAnalyzeRequestSchema,
  CandidateFactCreateSchema,
  CandidateFactVerifySchema,
  CandidateProfileOnboardingSchema,
  CareerMemoryUpdateSchema,
} from '@hirvanta/shared';

const resumeService = new ResumeIntelligenceService();
const careerTwinService = CareerTwinService.getInstance();

export class ProfileController {
  public static async getProfile(req: AuthenticatedRequest, res: Response): Promise<void> {
    let profile = await CandidateProfile.findOne({ userId: req.userId });

    // Fallback: If candidate profile not yet created, but resume exists, auto-provision profile
    if (!profile) {
      const primaryResume = await Resume.findOne({ userId: req.userId }).sort({ createdAt: -1 });
      if (primaryResume?.parsedProfileSnapshot) {
        const snap = primaryResume.parsedProfileSnapshot;
        const completeness = resumeService.calculateCompleteness(snap);
        profile = await CandidateProfile.create({
          userId: req.userId,
          organizationId: req.organizationId,
          fullName: snap.fullName || req.user?.fullName || 'Candidate',
          email: snap.email || req.user?.email || 'candidate@example.com',
          phone: snap.phone || 'Not provided',
          country: snap.country || 'India',
          currentLocation: snap.currentLocation || snap.country || 'India',
          headline: snap.headline || 'Software Professional',
          yearsOfExperience: snap.yearsOfExperience || 0,
          skills: snap.skills || [],
          education: snap.education || [],
          workHistory: snap.workHistory || [],
          projects: snap.projects || [],
          preferences: {
            desiredJobTitles: [snap.headline || 'Software Engineer'],
            desiredCountries: [snap.country || 'India', 'United States'],
            workplaceType: 'remote',
            currency: snap.country === 'India' ? 'INR' : 'USD',
            employmentTypes: ['full_time'],
            noticePeriodDays: 30,
            workAuthorization: [`Authorized to work in ${snap.country || 'India'}`],
            preferredIndustries: [],
          },
          completeness,
          isVerified: true,
        });
      }
    }

    res.json({ success: true, profile: profile || null });
  }

  public static async upsertProfile(req: AuthenticatedRequest, res: Response): Promise<void> {
    const existing = await CandidateProfile.findOne({ userId: req.userId });

    const payload = {
      ...req.body,
      careerGoals: req.body.careerGoals !== undefined ? req.body.careerGoals : (existing?.careerGoals ?? ''),
      certifications:
        req.body.certifications !== undefined ? req.body.certifications : (existing?.certifications ?? []),
      preferences: req.body.preferences || existing?.preferences || {
        desiredJobTitles: ['Software Engineer'],
        desiredCountries: ['India', 'United States'],
        workplaceType: 'remote',
        currency: 'USD',
        employmentTypes: ['full_time'],
        noticePeriodDays: 30,
        workAuthorization: ['Authorized to work in India'],
        preferredIndustries: [],
      },
    };

    const validated = CandidateProfileOnboardingSchema.parse(payload);
    const completeness = resumeService.calculateCompleteness(validated);

    const profile = await CandidateProfile.findOneAndUpdate(
      { userId: req.userId },
      {
        userId: req.userId,
        organizationId: req.organizationId,
        ...validated,
        phone: validated.phone || existing?.phone || 'Not provided',
        currentLocation: validated.currentLocation || existing?.currentLocation || validated.country || 'India',
        completeness,
        isVerified: true,
      },
      { upsert: true, new: true, runValidators: true }
    );

    await careerTwinService.syncFromProfileAndResume(
      req.userId!,
      req.organizationId,
      undefined,
      'profile_sync'
    );

    res.json({
      success: true,
      message: 'Candidate profile updated and verified successfully',
      profile,
    });
  }

  public static async uploadResume(req: AuthenticatedRequest, res: Response): Promise<void> {
    const file = req.file;
    if (!file) {
      res.status(400).json({ success: false, message: 'Please upload a PDF or DOCX resume file' });
      return;
    }

    const rawText = await resumeService.extractTextFromBuffer(file.buffer, file.mimetype);
    if (!rawText || rawText.trim().length < 20) {
      res.status(400).json({
        success: false,
        message:
          'Could not extract readable text from this file. If this is a scanned or image-only PDF, please upload a text-based PDF or DOCX resume.',
      });
      return;
    }

    const analyzed = await resumeService.analyzeResumeText(rawText);

    // Deduplicate identical uploads for the same candidate
    let resumeDoc = await Resume.findOne({
      userId: req.userId,
      fileSizeBytes: file.size,
      rawExtractedText: rawText,
    });

    if (resumeDoc) {
      resumeDoc.originalFileName = file.originalname;
      resumeDoc.mimeType = file.mimetype;
      resumeDoc.parsedProfileSnapshot = analyzed;
      resumeDoc.isPrimary = true;
      await resumeDoc.save();
    } else {
      resumeDoc = await Resume.create({
        userId: req.userId,
        organizationId: req.organizationId,
        originalFileName: file.originalname,
        storageKey: `resumes/${req.userId}/${Date.now()}-${file.originalname}`,
        mimeType: file.mimetype,
        fileSizeBytes: file.size,
        rawExtractedText: rawText,
        parsedProfileSnapshot: analyzed,
        isPrimary: true,
      });
    }

    await Resume.updateMany(
      { userId: req.userId, _id: { $ne: resumeDoc._id } },
      { isPrimary: false }
    );

    // Synchronize and provision CandidateProfile after resume persistence succeeds
    const existing = await CandidateProfile.findOne({ userId: req.userId });
    const profileDoc = await CandidateProfile.findOneAndUpdate(
      { userId: req.userId },
      {
        userId: req.userId,
        organizationId: req.organizationId,
        fullName: analyzed.fullName || existing?.fullName || req.user?.fullName || 'Candidate',
        email: analyzed.email || existing?.email || req.user?.email || 'candidate@example.com',
        phone: analyzed.phone || existing?.phone || 'Not provided',
        country: analyzed.country || existing?.country || 'India',
        currentLocation: analyzed.currentLocation || existing?.currentLocation || analyzed.country || 'India',
        headline: analyzed.headline || existing?.headline || 'Software Professional',
        careerGoals: existing?.careerGoals,
        yearsOfExperience: analyzed.yearsOfExperience ?? existing?.yearsOfExperience ?? 0,
        skills: analyzed.skills?.length ? analyzed.skills : (existing?.skills || []),
        education: analyzed.education?.length ? analyzed.education : (existing?.education || []),
        workHistory: analyzed.workHistory?.length ? analyzed.workHistory : (existing?.workHistory || []),
        projects: analyzed.projects?.length ? analyzed.projects : (existing?.projects || []),
        certifications: existing?.certifications || [],
        preferences: existing?.preferences || {
          desiredJobTitles: [analyzed.headline || 'Software Engineer'],
          desiredCountries: [analyzed.country || 'India', 'United States'],
          workplaceType: 'remote',
          currency: analyzed.country === 'India' ? 'INR' : 'USD',
          employmentTypes: ['full_time'],
          noticePeriodDays: 30,
          workAuthorization: [`Authorized to work in ${analyzed.country || 'India'}`],
          preferredIndustries: [],
        },
        completeness: analyzed.completeness,
        isVerified: true,
      },
      { upsert: true, new: true, runValidators: true }
    );

    await careerTwinService.syncFromProfileAndResume(
      req.userId!,
      req.organizationId,
      resumeDoc._id.toString(),
      'resume_upload'
    );

    res.json({
      success: true,
      message: 'Resume parsed and candidate profile verified successfully',
      resumeId: resumeDoc._id,
      extractedProfile: analyzed,
      profile: profileDoc,
    });
  }

  public static async listResumes(req: AuthenticatedRequest, res: Response): Promise<void> {
    const [resumes, versions] = await Promise.all([
      Resume.find({ userId: req.userId }).sort({ createdAt: -1 }),
      ResumeVersion.find({ userId: req.userId }).populate('jobId', 'title company').sort({ createdAt: -1 }).limit(30),
    ]);
    res.json({ success: true, resumes, versions });
  }

  public static async downloadResumeVersion(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid resume version ID' });
      return;
    }

    const version = await ResumeVersion.findOne({ _id: req.params.id, userId: req.userId });
    if (!version) {
      res.status(404).json({ success: false, message: 'Resume version not found' });
      return;
    }

    const format = (req.query.format as string || 'pdf').toLowerCase();
    const profile = await CandidateProfile.findOne({ userId: req.userId });
    const baseResume = await Resume.findOne({ _id: version.baseResumeId, userId: req.userId });
    const snap = baseResume?.parsedProfileSnapshot || {};

    const baseWorkHistory = profile?.workHistory?.length ? profile.workHistory : snap.workHistory || [];
    const details = {
      fullName: profile?.fullName || snap.fullName || 'Candidate',
      email: profile?.email || snap.email || '',
      phone: profile?.phone || snap.phone || '',
      location: profile?.currentLocation || snap.currentLocation || '',
      workHistory: resumeService.applyTailoredBullets(baseWorkHistory, version.tailoredBulletPoints || []),
      education: profile?.education?.length ? profile.education : snap.education || [],
      projects: profile?.projects?.length ? profile.projects : snap.projects || [],
    };

    if (format === 'docx') {
      const buffer = await resumeService.buildDocxBuffer(version, details);
      await DocumentGenerationHistory.create({
        userId: req.userId,
        organizationId: req.organizationId,
        jobId: version.jobId,
        resumeId: version.baseResumeId,
        resumeVersionId: version._id,
        documentType: 'docx_export',
        format: 'docx',
        title: `DOCX Export: ${version.tailoredHeadline}`,
        atsScore: version.atsScore,
        matchedKeywords: version.matchedKeywords || [],
        missingKeywords: version.missingKeywords || [],
        factGrounded: version.isFactuallyAccurate,
        unverifiedClaimsBlocked: [],
      });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename="tailored-resume-${version._id}.docx"`);
      res.send(buffer);
      return;
    }

    const pdfBuffer = await resumeService.buildPdfBuffer(version, details);
    await DocumentGenerationHistory.create({
      userId: req.userId,
      organizationId: req.organizationId,
      jobId: version.jobId,
      resumeId: version.baseResumeId,
      resumeVersionId: version._id,
      documentType: 'pdf_export',
      format: 'pdf',
      title: `PDF Export: ${version.tailoredHeadline}`,
      atsScore: version.atsScore,
      matchedKeywords: version.matchedKeywords || [],
      missingKeywords: version.missingKeywords || [],
      factGrounded: version.isFactuallyAccurate,
      unverifiedClaimsBlocked: [],
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="tailored-resume-${version._id}.pdf"`);
    res.send(pdfBuffer);
  }

  public static async getCareerTwin(req: AuthenticatedRequest, res: Response): Promise<void> {
    const twin = await careerTwinService.getCareerTwin(req.userId!);
    res.json({ success: true, ...twin });
  }

  public static async syncCareerTwin(req: AuthenticatedRequest, res: Response): Promise<void> {
    const latestResume = await Resume.findOne({ userId: req.userId }).sort({ createdAt: -1 });
    const result = await careerTwinService.syncFromProfileAndResume(
      req.userId!,
      req.organizationId,
      latestResume?._id?.toString(),
      'profile_sync'
    );
    res.json({ success: true, ...result });
  }

  public static async updateCareerMemory(req: AuthenticatedRequest, res: Response): Promise<void> {
    const validated = CareerMemoryUpdateSchema.parse(req.body);
    const memory = await careerTwinService.updateCareerMemory(
      req.userId!,
      req.organizationId,
      validated
    );
    res.json({ success: true, memory });
  }

  public static async getCareerCoach(req: AuthenticatedRequest, res: Response): Promise<void> {
    const jobId = typeof req.query.jobId === 'string' ? req.query.jobId : undefined;
    const result = await careerTwinService.getOrGenerateCoaching({
      userId: req.userId!,
      organizationId: req.organizationId,
      jobId,
    });
    res.json({ success: true, ...result });
  }

  public static async submitCoachCheckIn(req: AuthenticatedRequest, res: Response): Promise<void> {
    const checkInNote = typeof req.body?.note === 'string' ? req.body.note : '';
    const goals = Array.isArray(req.body?.goals) ? req.body.goals.map(String) : undefined;
    const jobId = typeof req.body?.jobId === 'string' ? req.body.jobId : undefined;
    const result = await careerTwinService.getOrGenerateCoaching({
      userId: req.userId!,
      organizationId: req.organizationId,
      checkInNote,
      goals,
      jobId,
    });
    res.json({ success: true, ...result });
  }

  public static async updateCoachActions(req: AuthenticatedRequest, res: Response): Promise<void> {
    const goals = Array.isArray(req.body?.goals) ? req.body.goals.map(String) : undefined;
    const nextActions = Array.isArray(req.body?.nextActions) ? req.body.nextActions : undefined;
    const plan = await careerTwinService.updateCoachActions({
      userId: req.userId!,
      goals,
      nextActions,
    });
    res.json({ success: true, plan });
  }

  public static async addCareerMemoryNote(req: AuthenticatedRequest, res: Response): Promise<void> {
    const category = req.body?.category || 'preference';
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    if (!content.trim()) {
      res.status(400).json({ success: false, message: 'Note content is required' });
      return;
    }
    const result = await careerTwinService.addConfirmedMemoryNote({
      userId: req.userId!,
      category,
      content,
    });
    res.status(201).json({ success: true, ...result });
  }

  public static async updateCareerMemoryNote(req: AuthenticatedRequest, res: Response): Promise<void> {
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    if (!content.trim()) {
      res.status(400).json({ success: false, message: 'Note content is required' });
      return;
    }
    const result = await careerTwinService.updateMemoryNote({
      userId: req.userId!,
      noteId: req.params.noteId,
      content,
    });
    res.json({ success: true, ...result });
  }

  public static async deleteCareerMemoryNote(req: AuthenticatedRequest, res: Response): Promise<void> {
    const result = await careerTwinService.deleteMemoryNote({
      userId: req.userId!,
      noteId: req.params.noteId,
    });
    res.json({ success: true, ...result });
  }

  public static async addFact(req: AuthenticatedRequest, res: Response): Promise<void> {
    const validated = CandidateFactCreateSchema.parse(req.body);
    const result = await careerTwinService.addManualFact(
      req.userId!,
      req.organizationId,
      validated
    );
    res.status(201).json({ success: true, ...result });
  }

  public static async verifyOrEditFact(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.factId)) {
      res.status(400).json({ success: false, message: 'Invalid fact ID' });
      return;
    }
    const validated = CandidateFactVerifySchema.parse(req.body);
    const result = await careerTwinService.verifyOrEditFact(
      req.userId!,
      req.params.factId,
      validated
    );
    res.json({ success: true, ...result });
  }

  public static async listResumeVersions(req: AuthenticatedRequest, res: Response): Promise<void> {
    const rawLimit = req.query.limit ? parseInt(String(req.query.limit), 10) : 50;
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 50;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const filter: Record<string, any> = { userId: req.userId };
    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const matchingJobs = await Job.find({
        $or: [
          { title: { $regex: escaped, $options: 'i' } },
          { company: { $regex: escaped, $options: 'i' } },
        ],
      })
        .select('_id')
        .limit(100)
        .lean();
      filter.$or = [
        { tailoredHeadline: { $regex: escaped, $options: 'i' } },
        ...(matchingJobs.length > 0 ? [{ jobId: { $in: matchingJobs.map((j) => j._id) } }] : []),
      ];
    }

    const [versions, totalCount] = await Promise.all([
      ResumeVersion.find(filter)
        .populate('jobId', 'title company location')
        .sort({ createdAt: -1 })
        .limit(limit),
      ResumeVersion.countDocuments({ userId: req.userId }),
    ]);
    res.json({ success: true, versions, totalCount });
  }

  public static async deleteResumeVersion(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid resume version ID' });
      return;
    }

    const deleted = await ResumeVersion.findOneAndDelete({
      _id: req.params.id,
      userId: req.userId,
    });
    if (!deleted) {
      res.status(404).json({ success: false, message: 'Resume version not found' });
      return;
    }

    await DocumentGenerationHistory.deleteMany({
      userId: req.userId,
      resumeVersionId: deleted._id,
    }).catch(() => {});

    res.json({ success: true, deletedId: deleted._id, message: 'Resume version deleted' });
  }

  public static async analyzeResumeStudio(req: AuthenticatedRequest, res: Response): Promise<void> {
    const validated = AtsAnalyzeRequestSchema.parse(req.body);
    const profile = await CandidateProfile.findOne({ userId: req.userId });
    if (!profile) {
      res.status(404).json({ success: false, message: 'Candidate profile required before ATS analysis' });
      return;
    }

    let resumeText = '';
    if (validated.resumeVersionId && mongoose.Types.ObjectId.isValid(validated.resumeVersionId)) {
      const rv = await ResumeVersion.findOne({ _id: validated.resumeVersionId, userId: req.userId });
      if (rv) resumeText = rv.formattedMarkdownContent;
    } else if (validated.resumeId && mongoose.Types.ObjectId.isValid(validated.resumeId)) {
      const r = await Resume.findOne({ _id: validated.resumeId, userId: req.userId });
      if (r) resumeText = r.rawExtractedText;
    } else {
      const primary = await Resume.findOne({ userId: req.userId }).sort({ isPrimary: -1, createdAt: -1 });
      if (primary) {
        resumeText = primary.rawExtractedText;
      } else {
        resumeText = [
          profile.fullName,
          profile.headline,
          profile.skills.map((s) => s.name).join(', '),
          ...profile.workHistory.map((w) => `${w.role} ${w.company} ${w.description} ${(w.achievements || []).join(' ')}`),
          ...profile.projects.map((p) => `${p.name} ${p.description}`),
        ].join('\n');
      }
    }

    let jobTitle = validated.jobTitle || 'Software Engineer';
    let jobDescription = validated.jobDescription || '';
    let requiredSkills = validated.requiredSkills || [];
    let resolvedJobId: string | undefined;

    if (validated.jobId && mongoose.Types.ObjectId.isValid(validated.jobId)) {
      const job = await Job.findById(validated.jobId);
      if (job) {
        jobTitle = job.title;
        jobDescription = job.description;
        requiredSkills = job.skillsRequired || [];
        resolvedJobId = job._id.toString();
      }
    }

    if (!jobDescription.trim()) {
      res.status(400).json({ success: false, message: 'Provide either a valid jobId or jobDescription' });
      return;
    }

    const analysis = resumeService.analyzeResumeAgainstJob({
      resumeText,
      candidateSkills: (profile.skills || []).map((s) => s.name),
      jobTitle,
      jobDescription,
      requiredSkills,
    });

    await DocumentGenerationHistory.create({
      userId: req.userId,
      organizationId: req.organizationId,
      jobId: resolvedJobId,
      documentType: 'ats_analysis',
      format: 'json',
      title: `ATS Analysis: ${jobTitle}`,
      atsScore: analysis.atsScore,
      matchedKeywords: analysis.matchedKeywords,
      missingKeywords: analysis.missingKeywords,
      factGrounded: true,
      unverifiedClaimsBlocked: [],
    });

    res.json({ success: true, jobTitle, analysis });
  }

  public static async tailorResumeStudio(req: AuthenticatedRequest, res: Response): Promise<void> {
    const validated = AtsAnalyzeRequestSchema.parse(req.body);
    const [profile, baseResume] = await Promise.all([
      CandidateProfile.findOne({ userId: req.userId }),
      Resume.findOne({ userId: req.userId }).sort({ isPrimary: -1, createdAt: -1 }),
    ]);

    if (!profile) {
      res.status(404).json({ success: false, message: 'Candidate profile required' });
      return;
    }

    let targetJob: any = null;
    if (validated.jobId && mongoose.Types.ObjectId.isValid(validated.jobId)) {
      targetJob = await Job.findById(validated.jobId);
    }

    if (!targetJob && validated.jobDescription) {
      targetJob = {
        _id: undefined,
        title: validated.jobTitle || 'Target Role',
        company: 'Target Employer',
        description: validated.jobDescription,
        skillsRequired: validated.requiredSkills || [],
      };
    }

    if (!targetJob) {
      res.status(400).json({ success: false, message: 'Provide either a valid jobId or jobDescription' });
      return;
    }

    const ensuredBaseResume =
      baseResume ||
      (await Resume.create({
        userId: req.userId,
        organizationId: req.organizationId,
        originalFileName: 'profile-snapshot.txt',
        storageKey: `resumes/${req.userId}/profile-snapshot-${Date.now()}.txt`,
        mimeType: 'text/plain',
        fileSizeBytes: 512,
        rawExtractedText: `${profile.fullName}\n${profile.headline}\n${profile.skills.map((s) => s.name).join(', ')}`,
        parsedProfileSnapshot: {
          fullName: profile.fullName,
          skills: profile.skills,
          workHistory: profile.workHistory,
          education: profile.education,
          projects: profile.projects,
        },
        isPrimary: true,
      }));

    const tailored = await resumeService.tailorResumeForJob(
      req.userId!,
      ensuredBaseResume,
      targetJob.title,
      targetJob.description,
      targetJob._id ? targetJob._id.toString() : undefined,
      targetJob.skillsRequired || []
    );

    const guard = await careerTwinService.guardNoHallucinatedFacts(
      req.userId!,
      tailored.highlightedSkills || [],
      (profile.skills || []).map((s) => s.name)
    );
    if (guard.blockedClaims.length > 0) {
      tailored.highlightedSkills = guard.verifiedOnlySkills;
      // Strip any blocked unverified claims from summary and rebuild rendered markdown & files
      let safeSummary = tailored.tailoredSummary || '';
      for (const claim of guard.blockedClaims) {
        const esc = claim.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        safeSummary = safeSummary.replace(new RegExp(`\\b${esc}\\b[,;]?\\s*`, 'gi'), '');
      }
      tailored.tailoredSummary = safeSummary.replace(/\s{2,}/g, ' ').trim();
      const safeWork = resumeService.applyTailoredBullets(
        profile.workHistory || [],
        tailored.tailoredBulletPoints || []
      );
      tailored.formattedMarkdownContent = resumeService.renderTailoredMarkdown({
        fullName: profile.fullName,
        tailoredHeadline: tailored.tailoredHeadline,
        email: profile.email,
        phone: profile.phone,
        location: profile.currentLocation,
        tailoredSummary: tailored.tailoredSummary,
        highlightedSkills: tailored.highlightedSkills,
        workHistory: safeWork,
        education: profile.education || [],
        projects: profile.projects || [],
        rawTextFallback: ensuredBaseResume.rawExtractedText,
      });
      tailored.isFactuallyAccurate = true;
      await tailored.save();
    }

    await DocumentGenerationHistory.create({
      userId: req.userId,
      organizationId: req.organizationId,
      jobId: validated.jobId && mongoose.Types.ObjectId.isValid(validated.jobId) ? validated.jobId : undefined,
      resumeId: ensuredBaseResume._id,
      resumeVersionId: tailored._id,
      documentType: 'tailored_resume',
      format: 'markdown',
      title: `Tailored Resume: ${targetJob.title}${targetJob.company ? ` @ ${targetJob.company}` : ''}`,
      atsScore: tailored.atsScore,
      matchedKeywords: tailored.matchedKeywords || [],
      missingKeywords: tailored.missingKeywords || [],
      factGrounded: guard.factGrounded,
      unverifiedClaimsBlocked: guard.blockedClaims,
    });

    res.status(201).json({
      success: true,
      version: tailored,
      hallucinationGuard: guard,
    });
  }

  public static async compareResumeVersions(req: AuthenticatedRequest, res: Response): Promise<void> {
    const baseId = req.query.baseId as string;
    const targetId = req.query.targetId as string;

    if (!mongoose.Types.ObjectId.isValid(baseId) || !mongoose.Types.ObjectId.isValid(targetId)) {
      res.status(400).json({ success: false, message: 'Valid baseId and targetId query params are required' });
      return;
    }

    const [baseVersion, targetVersion] = await Promise.all([
      ResumeVersion.findOne({ _id: baseId, userId: req.userId }),
      ResumeVersion.findOne({ _id: targetId, userId: req.userId }),
    ]);

    if (!baseVersion || !targetVersion) {
      res.status(404).json({ success: false, message: 'One or both resume versions were not found' });
      return;
    }

    const comparison = resumeService.compareResumeVersions(baseVersion, targetVersion);
    res.json({ success: true, comparison, baseVersion, targetVersion });
  }

  public static async getDocumentHistory(req: AuthenticatedRequest, res: Response): Promise<void> {
    const history = await DocumentGenerationHistory.find({ userId: req.userId })
      .populate('jobId', 'title company')
      .sort({ createdAt: -1 })
      .limit(50);
    res.json({ success: true, history });
  }

  /**
   * GDPR / India DPDP compliance: full portable JSON data export for authenticated candidate.
   */
  public static async exportAccountData(req: AuthenticatedRequest, res: Response): Promise<void> {
    const uid = req.userId!;
    const [
      user,
      profile,
      memory,
      facts,
      resumes,
      resumeVersions,
      applications,
      interviews,
      skillReports,
      roadmaps,
    ] = await Promise.all([
      User.findById(uid).select('-passwordHash').lean(),
      CandidateProfile.findOne({ userId: uid }).lean(),
      CareerMemory.findOne({ userId: uid }).lean(),
      CandidateFact.find({ userId: uid }).lean(),
      Resume.find({ userId: uid }).lean(),
      ResumeVersion.find({ userId: uid }).lean(),
      Application.find({ userId: uid }).lean(),
      InterviewSession.find({ userId: uid }).lean(),
      SkillGapReport.find({ userId: uid }).lean(),
      CareerRoadmap.find({ userId: uid }).lean(),
    ]);

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="hirvanta-export-${uid}.json"`);
    res.json({
      exportedAt: new Date().toISOString(),
      user,
      profile,
      careerMemory: memory,
      candidateFacts: facts,
      resumes,
      resumeVersions,
      applications,
      interviewSessions: interviews,
      skillGapReports: skillReports,
      careerRoadmaps: roadmaps,
    });
  }

  /**
   * Irreversible self-service account deletion with explicit password verification.
   */
  public static async deleteAccount(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { confirmPassword } = req.body || {};
    if (!confirmPassword || typeof confirmPassword !== 'string') {
      res.status(400).json({
        success: false,
        message: 'confirmPassword is required to verify irreversible account deletion.',
      });
      return;
    }

    const user = await User.findById(req.userId);
    if (!user) {
      res.status(404).json({ success: false, message: 'Account not found' });
      return;
    }

    const passwordValid = await bcrypt.compare(confirmPassword, user.passwordHash);
    if (!passwordValid) {
      res.status(401).json({ success: false, message: 'Password verification failed' });
      return;
    }

    const uid = req.userId!;
    await QueueService.getInstance().cancelUserPendingTasks(uid).catch(() => {});
    await Promise.all([
      CandidateProfile.deleteMany({ userId: uid }),
      CareerMemory.deleteMany({ userId: uid }),
      CandidateFact.deleteMany({ userId: uid }),
      FactVerification.deleteMany({ userId: uid }),
      DocumentGenerationHistory.deleteMany({ userId: uid }),
      AgentExecutionState.deleteMany({ userId: uid }),
      InterviewSession.deleteMany({ userId: uid }),
      SkillGapReport.deleteMany({ userId: uid }),
      CareerRoadmap.deleteMany({ userId: uid }),
      Resume.deleteMany({ userId: uid }),
      ResumeVersion.deleteMany({ userId: uid }),
      Application.deleteMany({ userId: uid }),
      ApprovedSnapshot.deleteMany({ userId: uid }),
      EmailAccount.deleteMany({ userId: uid }),
      WhatsAppAccount.deleteMany({ userId: uid }),
      JobSearchPreference.deleteMany({ userId: uid }),
      Subscription.deleteMany({ userId: uid }),
      AutomationSettings.deleteMany({ userId: uid }),
      OutreachMessage.deleteMany({ userId: uid }),
      RecruiterContact.deleteMany({ userId: uid }),
      Notification.deleteMany({ userId: uid }),
      BackgroundTask.deleteMany({ userId: uid }).catch(() => {}),
      UsageEvent.deleteMany({ userId: uid }).catch(() => {}),
      Membership.deleteMany({ userId: uid }).catch(() => {}),
      Organization.deleteMany({ ownerId: uid }).catch(() => {}),
    ]);

    await User.deleteOne({ _id: uid });
    await AuditLog.create({
      action: 'ACCOUNT_DELETED_BY_USER',
      resourceType: 'User',
      resourceId: uid,
      status: 'success',
      details: { compliance: 'GDPR_DPDP_SELF_ERASURE' },
    }).catch(() => {});

    res.json({
      success: true,
      deleted: true,
      message: 'Account and all associated personal data deleted permanently.',
    });
  }

  public static async listResumeExperiments(req: AuthenticatedRequest, res: Response): Promise<void> {
    const exps = await ResumeExperiment.find({ userId: req.userId }).sort({ createdAt: -1 }).lean();
    const svc = new ResumeExperimentService();
    const evaluated = await Promise.all(
      exps.map((e: any) => svc.evaluateExperiment(req.userId!, String(e._id)))
    );
    res.json({ success: true, experiments: evaluated });
  }

  public static async createResumeExperiment(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { name, targetRoleCohort, variantAVersionId, variantBVersionId, primaryMetric, observationWindowDays } = req.body || {};
    if (!name || !targetRoleCohort || !variantAVersionId || !variantBVersionId) {
      res.status(400).json({ success: false, message: 'name, targetRoleCohort, variantAVersionId, and variantBVersionId are required' });
      return;
    }
    const svc = new ResumeExperimentService();
    const result = await svc.createExperiment({
      userId: req.userId!,
      organizationId: req.organizationId,
      name,
      targetRoleCohort,
      variantAVersionId,
      variantBVersionId,
      primaryMetric,
      observationWindowDays,
    });
    res.status(201).json({ success: true, ...result });
  }

  public static async updateResumeExperimentStatus(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      res.status(400).json({ success: false, message: 'Invalid experiment ID' });
      return;
    }
    const status = req.body?.status;
    if (!['active', 'paused', 'ended'].includes(status)) {
      res.status(400).json({ success: false, message: 'status must be active, paused, or ended' });
      return;
    }
    const svc = new ResumeExperimentService();
    const experiment = await svc.updateStatus({
      userId: req.userId!,
      experimentId: req.params.id,
      status,
    });
    res.json({ success: true, experiment });
  }
}
