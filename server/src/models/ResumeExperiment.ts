import { Schema, model, models, Model, Document, Types } from 'mongoose';

export type ExperimentStatus = 'active' | 'paused' | 'ended';

export interface IExperimentAssignment {
  assignmentKey: string;
  jobId?: string;
  duplicateHash?: string;
  role?: string;
  source?: string;
  variant: 'A' | 'B';
  resumeVersionId: Types.ObjectId;
  overridden?: boolean;
  overrideReason?: string;
  applicationId?: string;
  assignedAt: Date;
}

export interface IResumeExperimentDocument extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  name: string;
  targetRoleCohort: string;
  primaryMetric: 'reply_rate' | 'interview_rate';
  observationWindowDays: number;
  minSamplePerVariant: number;
  sampleSizeRationale: string;
  variantAVersionId: Types.ObjectId;
  variantBVersionId: Types.ObjectId;
  status: ExperimentStatus;
  pauseReason?: string;
  assignments: IExperimentAssignment[];
  createdAt: Date;
  updatedAt: Date;
}

const ExperimentAssignmentSchema = new Schema<IExperimentAssignment>(
  {
    assignmentKey: { type: String, required: true },
    jobId: { type: String },
    duplicateHash: { type: String },
    role: { type: String },
    source: { type: String },
    variant: { type: String, enum: ['A', 'B'], required: true },
    resumeVersionId: { type: Schema.Types.ObjectId, ref: 'ResumeVersion', required: true },
    overridden: { type: Boolean, default: false },
    overrideReason: { type: String },
    applicationId: { type: String },
    assignedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const ResumeExperimentSchema = new Schema<IResumeExperimentDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    targetRoleCohort: { type: String, required: true, trim: true, maxlength: 150 },
    primaryMetric: { type: String, enum: ['reply_rate', 'interview_rate'], default: 'reply_rate' },
    observationWindowDays: { type: Number, default: 14, min: 7, max: 90 },
    minSamplePerVariant: { type: Number, default: 15, min: 5, max: 200 },
    sampleSizeRationale: { type: String, default: 'Minimum 15 applications per variant before interpreting directional rate differences.' },
    variantAVersionId: { type: Schema.Types.ObjectId, ref: 'ResumeVersion', required: true },
    variantBVersionId: { type: Schema.Types.ObjectId, ref: 'ResumeVersion', required: true },
    status: { type: String, enum: ['active', 'paused', 'ended'], default: 'active', index: true },
    pauseReason: { type: String },
    assignments: [ExperimentAssignmentSchema],
  },
  { timestamps: true }
);

ResumeExperimentSchema.index({ userId: 1, status: 1, createdAt: -1 });

export const ResumeExperiment: Model<IResumeExperimentDocument> =
  (models.ResumeExperiment as Model<IResumeExperimentDocument>) ||
  model<IResumeExperimentDocument>('ResumeExperiment', ResumeExperimentSchema);
