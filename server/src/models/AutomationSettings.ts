import { Schema, model, models, Model, Document } from 'mongoose';
import { IScoringWeights, WorkplaceType, JobSource, IWorkingHoursConfig } from '@hirvanta/shared';

export interface IAutomationSettingsDocument extends Document {
  userId: Schema.Types.ObjectId;
  organizationId?: Schema.Types.ObjectId;
  enabled: boolean;
  discoveryFrequencyHours: number;
  autoApplyThreshold: number;
  dailyApplicationLimit: number;
  quotaDay?: string;
  quotaAttempts?: string[];
  dailyEmailOutreachLimit: number;
  dailyWhatsAppLimit: number;
  scoringWeights: IScoringWeights;
  allowedWorkplaceTypes: WorkplaceType[];
  approvedSources: JobSource[];
  workingHours: IWorkingHoursConfig;
  sendRecruiterOutreach: boolean;
  sendWhatsAppAlerts: boolean;
  importLinkedInAlerts: boolean;
  sendEmailAlerts: boolean;
  notificationEmail?: string;
  requireApprovalBeforeSubmit: boolean;
  lastAutonomousRunAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const AutomationSettingsSchema = new Schema<IAutomationSettingsDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    enabled: { type: Boolean, default: false, index: true },
    discoveryFrequencyHours: { type: Number, default: 1 },
    autoApplyThreshold: { type: Number, default: 75 },
    quotaDay: String,
    quotaAttempts: { type: [String], default: undefined, select: false },
    dailyApplicationLimit: { type: Number, default: 30 },
    dailyEmailOutreachLimit: { type: Number, default: 15 },
    dailyWhatsAppLimit: { type: Number, default: 10 },
    scoringWeights: {
      skills: { type: Number, default: 35 },
      experience: { type: Number, default: 25 },
      jobTitle: { type: Number, default: 15 },
      location: { type: Number, default: 10 },
      seniority: { type: Number, default: 10 },
      keywords: { type: Number, default: 5 },
    },
    allowedWorkplaceTypes: {
      type: [String],
      enum: ['remote', 'hybrid', 'onsite', 'any'],
      default: ['remote', 'hybrid'],
    },
    approvedSources: {
      type: [String],
      default: ['greenhouse', 'lever', 'ashby', 'workable', 'remotive', 'arbeitnow', 'jobicy', 'remoteok', 'weworkremotely', 'ycombinator', 'linkedin'],
    },
    workingHours: {
      enabled: { type: Boolean, default: false },
      startHour: { type: Number, default: 8, min: 0, max: 23 },
      endHour: { type: Number, default: 22, min: 0, max: 23 },
      timezone: { type: String, default: 'UTC' },
    },
    sendRecruiterOutreach: { type: Boolean, default: false },
    sendWhatsAppAlerts: { type: Boolean, default: false },
    importLinkedInAlerts: { type: Boolean, default: false },
    sendEmailAlerts: { type: Boolean, default: true },
    notificationEmail: { type: String },
    requireApprovalBeforeSubmit: { type: Boolean, default: false },
    lastAutonomousRunAt: { type: Date },
  },
  {
    timestamps: true,
  }
);

export const AutomationSettings =
  (models.AutomationSettings as Model<IAutomationSettingsDocument>) ||
  model<IAutomationSettingsDocument>('AutomationSettings', AutomationSettingsSchema);
