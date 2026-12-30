import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface IMembershipDocument extends Document {
  organizationId: Types.ObjectId;
  userId: Types.ObjectId;
  role: 'owner' | 'admin' | 'member';
  invitedBy?: Types.ObjectId;
  status: 'active' | 'invited' | 'disabled';
  createdAt: Date;
  updatedAt: Date;
}

const MembershipSchema = new Schema<IMembershipDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    role: { type: String, enum: ['owner', 'admin', 'member'], default: 'member' },
    invitedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    status: { type: String, enum: ['active', 'invited', 'disabled'], default: 'active' },
  },
  {
    timestamps: true,
  }
);

MembershipSchema.index({ organizationId: 1, userId: 1 }, { unique: true });

export const Membership =
  (models.Membership as Model<IMembershipDocument>) ||
  model<IMembershipDocument>('Membership', MembershipSchema);
