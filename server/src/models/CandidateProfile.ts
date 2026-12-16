import { Schema, model, models, Model, Document } from 'mongoose';
import {
  ISkill,
  IEducation,
  IWorkExperience,
  IProject,
  ICandidatePreferences,
  IProfileCompleteness,
} from '@hirvanta/shared';

export interface ICertification {
  name: string;
  issuer?: string;
  issueDate?: string;
  expiryDate?: string;
  credentialId?: string;
  credentialUrl?: string;
}

export interface ICandidateProfileDocument extends Document {
  userId: Schema.Types.ObjectId;
  organizationId?: Schema.Types.ObjectId;
  fullName: string;
  email: string;
  phone: string;
  country: string;
  currentLocation: string;
  headline: string;
  careerGoals?: string;
  yearsOfExperience: number;
  skills: ISkill[];
  education: IEducation[];
  workHistory: IWorkExperience[];
  projects: IProject[];
  certifications?: ICertification[];
  preferences: ICandidatePreferences;
  completeness: IProfileCompleteness;
  isVerified: boolean;
  embedding?: number[];
  createdAt: Date;
  updatedAt: Date;
}

const SkillSchema = new Schema<ISkill>(
  {
    name: { type: String, required: true },
    category: { type: String },
    yearsOfExperience: { type: Number },
    level: { type: String, enum: ['beginner', 'intermediate', 'advanced', 'expert'] },
  },
  { _id: false }
);

const WorkExperienceSchema = new Schema<IWorkExperience>(
  {
    company: { type: String, required: true },
    role: { type: String, required: true },
    location: { type: String, default: '' },
    startDate: { type: String, default: '' },
    endDate: { type: String, default: 'Present' },
    current: { type: Boolean, default: false },
    description: { type: String, default: '' },
    achievements: [{ type: String }],
    technologiesUsed: [{ type: String }],
  },
  { _id: true }
);

const EducationSchema = new Schema<IEducation>(
  {
    institution: { type: String, required: true },
    degree: { type: String, default: '' },
    fieldOfStudy: { type: String, default: '' },
    startDate: { type: String, default: '' },
    endDate: { type: String },
    grade: { type: String },
  },
  { _id: true }
);

const ProjectSchema = new Schema<IProject>(
  {
    name: { type: String, required: true },
    description: { type: String, default: '' },
    role: { type: String },
    liveUrl: { type: String },
    repoUrl: { type: String },
    technologiesUsed: [{ type: String }],
  },
  { _id: true }
);

const CandidatePreferencesSchema = new Schema<ICandidatePreferences>(
  {
    desiredJobTitles: [{ type: String }],
    desiredCountries: [{ type: String }],
    workplaceType: {
      type: String,
      enum: ['remote', 'hybrid', 'onsite', 'any'],
      default: 'remote',
    },
    minSalary: { type: Number },
    maxSalary: { type: Number },
    currency: { type: String, default: 'USD' },
    employmentTypes: [{ type: String, enum: ['full_time', 'contract', 'part_time', 'internship'] }],
    noticePeriodDays: { type: Number, default: 30 },
    workAuthorization: [{ type: String }],
    preferredIndustries: [{ type: String }],
  },
  { _id: false }
);

const CertificationSchema = new Schema<ICertification>(
  {
    name: { type: String, required: true },
    issuer: { type: String },
    issueDate: { type: String },
    expiryDate: { type: String },
    credentialId: { type: String },
    credentialUrl: { type: String },
  },
  { _id: true }
);

const CandidateProfileSchema = new Schema<ICandidateProfileDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    fullName: { type: String, required: true },
    email: { type: String, required: true },
    phone: { type: String, default: '' },
    country: { type: String, default: 'India' },
    currentLocation: { type: String, default: '' },
    headline: { type: String, default: '' },
    careerGoals: { type: String },
    yearsOfExperience: { type: Number, required: true, default: 0 },
    skills: [SkillSchema],
    education: [EducationSchema],
    workHistory: [WorkExperienceSchema],
    projects: [ProjectSchema],
    certifications: [CertificationSchema],
    preferences: { type: CandidatePreferencesSchema, required: true },
    completeness: {
      score: { type: Number, default: 0 },
      missingFields: [{ type: String }],
      suggestions: [{ type: String }],
    },
    isVerified: { type: Boolean, default: false },
    embedding: [{ type: Number }],
  },
  {
    timestamps: true,
  }
);

CandidateProfileSchema.index({ 'skills.name': 1 });
CandidateProfileSchema.index({ 'preferences.desiredJobTitles': 1 });

export const CandidateProfile =
  (models.CandidateProfile as Model<ICandidateProfileDocument>) ||
  model<ICandidateProfileDocument>('CandidateProfile', CandidateProfileSchema);
