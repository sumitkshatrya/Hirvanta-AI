import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface IApprovedMemoryNote {
  noteId: string;
  category: 'goal' | 'preference' | 'experience_context' | 'salary' | 'availability' | 'constraint';
  content: string;
  approvedByUser: boolean;
  source: 'user' | 'resume' | 'ai_extracted';
  updatedAt: Date;
}

export interface ICareerMemoryDocument extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  headline: string;
  summary: string;
  careerGoals: string;
  targetRoles: string[];
  preferredLocations: string[];
  workplacePreference: 'remote' | 'hybrid' | 'onsite' | 'any';
  verifiedSkills: string[];
  certifications: Array<{
    name: string;
    issuer?: string;
    issueDate?: string;
    credentialId?: string;
  }>;
  salaryExpectation: {
    minAnnualInr?: number;
    maxAnnualInr?: number;
    minLpa?: number;
    maxLpa?: number;
    currency: string;
  };
  noticePeriodDays: number;
  workAuthorization: string[];
  approvedMemoryNotes: IApprovedMemoryNote[];
  verifiedFactsCount: number;
  pendingFactsCount: number;
  totalApplicationsSubmitted: number;
  lastSyncedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ApprovedMemoryNoteSchema = new Schema<IApprovedMemoryNote>(
  {
    noteId: { type: String, required: true },
    category: {
      type: String,
      enum: ['goal', 'preference', 'experience_context', 'salary', 'availability', 'constraint'],
      default: 'preference',
    },
    content: { type: String, required: true },
    approvedByUser: { type: Boolean, default: true },
    source: { type: String, enum: ['user', 'resume', 'ai_extracted'], default: 'user' },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const CareerMemorySchema = new Schema<ICareerMemoryDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    headline: { type: String, default: '' },
    summary: { type: String, default: '' },
    careerGoals: { type: String, default: '' },
    targetRoles: [{ type: String }],
    preferredLocations: [{ type: String }],
    workplacePreference: {
      type: String,
      enum: ['remote', 'hybrid', 'onsite', 'any'],
      default: 'remote',
    },
    verifiedSkills: [{ type: String }],
    certifications: [
      {
        name: { type: String, required: true },
        issuer: { type: String },
        issueDate: { type: String },
        credentialId: { type: String },
      },
    ],
    salaryExpectation: {
      minAnnualInr: { type: Number },
      maxAnnualInr: { type: Number },
      minLpa: { type: Number },
      maxLpa: { type: Number },
      currency: { type: String, default: 'INR' },
    },
    noticePeriodDays: { type: Number, default: 30 },
    workAuthorization: [{ type: String }],
    approvedMemoryNotes: [ApprovedMemoryNoteSchema],
    verifiedFactsCount: { type: Number, default: 0 },
    pendingFactsCount: { type: Number, default: 0 },
    totalApplicationsSubmitted: { type: Number, default: 0 },
    lastSyncedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export const CareerMemory =
  (models.CareerMemory as Model<ICareerMemoryDocument>) ||
  model<ICareerMemoryDocument>('CareerMemory', CareerMemorySchema);
