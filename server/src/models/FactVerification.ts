import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface IFactVerificationDocument extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  factId: Types.ObjectId;
  category: string;
  action: 'verified' | 'edited' | 'rejected' | 'restored';
  previousValue?: string;
  newValue: string;
  note?: string;
  verifiedByUserId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const FactVerificationSchema = new Schema<IFactVerificationDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    factId: { type: Schema.Types.ObjectId, ref: 'CandidateFact', required: true, index: true },
    category: { type: String, required: true },
    action: {
      type: String,
      enum: ['verified', 'edited', 'rejected', 'restored'],
      required: true,
    },
    previousValue: { type: String },
    newValue: { type: String, required: true },
    note: { type: String },
    verifiedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

FactVerificationSchema.index({ userId: 1, createdAt: -1 });

export const FactVerification =
  (models.FactVerification as Model<IFactVerificationDocument>) ||
  model<IFactVerificationDocument>('FactVerification', FactVerificationSchema);
