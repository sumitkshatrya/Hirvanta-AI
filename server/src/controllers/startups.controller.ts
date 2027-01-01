import { Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/auth';
import { Company } from '../models/Company';
import { RecruiterContact } from '../models/RecruiterContact';
import { StartupIntelligenceService } from '../services/StartupIntelligenceService';
import { resolveSearch } from '../services/savedSearch';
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
    const searchPrefs = req.userId
      ? await resolveSearch(req.userId).catch(() => undefined)
      : undefined;

    const result = await startupService.discoverAndEnrichStartups(
      searchPrefs ? { keywords: searchPrefs.keywords, location: searchPrefs.location } : undefined
    );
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

  public static async getCompanyResearch(req: AuthenticatedRequest, res: Response): Promise<void> {
    const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : undefined;
    const jobId = typeof req.query.jobId === 'string' ? req.query.jobId : undefined;
    const domain = typeof req.query.domain === 'string' ? req.query.domain : undefined;
    const slug = typeof req.query.slug === 'string' ? req.query.slug : undefined;
    const forceRefresh = req.query.refresh === 'true';

    const research = await startupService.getCompanyResearch(
      { companyId, jobId, domain, slug },
      { forceRefresh }
    );

    if (!research) {
      res.status(404).json({ success: false, message: 'Company record not found for research.' });
      return;
    }

    const note = req.userId
      ? await startupService.getCandidateNote(research.companyId, req.userId)
      : '';

    res.json({
      success: true,
      research,
      privateNote: note,
    });
  }

  public static async saveCompanyNote(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      res.status(400).json({ success: false, message: 'Invalid company ID' });
      return;
    }
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const saved = await startupService.saveCandidateNote(
      req.params.companyId,
      req.userId!,
      req.organizationId,
      content
    );
    res.json({
      success: true,
      privateNote: saved.content,
      updatedAt: saved.updatedAt,
    });
  }
}

