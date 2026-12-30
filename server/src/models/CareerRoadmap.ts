import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface IRoadmapPhase {
  phase: '30_days' | '60_days' | '90_days';
  title: string;
  focusSkills: string[];
  milestones: string[];
  deliverableProject?: string;
}

export interface IProjectRecommendation {
  title: string;
  description: string;
  skillsCovered: string[];
  estimatedHours: number;
}

export interface ICareerRoadmapDocument extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  skillGapReportId?: Types.ObjectId;
  targetRole: string;
  phases: IRoadmapPhase[];
  projectRecommendations: IProjectRecommendation[];
  createdAt: Date;
  updatedAt: Date;
}

const RoadmapPhaseSchema = new Schema<IRoadmapPhase>(
  {
    phase: { type: String, enum: ['30_days', '60_days', '90_days'], required: true },
    title: { type: String, required: true },
    focusSkills: [{ type: String }],
    milestones: [{ type: String }],
    deliverableProject: { type: String },
  },
  { _id: false }
);

const ProjectRecommendationSchema = new Schema<IProjectRecommendation>(
  {
    title: { type: String, required: true },
    description: { type: String, required: true },
    skillsCovered: [{ type: String }],
    estimatedHours: { type: Number, default: 20 },
  },
  { _id: false }
);

const CareerRoadmapSchema = new Schema<ICareerRoadmapDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    skillGapReportId: { type: Schema.Types.ObjectId, ref: 'SkillGapReport' },
    targetRole: { type: String, required: true },
    phases: [RoadmapPhaseSchema],
    projectRecommendations: [ProjectRecommendationSchema],
  },
  { timestamps: true }
);

CareerRoadmapSchema.index({ userId: 1, createdAt: -1 });

export const CareerRoadmap =
  (models.CareerRoadmap as Model<ICareerRoadmapDocument>) ||
  model<ICareerRoadmapDocument>('CareerRoadmap', CareerRoadmapSchema);
