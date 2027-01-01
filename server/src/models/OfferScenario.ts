import { Schema, model, models, Model, Document, Types } from 'mongoose';

export type CompensationUnit = 'annual' | 'lpa' | 'monthly';

export interface IOfferScenarioDocument extends Document {
  userId: Types.ObjectId;
  organizationId?: Types.ObjectId;
  applicationId?: Types.ObjectId;
  companyName: string;
  roleTitle: string;
  currency: string;
  fixedAmount: number;
  fixedUnit: CompensationUnit;
  variablePay: number;
  variableUnit: CompensationUnit;
  employerContributions: number;
  employerContributionsUnit: CompensationUnit;
  oneTimeBonus: number;
  oneTimeBonusUnit: CompensationUnit;
  equityTotal: number;
  equityVestingYears: number;
  reportedCtc?: number;
  reportedCtcUnit?: CompensationUnit;
  componentsIncludedInCtc: boolean;
  targetAnnualFixed?: number;
  marketEstimate?: {
    minAnnual?: number;
    maxAnnual?: number;
    sourceName: string;
    asOfDate: string;
    geography: string;
    role: string;
  };
  counterofferDraft?: string;
  draftLanguage?: 'en' | 'hinglish';
  createdAt: Date;
  updatedAt: Date;
}

const OfferScenarioSchema = new Schema<IOfferScenarioDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', index: true },
    applicationId: { type: Schema.Types.ObjectId, ref: 'Application' },
    companyName: { type: String, required: true, trim: true, maxlength: 150 },
    roleTitle: { type: String, required: true, trim: true, maxlength: 150 },
    currency: { type: String, default: 'INR', uppercase: true, trim: true },
    fixedAmount: { type: Number, required: true, min: 0 },
    fixedUnit: { type: String, enum: ['annual', 'lpa', 'monthly'], default: 'lpa' },
    variablePay: { type: Number, default: 0, min: 0 },
    variableUnit: { type: String, enum: ['annual', 'lpa', 'monthly'], default: 'lpa' },
    employerContributions: { type: Number, default: 0, min: 0 },
    employerContributionsUnit: { type: String, enum: ['annual', 'lpa', 'monthly'], default: 'annual' },
    oneTimeBonus: { type: Number, default: 0, min: 0 },
    oneTimeBonusUnit: { type: String, enum: ['annual', 'lpa', 'monthly'], default: 'lpa' },
    equityTotal: { type: Number, default: 0, min: 0 },
    equityVestingYears: { type: Number, default: 4, min: 1 },
    reportedCtc: { type: Number, min: 0 },
    reportedCtcUnit: { type: String, enum: ['annual', 'lpa', 'monthly'], default: 'lpa' },
    componentsIncludedInCtc: { type: Boolean, default: true },
    targetAnnualFixed: { type: Number, min: 0 },
    marketEstimate: { type: Schema.Types.Mixed },
    counterofferDraft: { type: String },
    draftLanguage: { type: String, enum: ['en', 'hinglish'], default: 'en' },
  },
  { timestamps: true }
);

OfferScenarioSchema.index({ userId: 1, createdAt: -1 });

export const OfferScenario: Model<IOfferScenarioDocument> =
  (models.OfferScenario as Model<IOfferScenarioDocument>) ||
  model<IOfferScenarioDocument>('OfferScenario', OfferScenarioSchema);
