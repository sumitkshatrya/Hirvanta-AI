import { Schema, model, models, Model, Document } from 'mongoose';
import { JobSource, JOB_SOURCES } from '@hirvanta/shared';

export type SourceHealthStatus = 'healthy' | 'degraded' | 'down' | 'requires_credentials' | 'disabled';

export interface IJobSourceHealthDocument extends Document {
  source: JobSource;
  status: SourceHealthStatus;
  consecutiveFailures: number;
  avgLatencyMs: number;
  lastLatencyMs?: number;
  lastAttemptAt?: Date;
  nextRetryAt?: Date;
  nextPage?: number;
  lastOutcome?: string;
  lastSuccessAt?: Date;
  lastFailureAt?: Date;
  lastError?: string;
  lastDiscoveredCount: number;
  lastInsertedCount: number;
  totalChecks: number;
  successfulChecks: number;
  uptimePercent: number;
  createdAt: Date;
  updatedAt: Date;
}

const JobSourceHealthSchema = new Schema<IJobSourceHealthDocument>(
  {
    source: { type: String, enum: JOB_SOURCES, required: true, unique: true },
    status: {
      type: String,
      enum: ['healthy', 'degraded', 'down', 'requires_credentials', 'disabled'],
      default: 'healthy',
      index: true,
    },
    consecutiveFailures: { type: Number, default: 0 },
    avgLatencyMs: { type: Number, default: 0 },
    lastLatencyMs: { type: Number },
    lastAttemptAt: Date,
    nextRetryAt: Date,
    nextPage: { type: Number, min: 1 },
    lastOutcome: { type: String, enum: ['success', 'partial', 'failed'] },
    lastSuccessAt: { type: Date },
    lastFailureAt: { type: Date },
    lastError: { type: String },
    lastDiscoveredCount: { type: Number, default: 0 },
    lastInsertedCount: { type: Number, default: 0 },
    totalChecks: { type: Number, default: 0 },
    successfulChecks: { type: Number, default: 0 },
    uptimePercent: { type: Number, default: 100 },
  },
  { timestamps: true }
);

export const JobSourceHealth =
  (models.JobSourceHealth as Model<IJobSourceHealthDocument>) ||
  model<IJobSourceHealthDocument>('JobSourceHealth', JobSourceHealthSchema);
