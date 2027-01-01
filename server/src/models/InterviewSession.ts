import { Schema, model, models, Model, Document, Types } from 'mongoose';

export type InterviewRoundType =
  | 'hr'
  | 'technical'
  | 'behavioral'
  | 'mixed'
  | 'resume_based'
  | 'system_design';

export type InterviewLanguage = 'en' | 'hinglish';

export interface IInterviewRubric {
  relevance: number;
  accuracy: number | null;
  structure: number;
  specificity: number;
}

export interface IInterviewQuestionItem {
  questionId: string;
  category: InterviewRoundType;
  question: string;
  focusArea: string;
  isFollowUp?: boolean;
  skipped?: boolean;
  userAnswer?: string;
  idempotencyKey?: string;
  inputMode?: 'text' | 'voice';
  technicalScore?: number;
  communicationScore?: number;
  rubric?: IInterviewRubric;
  citedExcerpts?: string[];
  strengths?: string[];
  corrections?: string[];
  feedback?: string;
  idealOutline?: string;
  groundedSampleResponse?: string;
  nextPracticeTask?: string;
  answeredAt?: Date;
}

export interface IInterviewSessionDocument extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  jobId?: Types.ObjectId;
  applicationId?: Types.ObjectId;
  isMockSession: boolean;
  targetRole: string;
  companyName?: string;
  roundType: InterviewRoundType;
  language: InterviewLanguage;
  maxQuestions: number;
  status: 'in_progress' | 'paused' | 'completed';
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
      enum: ['hr', 'technical', 'behavioral', 'mixed', 'resume_based', 'system_design'],
      required: true,
    },
    question: { type: String, required: true },
    focusArea: { type: String, required: true },
    isFollowUp: { type: Boolean, default: false },
    skipped: { type: Boolean, default: false },
    userAnswer: { type: String },
    idempotencyKey: { type: String },
    inputMode: { type: String, enum: ['text', 'voice'], default: 'text' },
    technicalScore: { type: Number },
    communicationScore: { type: Number },
    rubric: { type: Schema.Types.Mixed },
    citedExcerpts: [{ type: String }],
    strengths: [{ type: String }],
    corrections: [{ type: String }],
    feedback: { type: String },
    idealOutline: { type: String },
    groundedSampleResponse: { type: String },
    nextPracticeTask: { type: String },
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
    isMockSession: { type: Boolean, default: true },
    targetRole: { type: String, required: true },
    companyName: { type: String },
    roundType: {
      type: String,
      enum: ['hr', 'technical', 'behavioral', 'mixed', 'resume_based', 'system_design'],
      default: 'technical',
    },
    language: {
      type: String,
      enum: ['en', 'hinglish'],
      default: 'en',
    },
    maxQuestions: { type: Number, default: 5 },
    status: { type: String, enum: ['in_progress', 'paused', 'completed'], default: 'in_progress' },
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
