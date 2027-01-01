import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface IJobRiskReportDocument extends Document {
  jobId: Types.ObjectId;
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  assessmentVersion: string;
  listingHash: string;
  reportedReason: string;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const JobRiskReportSchema = new Schema<IJobRiskReportDocument>(
  {
    jobId: { type: Schema.Types.ObjectId, ref: 'Job', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    assessmentVersion: { type: String, required: true },
    listingHash: { type: String, required: true },
    reportedReason: { type: String, required: true, trim: true, maxlength: 200 },
    notes: { type: String, trim: true, maxlength: 1000 },
  },
  { timestamps: true }
);

JobRiskReportSchema.index({ jobId: 1, userId: 1, listingHash: 1 }, { unique: true });

export const JobRiskReport: Model<IJobRiskReportDocument> =
  (models.JobRiskReport as Model<IJobRiskReportDocument>) ||
  model<IJobRiskReportDocument>('JobRiskReport', JobRiskReportSchema);
