import { Schema, model, models, Model, Document } from 'mongoose';
import { SubscriptionTier } from '@hirvanta/shared';

export interface ISubscriptionDocument extends Document {
  userId: Schema.Types.ObjectId;
  organizationId?: Schema.Types.ObjectId;
  tier: SubscriptionTier;
  status: 'active' | 'past_due' | 'canceled' | 'trialing';
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  razorpayCustomerId?: string;
  razorpaySubscriptionId?: string;
  razorpayOrderId?: string;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
  limits: {
    maxDailyApplications: number;
    maxDailyEmailOutreach: number;
    maxDailyWhatsApp: number;
    aiCreditsPerDay: number;
    allowVectorSearch: boolean;
    allowAutonomousSubmission: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

const SubscriptionSchema = new Schema<ISubscriptionDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    tier: {
      type: String,
      enum: ['free', 'starter', 'pro', 'premium', 'enterprise', 'custom'],
      default: 'free',
      required: true,
    },
    status: {
      type: String,
      enum: ['active', 'past_due', 'canceled', 'trialing'],
      default: 'active',
      index: true,
    },
    stripeCustomerId: { type: String },
    stripeSubscriptionId: { type: String },
    razorpayCustomerId: { type: String },
    razorpaySubscriptionId: { type: String },
    razorpayOrderId: { type: String },
    currentPeriodStart: { type: Date, default: Date.now },
    currentPeriodEnd: {
      type: Date,
      default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
    cancelAtPeriodEnd: { type: Boolean, default: false },
    limits: {
      maxDailyApplications: { type: Number, default: 5 },
      maxDailyEmailOutreach: { type: Number, default: 5 },
      maxDailyWhatsApp: { type: Number, default: 2 },
      aiCreditsPerDay: { type: Number, default: 20 },
      allowVectorSearch: { type: Boolean, default: true },
      allowAutonomousSubmission: { type: Boolean, default: true },
    },
  },
  {
    timestamps: true,
  }
);

SubscriptionSchema.index({ userId: 1, status: 1 });

export const Subscription =
  (models.Subscription as Model<ISubscriptionDocument>) ||
  model<ISubscriptionDocument>('Subscription', SubscriptionSchema);
