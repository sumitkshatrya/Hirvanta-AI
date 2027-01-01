import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface ICoachNextAction {
  actionId: string;
  title: string;
  whyItMatters: string;
  evidenceType: 'job_gap' | 'mock_interview' | 'application_outcome' | 'profile_baseline';
  evidenceRef?: string;
  actionRoute: string;
  completed: boolean;
}

export interface ICoachCheckIn {
  checkInId: string;
  note: string;
  createdAt: Date;
}

export interface ICareerCoachPlanDocument extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  goals: string[];
  nextActions: ICoachNextAction[];
  weeklyCheckIns: ICoachCheckIn[];
  lastCoachSummary?: string;
  lastGeneratedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const CoachNextActionSchema = new Schema<ICoachNextAction>(
  {
    actionId: { type: String, required: true },
    title: { type: String, required: true },
    whyItMatters: { type: String, required: true },
    evidenceType: {
      type: String,
      enum: ['job_gap', 'mock_interview', 'application_outcome', 'profile_baseline'],
      default: 'profile_baseline',
    },
    evidenceRef: { type: String },
    actionRoute: { type: String, default: '/career-growth' },
    completed: { type: Boolean, default: false },
  },
  { _id: false }
);

const CoachCheckInSchema = new Schema<ICoachCheckIn>(
  {
    checkInId: { type: String, required: true },
    note: { type: String, required: true, maxlength: 1500 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const CareerCoachPlanSchema = new Schema<ICareerCoachPlanDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    goals: [{ type: String }],
    nextActions: [CoachNextActionSchema],
    weeklyCheckIns: [CoachCheckInSchema],
    lastCoachSummary: { type: String },
    lastGeneratedAt: { type: Date },
  },
  { timestamps: true }
);

export const CareerCoachPlan: Model<ICareerCoachPlanDocument> =
  (models.CareerCoachPlan as Model<ICareerCoachPlanDocument>) ||
  model<ICareerCoachPlanDocument>('CareerCoachPlan', CareerCoachPlanSchema);
