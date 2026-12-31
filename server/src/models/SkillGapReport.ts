import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface ISkillDemandItem {
  skill: string;
  demandCount: number;
  demandPercent: number;
  candidateHasSkill: boolean;
  priority: 'critical' | 'recommended' | 'nice_to_have';
}

export interface ISkillGapReportDocument extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  targetRole: string;
  jobsAnalyzedCount: number;
  verifiedCandidateSkills: string[];
  matchedSkills: string[];
  missingSkills: string[];
  readinessScore: number;
  marketDemandBreakdown: ISkillDemandItem[];
  recommendations: string[];
  createdAt: Date;
  updatedAt: Date;
}

const SkillDemandItemSchema = new Schema<ISkillDemandItem>(
  {
    skill: { type: String, required: true },
    demandCount: { type: Number, required: true },
    demandPercent: { type: Number, required: true },
    candidateHasSkill: { type: Boolean, required: true },
    priority: { type: String, enum: ['critical', 'recommended', 'nice_to_have'], required: true },
  },
  { _id: false }
);

const SkillGapReportSchema = new Schema<ISkillGapReportDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    targetRole: { type: String, required: true },
    jobsAnalyzedCount: { type: Number, default: 0 },
    verifiedCandidateSkills: [{ type: String }],
    matchedSkills: [{ type: String }],
    missingSkills: [{ type: String }],
    readinessScore: { type: Number, default: 0 },
    marketDemandBreakdown: [SkillDemandItemSchema],
    recommendations: [{ type: String }],
  },
  { timestamps: true }
);

SkillGapReportSchema.index({ userId: 1, createdAt: -1 });

export const SkillGapReport =
  (models.SkillGapReport as Model<ISkillGapReportDocument>) ||
  model<ISkillGapReportDocument>('SkillGapReport', SkillGapReportSchema);
