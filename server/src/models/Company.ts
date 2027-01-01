import { Schema, model, models, Model, Document } from 'mongoose';

export type AtsProviderType = 'greenhouse' | 'lever' | 'ashby' | 'workable' | 'custom' | 'none';
export type EmployerVerificationStatus = 'verified' | 'unverified' | 'flagged';

export interface ICompanyDocument extends Document {
  name: string;
  slug: string;
  domain?: string;
  website?: string;
  linkedinUrl?: string;
  careerPageUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  foundedYear?: number;
  fundingStage?: string;
  batch?: string;
  tagline?: string;
  isStartup: boolean;
  isRecentlyFounded: boolean;
  contactEnrichedAt?: Date;
  contactSources: string[];
  latestJobDiscoveredAt?: Date;
  atsProvider: AtsProviderType;
  atsBoardSlug?: string;
  headquarters?: string;
  indiaLocations: string[];
  isIndiaHiring: boolean;
  verificationStatus: EmployerVerificationStatus;
  verificationMethod?: 'ats_official' | 'domain_dns' | 'manual';
  lastCheckedAt?: Date;
  activeJobCount: number;
  researchCache?: {
    data: Record<string, any>;
    cachedAt: Date;
    expiresAt: Date;
    lastError?: string;
  };
  createdAt: Date;
  updatedAt: Date;
}

const CompanySchema = new Schema<ICompanyDocument>(
  {
    name: { type: String, required: true, trim: true, index: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    domain: { type: String, lowercase: true, trim: true },
    website: { type: String, trim: true },
    linkedinUrl: { type: String, trim: true },
    careerPageUrl: { type: String, trim: true },
    contactEmail: { type: String, lowercase: true, trim: true },
    contactPhone: { type: String, trim: true },
    foundedYear: { type: Number, index: true },
    fundingStage: { type: String, trim: true },
    batch: { type: String, trim: true },
    tagline: { type: String, trim: true },
    isStartup: { type: Boolean, default: false, index: true },
    isRecentlyFounded: { type: Boolean, default: false, index: true },
    contactEnrichedAt: { type: Date },
    contactSources: [{ type: String }],
    latestJobDiscoveredAt: { type: Date, index: true },
    atsProvider: {
      type: String,
      enum: ['greenhouse', 'lever', 'ashby', 'workable', 'custom', 'none'],
      default: 'none',
      index: true,
    },
    atsBoardSlug: { type: String, trim: true },
    headquarters: { type: String },
    indiaLocations: [{ type: String }],
    isIndiaHiring: { type: Boolean, default: false, index: true },
    verificationStatus: {
      type: String,
      enum: ['verified', 'unverified', 'flagged'],
      default: 'unverified',
      index: true,
    },
    verificationMethod: {
      type: String,
      enum: ['ats_official', 'domain_dns', 'manual'],
    },
    lastCheckedAt: { type: Date },
    activeJobCount: { type: Number, default: 0 },
    researchCache: { type: Schema.Types.Mixed },
  },
  { timestamps: true }
);

CompanySchema.index({ domain: 1 }, { sparse: true });

CompanySchema.index({ atsProvider: 1, atsBoardSlug: 1 });
CompanySchema.index({ isStartup: 1, isRecentlyFounded: 1, latestJobDiscoveredAt: -1 });

export const Company =
  (models.Company as Model<ICompanyDocument>) ||
  model<ICompanyDocument>('Company', CompanySchema);
