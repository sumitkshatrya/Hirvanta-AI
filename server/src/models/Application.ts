import { Schema, model, models, Model, Document } from 'mongoose';
import {
  ApplicationStatus,
  SubmissionMethod,
  IApplicationAnswer,
  IExecutionLogEntry,
  IExtractedInterviewDetails,
  APPLICATION_STATUSES,
} from '@hirvanta/shared';

export interface IApplicationDocument extends Document {
  userId: Schema.Types.ObjectId;
  organizationId?: Schema.Types.ObjectId;
  jobId: Schema.Types.ObjectId;
  idempotencyKey?: string;
  tailoredResumeId?: Schema.Types.ObjectId;
  tailoredResumeContent?: string;
  coverLetter: string;
  answers: IApplicationAnswer[];
  status: ApplicationStatus;
  submissionMethod: SubmissionMethod;
  submissionResult?: {
    success: boolean;
    confirmationId?: string;
    submittedAt?: Date;
    details?: string;
    screenshotUrl?: string;
    httpStatus?: number;
    verified?: boolean;
    uncertainOutcome?: boolean;
    evidenceType?: 'api_receipt' | 'dom_confirmation' | 'json_response' | 'manual_receipt';
    receiptHash?: string;
  };
  approvedByUser?: boolean;
  approvedAt?: Date;
  submittingStartedAt?: Date;
  submissionIdempotencyKey?: string;
  attemptCount?: number;
  lastAttemptAt?: Date;
  failureReason?: string;
  handoffReason?: string;
  handoffInstructions?: string;
  interviewDetails?: IExtractedInterviewDetails & {
    recruiterEmail?: string;
    emailMessageId?: string;
    detectedAt?: Date;
  };
  offerDetails?: {
    companyName?: string;
    recruiterEmail?: string;
    emailSubject?: string;
    summary?: string;
    compensation?: string;
    nextSteps?: string;
    emailMessageId?: string;
    receivedAt?: Date;
  };
  rejectionDetails?: {
    companyName?: string;
    recruiterEmail?: string;
    emailSubject?: string;
    reason?: string;
    feedback?: string;
    emailMessageId?: string;
    receivedAt?: Date;
  };
  executionLogs: IExecutionLogEntry[];
  isFactuallyVerified: boolean;
  notes?: string;
  timeline: Array<{
    status: ApplicationStatus;
    changedAt: Date;
    notes?: string;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const ApplicationAnswerSchema = new Schema<IApplicationAnswer>(
  {
    question: { type: String, required: true },
    answer: { type: String, required: true },
    fieldType: {
      type: String,
      enum: ['text', 'textarea', 'select', 'radio', 'checkbox', 'file'],
      default: 'text',
    },
    confidence: { type: Number, default: 100 },
    sourceField: { type: String },
  },
  { _id: false }
);

const ExecutionLogSchema = new Schema<IExecutionLogEntry>(
  {
    timestamp: { type: String, required: true },
    level: { type: String, enum: ['info', 'warn', 'error'], default: 'info' },
    step: { type: String, required: true },
    message: { type: String, required: true },
  },
  { _id: false }
);

const ApplicationSchema = new Schema<IApplicationDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    jobId: { type: Schema.Types.ObjectId, ref: 'Job', required: true, index: true },
    idempotencyKey: { type: String, sparse: true, unique: true },
    tailoredResumeId: { type: Schema.Types.ObjectId, ref: 'ResumeVersion' },
    tailoredResumeContent: { type: String },
    coverLetter: { type: String, required: true },
    answers: [ApplicationAnswerSchema],
    status: {
      type: String,
      enum: APPLICATION_STATUSES,
      default: 'draft',
      index: true,
    },
    submissionMethod: {
      type: String,
      enum: [
        'greenhouse_api',
        'lever_api',
        'ashby_api',
        'workable_api',
        'ats_official',
        'playwright_browser',
        'browser_automation',
        'manual_handoff',
      ],
      default: 'playwright_browser',
    },
    submissionResult: {
      success: { type: Boolean },
      confirmationId: { type: String },
      submittedAt: { type: Date },
      details: { type: String },
      screenshotUrl: { type: String },
      httpStatus: { type: Number },
      verified: { type: Boolean },
      uncertainOutcome: { type: Boolean },
      evidenceType: { type: String },
      receiptHash: { type: String },
    },
    approvedByUser: { type: Boolean, default: false },
    approvedAt: { type: Date },
    submittingStartedAt: { type: Date },
    submissionIdempotencyKey: { type: String, sparse: true },
    attemptCount: { type: Number, default: 0 },
    lastAttemptAt: { type: Date },
    failureReason: { type: String },
    handoffReason: { type: String },
    handoffInstructions: { type: String },
    interviewDetails: {
      interviewDates: [{ type: String }],
      meetingLink: { type: String },
      interviewType: { type: String },
      nextSteps: { type: String },
      notes: { type: String },
      recruiterEmail: { type: String },
      emailMessageId: { type: String },
      detectedAt: { type: Date },
    },
    offerDetails: {
      companyName: { type: String },
      recruiterEmail: { type: String },
      emailSubject: { type: String },
      summary: { type: String },
      compensation: { type: String },
      nextSteps: { type: String },
      emailMessageId: { type: String },
      receivedAt: { type: Date },
    },
    rejectionDetails: {
      companyName: { type: String },
      recruiterEmail: { type: String },
      emailSubject: { type: String },
      reason: { type: String },
      feedback: { type: String },
      emailMessageId: { type: String },
      receivedAt: { type: Date },
    },
    executionLogs: [ExecutionLogSchema],
    isFactuallyVerified: { type: Boolean, default: true },
    notes: { type: String },
    timeline: [
      {
        status: { type: String, required: true },
        changedAt: { type: Date, default: Date.now },
        notes: { type: String },
      },
    ],
  },
  {
    timestamps: true,
  }
);

ApplicationSchema.index({ userId: 1, jobId: 1 }, { unique: true });
ApplicationSchema.index({ userId: 1, status: 1, updatedAt: -1 });
ApplicationSchema.index({ userId: 1, createdAt: -1 });

export const Application =
  (models.Application as Model<IApplicationDocument>) ||
  model<IApplicationDocument>('Application', ApplicationSchema);
