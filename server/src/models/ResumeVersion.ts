import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface IResumeVersionDocument extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  baseResumeId: Types.ObjectId;
  jobId?: Types.ObjectId;
  tailoredHeadline: string;
  tailoredSummary: string;
  highlightedSkills: string[];
  tailoredBulletPoints: Array<{
    experienceId?: string;
    originalPoint: string;
    tailoredPoint: string;
  }>;
  formattedMarkdownContent: string;
  formattedPdfStorageKey?: string;
  formattedDocxStorageKey?: string;
  atsScore?: number;
  matchedKeywords?: string[];
  missingKeywords?: string[];
  qualityScore?: number;
  qualityFeedback?: string[];
  changesSummary: string[];
  isFactuallyAccurate: boolean;
  isApprovedImmutable?: boolean;
  isArchived?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ResumeVersionSchema = new Schema<IResumeVersionDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    baseResumeId: { type: Schema.Types.ObjectId, ref: 'Resume', required: true, index: true },
    jobId: { type: Schema.Types.ObjectId, ref: 'Job', index: true },
    tailoredHeadline: { type: String, required: true },
    tailoredSummary: { type: String, required: true },
    highlightedSkills: [{ type: String }],
    tailoredBulletPoints: [
      {
        experienceId: { type: String },
        originalPoint: { type: String },
        tailoredPoint: { type: String },
      },
    ],
    formattedMarkdownContent: { type: String, required: true },
    formattedPdfStorageKey: { type: String },
    formattedDocxStorageKey: { type: String },
    atsScore: { type: Number },
    matchedKeywords: [{ type: String }],
    missingKeywords: [{ type: String }],
    qualityScore: { type: Number },
    qualityFeedback: [{ type: String }],
    changesSummary: [{ type: String }],
    isFactuallyAccurate: { type: Boolean, default: true },
    isApprovedImmutable: { type: Boolean, default: true },
    isArchived: { type: Boolean, default: false },
  },
  {
    timestamps: true,
  }
);

ResumeVersionSchema.index({ userId: 1, jobId: 1 });

export const ResumeVersion =
  (models.ResumeVersion as Model<IResumeVersionDocument>) ||
  model<IResumeVersionDocument>('ResumeVersion', ResumeVersionSchema);
