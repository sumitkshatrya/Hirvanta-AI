import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface IOrganizationDocument extends Document {
  name: string;
  slug: string;
  ownerId: Types.ObjectId;
  subscriptionTier: string;
  maxSeats: number;
  settings?: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
}

const OrganizationSchema = new Schema<IOrganizationDocument>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    subscriptionTier: { type: String, default: 'enterprise' },
    maxSeats: { type: Number, default: 5 },
    settings: { type: Schema.Types.Mixed, default: {} },
  },
  {
    timestamps: true,
  }
);

export const Organization =
  (models.Organization as Model<IOrganizationDocument>) ||
  model<IOrganizationDocument>('Organization', OrganizationSchema);
