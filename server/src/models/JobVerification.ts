import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface IJobVerificationDocument extends Document {
  jobId: Types.ObjectId;
  checkedAt: Date;
  httpStatus?: number;
  isActive: boolean;
  verificationMethod: 'http_get' | 'ats_api' | 'manual';
  reason?: string;
  responseTimeMs?: number;
  createdAt: Date;
  updatedAt: Date;
}

const JobVerificationSchema = new Schema<IJobVerificationDocument>(
  {
    jobId: { type: Schema.Types.ObjectId, ref: 'Job', required: true, index: true },
    checkedAt: { type: Date, default: Date.now, index: true },
    httpStatus: { type: Number },
    isActive: { type: Boolean, required: true },
    verificationMethod: {
      type: String,
      enum: ['http_get', 'ats_api', 'manual'],
      default: 'http_get',
    },
    reason: { type: String },
    responseTimeMs: { type: Number },
  },
  { timestamps: true }
);

JobVerificationSchema.index({ jobId: 1, checkedAt: -1 });

export const JobVerification =
  (models.JobVerification as Model<IJobVerificationDocument>) ||
  model<IJobVerificationDocument>('JobVerification', JobVerificationSchema);
