import { Schema, model, models, Model, Document, Types } from 'mongoose';

export type FactCategory =
  | 'skill'
  | 'experience'
  | 'education'
  | 'project'
  | 'certification'
  | 'preference'
  | 'authorization'
  | 'goal'
  | 'contact';

export type FactVerificationStatus = 'pending' | 'verified' | 'edited' | 'rejected';

export interface ICandidateFactDocument extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  category: FactCategory;
  factKey: string;
  label: string;
  value: string;
  structuredData?: Record<string, any>;
  source: 'resume_upload' | 'manual_entry' | 'ai_extraction' | 'profile_sync';
  sourceResumeId?: Types.ObjectId;
  confidence: number;
  verificationStatus: FactVerificationStatus;
  verifiedAt?: Date;
  editedByUser: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const CandidateFactSchema = new Schema<ICandidateFactDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    category: {
      type: String,
      enum: [
        'skill',
        'experience',
        'education',
        'project',
        'certification',
        'preference',
        'authorization',
        'goal',
        'contact',
      ],
      required: true,
      index: true,
    },
    factKey: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    value: { type: String, required: true, trim: true },
    structuredData: { type: Schema.Types.Mixed },
    source: {
      type: String,
      enum: ['resume_upload', 'manual_entry', 'ai_extraction', 'profile_sync'],
      default: 'profile_sync',
    },
    sourceResumeId: { type: Schema.Types.ObjectId, ref: 'Resume' },
    confidence: { type: Number, min: 0, max: 1, default: 0.9 },
    verificationStatus: {
      type: String,
      enum: ['pending', 'verified', 'edited', 'rejected'],
      default: 'pending',
      index: true,
    },
    verifiedAt: { type: Date },
    editedByUser: { type: Boolean, default: false },
  },
  { timestamps: true }
);

CandidateFactSchema.index({ userId: 1, category: 1, factKey: 1 }, { unique: true });

export const CandidateFact =
  (models.CandidateFact as Model<ICandidateFactDocument>) ||
  model<ICandidateFactDocument>('CandidateFact', CandidateFactSchema);
