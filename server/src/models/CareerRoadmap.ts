import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface IRoadmapTaskItem {
  taskKey: string;
  title: string;
  estimatedHours: number;
  completed: boolean;
  completedAt?: Date;
  prerequisites?: string[];
  practiceQuestion?: string;
  resourceLabel?: string;
}

export interface IRoadmapPhase {
  phase: '30_days' | '60_days' | '90_days';
  title: string;
  allocatedHours: number;
  focusSkills: string[];
  milestones: string[];
  tasks: IRoadmapTaskItem[];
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
  weeklyHoursBudget: number;
  completedLearningSkills: string[];
  phases: IRoadmapPhase[];
  projectRecommendations: IProjectRecommendation[];
  createdAt: Date;
  updatedAt: Date;
}

const RoadmapTaskItemSchema = new Schema<IRoadmapTaskItem>(
  {
    taskKey: { type: String, required: true },
    title: { type: String, required: true },
    estimatedHours: { type: Number, default: 2 },
    completed: { type: Boolean, default: false },
    completedAt: { type: Date },
    prerequisites: [{ type: String }],
    practiceQuestion: { type: String },
    resourceLabel: { type: String },
  },
  { _id: false }
);

const RoadmapPhaseSchema = new Schema<IRoadmapPhase>(
  {
    phase: { type: String, enum: ['30_days', '60_days', '90_days'], required: true },
    title: { type: String, required: true },
    allocatedHours: { type: Number, default: 0 },
    focusSkills: [{ type: String }],
    milestones: [{ type: String }],
    tasks: [RoadmapTaskItemSchema],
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
    weeklyHoursBudget: { type: Number, default: 8 },
    completedLearningSkills: [{ type: String }],
    phases: [RoadmapPhaseSchema],
    projectRecommendations: [ProjectRecommendationSchema],
  },
  { timestamps: true }
);

CareerRoadmapSchema.index({ userId: 1, createdAt: -1 });

export const CareerRoadmap =
  (models.CareerRoadmap as Model<ICareerRoadmapDocument>) ||
  model<ICareerRoadmapDocument>('CareerRoadmap', CareerRoadmapSchema);
