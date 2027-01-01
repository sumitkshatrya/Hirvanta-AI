import { Schema, model, models, Model, Document, Types } from 'mongoose';
import {
  JobSource,
  WorkplaceType,
  EmploymentType,
  ExperienceLevel,
  ListingStatus,
  SubmissionMethod,
  JOB_SOURCES,
  IListingRiskAssessment,
} from '@hirvanta/shared';

export interface IJobDocument extends Document {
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
  companyId?: Types.ObjectId;
  description: string;
  requirements: string[];
  skillsRequired: string[];
  inferredSkills?: string[];
  rawLocation?: string;
  fieldSources?: Record<string, string>;
  benefits: string[];
  applicationUrl: string;
  applicationMethod: SubmissionMethod | 'external_redirect';
  companyLinkedinUrl?: string;
  companyWebsite?: string;
  companyPhone?: string;
  contactPhone?: string;
  contactEmail?: string;
  duplicateHash: string;
  isExpired: boolean;
  listingStatus: ListingStatus;
  postingDate?: Date;
  discoveredAt: Date;
  lastVerifiedAt?: Date;
  expiresAt?: Date;
  verificationHttpStatus?: number;
  riskAssessment?: IListingRiskAssessment;
  rawData?: Record<string, any>;
  embedding?: number[];
  createdAt: Date;
  updatedAt: Date;
}

const JobSchema = new Schema<IJobDocument>(
  {
    sourceId: { type: String, required: true },
    source: {
      type: String,
      enum: JOB_SOURCES,
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, index: true },
    company: { type: String, required: true, trim: true, index: true },
    companyLogo: { type: String },
    location: { type: String, required: true, index: true },
    country: { type: String, required: true, index: true },
    workplaceType: {
      type: String,
      enum: ['unknown', 'remote', 'hybrid', 'onsite', 'any'],
      default: 'unknown',
      index: true,
    },
    employmentType: {
      type: String,
      enum: ['unknown', 'full_time', 'contract', 'part_time', 'internship'],
      default: 'unknown',
      index: true,
    },
    experienceLevel: {
      type: String,
      enum: ['fresher', 'internship', 'junior', 'mid', 'senior', 'lead', 'executive'],
      default: 'mid',
      index: true,
    },
    experienceRequirement: { type: String },
    salaryMin: { type: Number },
    salaryMax: { type: Number },
    salaryCurrency: { type: String },
    salaryAnnualInrMin: { type: Number, index: true },
    salaryAnnualInrMax: { type: Number, index: true },
    salaryLpaMin: { type: Number },
    salaryLpaMax: { type: Number },
    minExperienceYears: { type: Number, index: true },
    maxExperienceYears: { type: Number },
    isFresherFriendly: { type: Boolean, default: false, index: true },
    employerVerified: { type: Boolean, default: false, index: true },
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', index: true },
    description: { type: String, required: true },
    requirements: [{ type: String }],
    inferredSkills: [String],
    rawLocation: String,
    fieldSources: Schema.Types.Mixed,
    skillsRequired: [{ type: String, index: true }],
    benefits: [{ type: String }],
    applicationUrl: { type: String, required: true },
    applicationMethod: {
      type: String,
      enum: [
        'greenhouse_api',
        'lever_api',
        'ashby_api',
        'workable_api',
        'ats_official',
        'playwright_browser',
        'browser_automation',
        'manual_handoff',
        'external_redirect',
      ],
      default: 'playwright_browser',
    },
    companyLinkedinUrl: { type: String },
    companyWebsite: { type: String },
    companyPhone: { type: String },
    contactPhone: { type: String },
    contactEmail: { type: String },
    duplicateHash: { type: String, required: true, unique: true },
    isExpired: { type: Boolean, default: false, index: true },
    listingStatus: {
      type: String,
      enum: ['active', 'expired', 'unverified'],
      default: 'unverified',
      index: true,
    },
    postingDate: { type: Date },
    discoveredAt: { type: Date, default: Date.now, index: true },
    lastVerifiedAt: { type: Date, index: true },
    expiresAt: { type: Date },
    verificationHttpStatus: { type: Number },
    riskAssessment: { type: Schema.Types.Mixed },
    rawData: { type: Schema.Types.Mixed },
    embedding: [{ type: Number }],
  },
  {
    timestamps: true,
  }
);

JobSchema.index({ source: 1, sourceId: 1 }, { unique: true });
JobSchema.index({ isExpired: 1, discoveredAt: -1 });
JobSchema.index({ isExpired: 1, source: 1, discoveredAt: -1 });
JobSchema.index({ isExpired: 1, listingStatus: 1, discoveredAt: -1 });
JobSchema.index({ isExpired: 1, country: 1, workplaceType: 1, experienceLevel: 1 });
JobSchema.index({ isExpired: 1, isFresherFriendly: 1, discoveredAt: -1 });
JobSchema.index({ isExpired: 1, salaryAnnualInrMax: -1 });
JobSchema.index({ company: 'text', title: 'text', skillsRequired: 'text' });

export const Job =
  (models.Job as Model<IJobDocument>) ||
  model<IJobDocument>('Job', JobSchema);
