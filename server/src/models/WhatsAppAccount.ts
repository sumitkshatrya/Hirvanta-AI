import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface IWhatsAppAccountDocument extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  phoneNumberId: string;
  wabaId: string; // WhatsApp Business Account ID
  businessPhoneNumber: string;
  accessTokenEncrypted: string;
  webhookVerifyTokenEncrypted?: string;
  approvedTemplates: Array<{
    name: string;
    language: string;
    status: string;
    category: string;
  }>;
  dailyQuota: number;
  messagesSentToday: number;
  lastResetDate: string;
  isVerified: boolean;
  lastVerifiedAt?: Date;
  verificationError?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const WhatsAppAccountSchema = new Schema<IWhatsAppAccountDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    phoneNumberId: { type: String, required: true },
    wabaId: { type: String, required: true },
    businessPhoneNumber: { type: String, required: true },
    accessTokenEncrypted: { type: String, required: true },
    webhookVerifyTokenEncrypted: { type: String },
    approvedTemplates: [
      {
        name: { type: String, required: true },
        language: { type: String, default: 'en_US' },
        status: { type: String, default: 'PENDING' },
        category: { type: String, default: 'UTILITY' },
      },
    ],
    dailyQuota: { type: Number, default: 25 },
    messagesSentToday: { type: Number, default: 0 },
    lastResetDate: { type: String, default: () => new Date().toISOString().slice(0, 10) },
    isVerified: { type: Boolean, default: false },
    lastVerifiedAt: { type: Date },
    verificationError: { type: String },
    isActive: { type: Boolean, default: false },
  },
  {
    timestamps: true,
  }
);

export const WhatsAppAccount =
  (models.WhatsAppAccount as Model<IWhatsAppAccountDocument>) ||
  model<IWhatsAppAccountDocument>('WhatsAppAccount', WhatsAppAccountSchema);
