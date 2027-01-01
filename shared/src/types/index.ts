export type UserRole = 'individual' | 'saas_customer' | 'admin' | 'organization_member';

export type SubscriptionTier = 'free' | 'starter' | 'pro' | 'premium' | 'enterprise' | 'custom';

export type WorkplaceType = 'unknown' | 'remote' | 'hybrid' | 'onsite' | 'any';

export type EmploymentType = 'unknown' | 'full_time' | 'contract' | 'part_time' | 'internship';

export type ExperienceLevel = 'fresher' | 'internship' | 'junior' | 'mid' | 'senior' | 'lead' | 'executive';

export type SkillLevel = 'beginner' | 'intermediate' | 'advanced' | 'expert';

export interface ISkill {
  name: string;
  category?: string;
  yearsOfExperience?: number;
  level?: SkillLevel;
}

export interface IWorkExperience {
  id?: string;
  company: string;
  role: string;
  location?: string;
  startDate: string;
  endDate?: string;
  current: boolean;
  description: string;
  achievements: string[];
  technologiesUsed: string[];
}

export interface IEducation {
  id?: string;
  institution: string;
  degree: string;
  fieldOfStudy: string;
  startDate: string;
  endDate?: string;
  grade?: string;
}

export interface IProject {
  id?: string;
  name: string;
  description: string;
  role?: string;
  liveUrl?: string;
  repoUrl?: string;
  technologiesUsed: string[];
}

export interface ICandidatePreferences {
  desiredJobTitles: string[];
  desiredCountries: string[];
  workplaceType: WorkplaceType;
  minSalary?: number;
  maxSalary?: number;
  currency: string;
  employmentTypes: EmploymentType[];
  noticePeriodDays: number;
  workAuthorization: string[]; // e.g. ["US Citizen", "Green Card", "Sponsorship Required", "EU Citizen"]
  preferredIndustries: string[];
}

export interface IProfileCompleteness {
  score: number; // 0 - 100
  missingFields: string[];
  suggestions: string[];
}

export interface ICandidateProfile {
  userId: string;
  organizationId?: string;
  fullName: string;
  email: string;
  phone: string;
  country: string;
  currentLocation: string;
  headline: string;
  yearsOfExperience: number;
  skills: ISkill[];
  education: IEducation[];
  workHistory: IWorkExperience[];
  projects: IProject[];
  preferences: ICandidatePreferences;
  completeness: IProfileCompleteness;
  isVerified: boolean;
  embedding?: number[];
  createdAt: string;
  updatedAt: string;
}

export type JobSource =
  | 'greenhouse'
  | 'lever'
  | 'ashby'
  | 'workable'
  | 'remotive'
  | 'linkedin'
  | 'wellfound'
  | 'naukri'
  | 'internshala'
  | 'remotehunter'
  | 'instahyre'
  | 'indeed'
  | 'workindia'
  | 'ycombinator'
  | 'ziprecruiter'
  | 'glassdoor'
  | 'foundit'
  | 'cuvette'
  | 'hirist'
  | 'remoteco'
  | 'weworkremotely'
  | 'arbeitnow'
  | 'jobicy'
  | 'remoteok'
  | 'career_page'
  | 'manual'
  | 'licensed_api';

export type ListingStatus = 'active' | 'expired' | 'unverified';

export type ListingRiskLevel =
  | 'insufficient_evidence'
  | 'no_detected_signals'
  | 'review_required'
  | 'high_risk';

export interface IListingRiskReason {
  code: string;
  severity: 'info' | 'warning' | 'high';
  summary: string;
  evidence: string;
  action: string;
}

export interface IListingRiskAssessment {
  version: string;
  status: ListingRiskLevel;
  reasons: IListingRiskReason[];
  assessedAt: string;
  listingHash: string;
  disclaimer: string;
  falsePositiveReportCount?: number;
  lastFalsePositiveReportAt?: string;
}

export interface INormalizedJob {
  id?: string;
  sourceId: string;
  source: JobSource;
  title: string;
  company: string;
  companyLogo?: string;
  location: string;
  country: string;
  workplaceType: WorkplaceType;
  employmentType: EmploymentType;
  experienceLevel: ExperienceLevel;
  experienceRequirement?: string;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryAnnualInrMin?: number;
  salaryAnnualInrMax?: number;
  salaryLpaMin?: number;
  salaryLpaMax?: number;
  minExperienceYears?: number;
  maxExperienceYears?: number;
  isFresherFriendly?: boolean;
  employerVerified?: boolean;
  companyId?: string;
  description: string;
  requirements: string[];
  skillsRequired: string[];
  inferredSkills?: string[];
  rawLocation?: string;
  fieldSources?: Record<string, string>;
  benefits?: string[];
  applicationUrl: string;
  applicationMethod?: SubmissionMethod | 'external_redirect';
  companyLinkedinUrl?: string;
  companyWebsite?: string;
  companyCareerPageUrl?: string;
  companyPhone?: string;
  contactPhone?: string;
  contactEmail?: string;
  duplicateHash: string;
  isExpired: boolean;
  listingStatus?: ListingStatus;
  postingDate?: string;
  discoveredAt: string;
  lastVerifiedAt?: string;
  expiresAt?: string;
  rawData?: Record<string, any>;
  embedding?: number[];
  riskAssessment?: IListingRiskAssessment;
}

