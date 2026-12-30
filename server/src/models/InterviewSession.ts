import { Schema, model, models, Model, Document, Types } from 'mongoose';

export type InterviewRoundType = 'hr' | 'technical' | 'resume_based' | 'system_design';

export interface IInterviewQuestionItem {
  questionId: string;
  category: InterviewRoundType;
  question: string;
  focusArea: string;
  userAnswer?: string;
  inputMode?: 'text' | 'voice';
  technicalScore?: number;
  communicationScore?: number;
  feedback?: string;
  idealOutline?: string;
  answeredAt?: Date;
}

export interface IInterviewSessionDocument extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  jobId?: Types.ObjectId;
  applicationId?: Types.ObjectId;
  targetRole: string;
  companyName?: string;
  roundType: InterviewRoundType;
  status: 'in_progress' | 'completed';
  questions: IInterviewQuestionItem[];
  overallScore: number;
  communicationScore: number;
  technicalScore: number;
  strengths: string[];
  improvements: string[];
  createdAt: Date;
  updatedAt: Date;
}

const InterviewQuestionItemSchema = new Schema<IInterviewQuestionItem>(
  {
    questionId: { type: String, required: true },
    category: {
      type: String,
      enum: ['hr', 'technical', 'resume_based', 'system_design'],
      required: true,
    },
    question: { type: String, required: true },
    focusArea: { type: String, required: true },
    userAnswer: { type: String },
    inputMode: { type: String, enum: ['text', 'voice'], default: 'text' },
    technicalScore: { type: Number },
    communicationScore: { type: Number },
    feedback: { type: String },
    idealOutline: { type: String },
    answeredAt: { type: Date },
  },
  { _id: false }
);

const InterviewSessionSchema = new Schema<IInterviewSessionDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    jobId: { type: Schema.Types.ObjectId, ref: 'Job' },
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application' },
    targetRole: { type: String, required: true },
    companyName: { type: String },
    roundType: {
      type: String,
      enum: ['hr', 'technical', 'resume_based', 'system_design'],
      default: 'technical',
    },
    status: { type: String, enum: ['in_progress', 'completed'], default: 'in_progress' },
    questions: [InterviewQuestionItemSchema],
    overallScore: { type: Number, default: 0 },
    communicationScore: { type: Number, default: 0 },
    technicalScore: { type: Number, default: 0 },
    strengths: [{ type: String }],
    improvements: [{ type: String }],
  },
  { timestamps: true }
);

InterviewSessionSchema.index({ userId: 1, createdAt: -1 });

export const InterviewSession =
  (models.InterviewSession as Model<IInterviewSessionDocument>) ||
  model<IInterviewSessionDocument>('InterviewSession', InterviewSessionSchema);
