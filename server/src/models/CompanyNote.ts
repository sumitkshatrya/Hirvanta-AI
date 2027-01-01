import { Schema, model, models, Model, Document, Types } from 'mongoose';

export interface ICompanyNoteDocument extends Document {
  companyId: Types.ObjectId;
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  content: string;
  createdAt: Date;
  updatedAt: Date;
}

const CompanyNoteSchema = new Schema<ICompanyNoteDocument>(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    content: { type: String, default: '', maxlength: 4000 },
  },
  { timestamps: true }
);

CompanyNoteSchema.index({ companyId: 1, userId: 1 }, { unique: true });

export const CompanyNote: Model<ICompanyNoteDocument> =
  (models.CompanyNote as Model<ICompanyNoteDocument>) ||
  model<ICompanyNoteDocument>('CompanyNote', CompanyNoteSchema);
