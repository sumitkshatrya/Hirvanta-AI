import { Response } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/auth';
import { CandidateProfile } from '../models/CandidateProfile';
import { Company } from '../models/Company';
import { RecruiterContact } from '../models/RecruiterContact';
import { StartupIntelligenceService } from '../services/StartupIntelligenceService';
import { toCompanySlug } from '../utils/companyLinks';

const startupService = new StartupIntelligenceService();

const SaveContactSchema = z.object({
  email: z.string().email().optional(),
  role: z.string().max(120).optional(),
  notes: z.string().max(500).optional(),
});

export class StartupsController {
  public static async listStartups(req: AuthenticatedRequest, res: Response): Promise<void> {
    const result = await startupService.listStartupsWithVacancies(req.query as Record<string, any>);
    res.json({
      success: true,
      ...result,
    });
  }

  public static async discoverStartups(req: AuthenticatedRequest, res: Response): Promise<void> {
    const profile = req.userId
      ? await CandidateProfile.findOne({ userId: req.userId })
          .select('currentLocation preferences')
          .lean()
          .catch(() => null)
      : null;

    const searchPrefs = {
      keywords: profile?.preferences?.desiredJobTitles?.[0],
      location: profile?.preferences?.desiredCountries?.[0] || profile?.currentLocation,
    };

    const result = await startupService.discoverAndEnrichStartups(searchPrefs);
    res.json({
      success: true,
      message: `Startup discovery finished. Found ${result.totalDiscovered} listings (${result.totalNew} new) and enriched ${result.enrichedCount} startup website(s).`,
      ...result,
    });
  }

  public static async enrichStartup(req: AuthenticatedRequest, res: Response): Promise<void> {
    const slug = toCompanySlug(req.params.slug);
    if (!slug) {
      res.status(400).json({ success: false, message: 'Invalid startup slug' });
      return;
    }

    const startup = await startupService.enrichStartupBySlug(slug);
    if (!startup) {
      res.status(404).json({ success: false, message: 'Startup not found or has no active records' });
      return;
    }

    res.json({
      success: true,
      message: `Enriched ${startup.name} from live public sources.`,
      startup,
    });
  }

  public static async saveStartupContact(req: AuthenticatedRequest, res: Response): Promise<void> {
    const slug = toCompanySlug(req.params.slug);
    if (!slug) {
      res.status(400).json({ success: false, message: 'Invalid startup slug' });
      return;
    }

    const body = SaveContactSchema.parse(req.body || {});
    const company = await Company.findOne({ slug }).lean();
    const email = (body.email || company?.contactEmail || '').toLowerCase().trim();

    if (!email) {
      res.status(400).json({
        success: false,
        message: 'No verified public email available for this startup yet. Try enriching contacts first.',
      });
      return;
    }

    const companyName = company?.name || slug;
    const contact = await RecruiterContact.findOneAndUpdate(
      { userId: req.userId, email },
      {
        $set: {
          userId: req.userId,
          organizationId: req.organizationId,
          name: `${companyName} Hiring Team`,
          company: companyName,
          role: body.role || 'Founder / Startup Hiring Contact',
          publicProfileUrl: company?.linkedinUrl || company?.website || company?.careerPageUrl,
          email,
          source: 'startup_radar',
          verificationStatus: 'verified',
          optOut: false,
          notes:
            body.notes ||
            [
              company?.website ? `Website: ${company.website}` : '',
              company?.contactPhone ? `Phone: ${company.contactPhone}` : '',
            ]
              .filter(Boolean)
              .join(' | '),
        },
      },
      { upsert: true, new: true }
    );

    res.json({
      success: true,
      message: `Saved ${email} (${companyName}) to Recruiter Hub.`,
      contact,
    });
  }
}

