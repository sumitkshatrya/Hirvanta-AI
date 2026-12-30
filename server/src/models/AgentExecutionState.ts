import { Schema, model, models, Model, Document, Types } from 'mongoose';

export type AgentExecutionStatus =
  | 'pending'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'timed_out';

export interface IAgentExecutionStateDocument extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  agentType: string;
  agentName: string;
  status: AgentExecutionStatus;
  requiresHumanApproval: boolean;
  humanApproved: boolean;
  approvedAt?: Date;
  approvedByUserId?: Types.ObjectId;
  inputPayload: Record<string, any>;
  outputPayload?: Record<string, any>;
  permissionsChecked: string[];
  timeoutMs: number;
  maxRetries: number;
  attemptsMade: number;
  costCreditsUsed: number;
  maxCostCredits: number;
  durationMs?: number;
  errorMessage?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AgentExecutionStateSchema = new Schema<IAgentExecutionStateDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    agentType: { type: String, required: true, index: true },
    agentName: { type: String, required: true },
    status: {
      type: String,
      enum: ['pending', 'running', 'awaiting_approval', 'completed', 'failed', 'timed_out'],
      default: 'pending',
      index: true,
    },
    requiresHumanApproval: { type: Boolean, default: false },
    humanApproved: { type: Boolean, default: false },
    approvedAt: { type: Date },
    approvedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    inputPayload: { type: Schema.Types.Mixed, default: {} },
    outputPayload: { type: Schema.Types.Mixed },
    permissionsChecked: [{ type: String }],
    timeoutMs: { type: Number, required: true, default: 20000 },
    maxRetries: { type: Number, required: true, default: 1 },
    attemptsMade: { type: Number, default: 0 },
    costCreditsUsed: { type: Number, default: 0 },
    maxCostCredits: { type: Number, default: 10 },
    durationMs: { type: Number },
    errorMessage: { type: String },
  },
  { timestamps: true }
);

AgentExecutionStateSchema.index({ userId: 1, createdAt: -1 });
AgentExecutionStateSchema.index({ userId: 1, status: 1 });

export const AgentExecutionState =
  (models.AgentExecutionState as Model<IAgentExecutionStateDocument>) ||
  model<IAgentExecutionStateDocument>('AgentExecutionState', AgentExecutionStateSchema);
