import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface IDocumentGenerationHistoryDocument extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  jobId?: Types.ObjectId;
  resumeId?: Types.ObjectId;
  resumeVersionId?: Types.ObjectId;
  documentType: 'tailored_resume' | 'cover_letter' | 'ats_analysis' | 'pdf_export' | 'docx_export';
  format: 'markdown' | 'pdf' | 'docx' | 'json';
  title: string;
  atsScore?: number;
  matchedKeywords: string[];
  missingKeywords: string[];
  factGrounded: boolean;
  unverifiedClaimsBlocked: string[];
  modelUsed?: string;
  createdAt: Date;
  updatedAt: Date;
}

const DocumentGenerationHistorySchema = new Schema<IDocumentGenerationHistoryDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    jobId: { type: Schema.Types.ObjectId, ref: 'Job', index: true },
    resumeId: { type: Schema.Types.ObjectId, ref: 'Resume' },
    resumeVersionId: { type: Schema.Types.ObjectId, ref: 'ResumeVersion', index: true },
    documentType: {
      type: String,
      enum: ['tailored_resume', 'cover_letter', 'ats_analysis', 'pdf_export', 'docx_export'],
      required: true,
      index: true,
    },
    format: {
      type: String,
      enum: ['markdown', 'pdf', 'docx', 'json'],
      default: 'markdown',
    },
    title: { type: String, required: true },
    atsScore: { type: Number },
    matchedKeywords: [{ type: String }],
    missingKeywords: [{ type: String }],
    factGrounded: { type: Boolean, default: true },
    unverifiedClaimsBlocked: [{ type: String }],
    modelUsed: { type: String },
  },
  { timestamps: true }
);

DocumentGenerationHistorySchema.index({ userId: 1, createdAt: -1 });

export const DocumentGenerationHistory =
  (models.DocumentGenerationHistory as Model<IDocumentGenerationHistoryDocument>) ||
  model<IDocumentGenerationHistoryDocument>('DocumentGenerationHistory', DocumentGenerationHistorySchema);