export type ResearchFactStatus = 'verified' | 'conflicting' | 'stale' | 'unknown';

export interface ICompanyResearchFact {
  key: string;
  label: string;
  value: string | null;
  status: ResearchFactStatus;
  sourceUrl?: string;
  retrievedAt?: string;
  conflictingValues?: Array<{
    value: string;
    sourceUrl?: string;
    retrievedAt?: string;
  }>;
}

export interface ICompanyResearchProfile {
  companyId: string;
  name: string;
  slug: string;
  domain?: string;
  verificationStatus: 'verified' | 'unverified' | 'flagged';
  overview: ICompanyResearchFact;
  industry: ICompanyResearchFact;
  products: ICompanyResearchFact;
  recentDevelopments: Array<{
    title: string;
    summary: string;
    sourceUrl?: string;
    retrievedAt: string;
    status: ResearchFactStatus;
  }>;
  interviewQuestions: Array<{
    question: string;
    category: string;
    sourceUrl?: string;
    retrievedAt: string;
  }>;
  openings: Array<{
    _id: string;
    title: string;
    location: string;
    source: string;
    applicationUrl: string;
    discoveredAt: string;
  }>;
  cacheStatus: 'fresh' | 'stale' | 'unavailable';
  cachedAt?: string;
  expiresAt?: string;
  providerUnavailableReason?: string;
}

export type MatchRecommendation =
  | 'strong_match'
  | 'moderate_match'
  | 'weak_match'
  | 'not_recommended';

export interface IMatchBreakdown {
  skillsScore: number;      // 0-35 by default
  experienceScore: number;  // 0-25 by default
  jobTitleScore: number;    // 0-15 by default
  locationScore: number;    // 0-10 by default
  seniorityScore: number;   // 0-10 by default
  keywordsScore: number;    // 0-5 by default
  workModeCompatible?: boolean;
  employmentTypeCompatible?: boolean;
  salaryCompatible?: boolean;
}

export interface IScoringWeights {
  skills: number;     // 35
  experience: number; // 25
  jobTitle: number;   // 15
  location: number;   // 10
  seniority: number;  // 10
  keywords: number;   // 5
}

export interface IJobMatchResult {
  jobId: string;
  userId: string;
  matchScore: number; // 0-100
  recommendation: MatchRecommendation;
  breakdown: IMatchBreakdown;
  matchedSkills: string[];
  missingSkills: string[];
  eligibility: boolean;
  eligibilityReason?: string;
  reasoning: string;
  vectorSimilarity?: number;
  matchedAt: string;
}

export type ApplicationStatus =
  | 'draft'
  | 'ready'
  | 'submitting'
  | 'applied'
  | 'failed'
  | 'manual_handoff'
  | 'under_review'
  | 'interview'
  | 'rejected'
  | 'offer'
  | 'withdrawn';

export type SubmissionMethod =
  | 'greenhouse_api'
  | 'lever_api'
  | 'ashby_api'
  | 'workable_api'
  | 'ats_official'
  | 'playwright_browser'
  | 'browser_automation'
  | 'manual_handoff';

export interface IExecutionLogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  step: string;
  message: string;
}

export interface IApplicationAnswer {
  question: string;
  answer: string;
  fieldType: 'text' | 'textarea' | 'select' | 'radio' | 'checkbox' | 'file';
  confidence: number; // 0-100
  sourceField?: string;
}

