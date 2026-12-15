import { Schema, model, models, Model, Document } from 'mongoose';
import { WorkplaceType, EmploymentType, ExperienceLevel } from '@hirvanta/shared';

export interface IJobSearchPreferenceDocument extends Document {
  userId: Schema.Types.ObjectId;
  organizationId?: Schema.Types.ObjectId;
  name: string;
  titles: string[];
  skills: string[];
  locations: string[];
  workplaceTypes: WorkplaceType[];
  employmentTypes: EmploymentType[];
  experienceLevels: ExperienceLevel[];
  fresherFriendly: boolean;
  minExperienceYears: number;
  maxExperienceYears: number;
  minAnnualInr?: number;
  minLpa?: number;
  maxLpa?: number;
  indiaFirst: boolean;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const JobSearchPreferenceSchema = new Schema<IJobSearchPreferenceDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    name: { type: String, required: true, trim: true, default: 'Default India-First Search' },
    titles: [{ type: String }],
    skills: [{ type: String }],
    locations: [{ type: String }],
    workplaceTypes: [{ type: String, enum: ['remote', 'hybrid', 'onsite', 'any'] }],
    employmentTypes: [{ type: String, enum: ['full_time', 'contract', 'part_time', 'internship'] }],
    experienceLevels: [{ type: String, enum: ['fresher', 'internship', 'junior', 'mid', 'senior', 'lead', 'executive'] }],
    fresherFriendly: { type: Boolean, default: false },
    minExperienceYears: { type: Number, default: 0, min: 0 },
    maxExperienceYears: { type: Number, default: 3, min: 0 },
    minAnnualInr: { type: Number },
    minLpa: { type: Number },
    maxLpa: { type: Number },
    indiaFirst: { type: Boolean, default: true },
    isDefault: { type: Boolean, default: true },
  },
  { timestamps: true }
);

JobSearchPreferenceSchema.index({ userId: 1, isDefault: 1 });

export const JobSearchPreference =
  (models.JobSearchPreference as Model<IJobSearchPreferenceDocument>) ||
  model<IJobSearchPreferenceDocument>('JobSearchPreference', JobSearchPreferenceSchema);