export interface IApplicationPackage {
  id?: string;
  userId: string;
  organizationId?: string;
  jobId: string;
  idempotencyKey?: string;
  tailoredResumeId?: string;
  tailoredResumeContent?: string;
  coverLetter: string;
  answers: IApplicationAnswer[];
  status: ApplicationStatus;
  submissionMethod: SubmissionMethod;
  submissionResult?: {
    success: boolean;
    confirmationId?: string;
    submittedAt?: string;
    details?: string;
    screenshotUrl?: string;
    httpStatus?: number;
    verified?: boolean;
  };
  failureReason?: string;
  handoffReason?: string;
  handoffInstructions?: string;
  offerDetails?: IOfferDetails;
  rejectionDetails?: IRejectionDetails;
  executionLogs?: IExecutionLogEntry[];
  isFactuallyVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IOfferDetails {
  companyName?: string;
  recruiterEmail?: string;
  emailSubject?: string;
  summary?: string;
  compensation?: string;
  nextSteps?: string;
  emailMessageId?: string;
  receivedAt?: string;
}

export interface IRejectionDetails {
  companyName?: string;
  recruiterEmail?: string;
  emailSubject?: string;
  reason?: string;
  feedback?: string;
  emailMessageId?: string;
  receivedAt?: string;
}

export type RecruiterVerificationStatus = 'verified' | 'unverified' | 'risky';

export interface IRecruiterContact {
  id?: string;
  userId: string;
  organizationId?: string;
  name: string;
  company: string;
  role: string;
  publicProfileUrl?: string;
  email: string;
  source: string;
  verificationStatus: RecruiterVerificationStatus;
  optOut: boolean;
  createdAt: string;
}

export type OutreachStatus =
  | 'draft'
  | 'scheduled'
  | 'sent'
  | 'delivered'
  | 'bounced'
  | 'replied'
  | 'opted_out'
  | 'failed';

export interface IOutreachMessage {
  id?: string;
  userId: string;
  organizationId?: string;
  recruiterId: string;
  jobId?: string;
  channel: 'email' | 'whatsapp';
  subject?: string;
  body: string;
  status: OutreachStatus;
  sentAt?: string;
  deliveredAt?: string;
  repliedAt?: string;
  error?: string;
}

export type EmailReplyClassification =
  | 'interview_invitation'
  | 'rejection'
  | 'assessment_request'
  | 'salary_inquiry'
  | 'general_reply'
  | 'auto_responder'
  | 'spam';

export interface IExtractedInterviewDetails {
  interviewDates?: string[];
  meetingLink?: string;
  interviewType?: 'phone' | 'video' | 'onsite' | 'technical' | 'hr';
  nextSteps?: string;
  notes?: string;
}

export interface IWorkingHoursConfig {
  enabled: boolean;
  startHour: number; // 0-23
  endHour: number;   // 0-23
  timezone: string;
}

export interface IAutomationSettings {
  userId: string;
  organizationId?: string;
  enabled: boolean;
  discoveryFrequencyHours: number;
  autoApplyThreshold: number; // e.g. 75
  dailyApplicationLimit: number;
  dailyEmailOutreachLimit: number;
  dailyWhatsAppLimit: number;
  scoringWeights: IScoringWeights;
  allowedWorkplaceTypes: WorkplaceType[];
  approvedSources?: JobSource[];
  workingHours?: IWorkingHoursConfig;
  sendRecruiterOutreach: boolean;
  sendWhatsAppAlerts: boolean;
  importLinkedInAlerts?: boolean;
  sendEmailAlerts?: boolean;
  notificationEmail?: string;
  requireApprovalBeforeSubmit: boolean; // default false for autonomous
}

export type QueueName =
  | 'job-discovery'
  | 'job-verification'
  | 'resume-processing'
  | 'job-matching'
  | 'cover-letter-generation'
  | 'application-preparation'
  | 'application-generation'
  | 'application-submission'
  | 'recruiter-discovery'
  | 'email-outreach'
  | 'whatsapp-outreach'
  | 'email-monitoring'
  | 'interview-detection'
  | 'application-tracking'
  | 'notifications'
  | 'analytics';

export interface IDashboardMetrics {
  jobsDiscovered: number;
  verifiedActiveJobs: number;
  eligibleJobs: number;
  strongMatches: number;
  applicationsSubmitted: number;
  applicationsAwaitingResponse: number;
  failedSubmissions: number;
  pendingManualHandoffs: number;
  rejections: number;
  recruiterEmailsSent: number;
  whatsAppMessagesSent: number;
  repliesReceived: number;
  interviewsScheduled: number;
  offersReceived: number;
  applicationSuccessRate: number;
}

export interface IStartupVacancy {
  _id: string;
  title: string;
  location: string;
  country: string;
  workplaceType: WorkplaceType;
  employmentType: EmploymentType;
  experienceLevel: ExperienceLevel;
  experienceRequirement?: string;
  minExperienceYears?: number;
  maxExperienceYears?: number;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryLpaMin?: number;
  salaryLpaMax?: number;
  skillsRequired: string[];
  inferredSkills?: string[];
  rawLocation?: string;
  fieldSources?: Record<string, string>;
  applicationUrl: string;
  applicationMethod: string;
  source: JobSource;
  postingDate?: string;
  discoveredAt: string;
  employerVerified?: boolean;
  isFresherFriendly?: boolean;
}

export interface IStartupProfile {
  slug: string;
  name: string;
  tagline?: string;
  website?: string;
  linkedinUrl?: string;
  careerPageUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  foundedYear?: number;
  fundingStage?: string;
  batch?: string;
  isStartup: boolean;
  isRecentlyFounded: boolean;
  isIndiaHiring: boolean;
  headquarters?: string;
  locations: string[];
  sources: string[];
  contactSources: string[];
  contactEnrichedAt?: string;
  latestJobDiscoveredAt?: string;
  activeJobCount: number;
  vacancies: IStartupVacancy[];
}