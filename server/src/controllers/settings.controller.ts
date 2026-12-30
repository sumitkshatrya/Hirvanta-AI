import { Response } from 'express';
import axios from 'axios';
import { AuthenticatedRequest } from '../middleware/auth';
import { AutomationSettings } from '../models/AutomationSettings';
import { EmailAccount } from '../models/EmailAccount';
import { WhatsAppAccount } from '../models/WhatsAppAccount';
import { ConnectorConfiguration } from '../models/ConnectorConfiguration';
import { checkGmail, checkWhatsApp } from '../services/IntegrationHealth';
import { Job } from '../models/Job';
import { User } from '../models/User';
import { QueueService } from '../services/QueueService';
import { resolvePlanForTier } from '../services/BillingService';
import { config } from '../config';
import { AutomationSettingsSchema, type JobSource } from '@hirvanta/shared';

interface ConnectorDefinition {
  id: JobSource;
  name: string;
  category: string;
  mode: string;
  requiresPartnerCredentials?: boolean;
  manualHandoffOnly?: boolean;
  publicEndpoint?: string;
  hasSubmissionKey?: () => boolean;
}

const CONNECTOR_CATALOG: ConnectorDefinition[] = [
  {
    id: 'greenhouse',
    name: 'Greenhouse Job Board API',
    category: 'ATS & Official Boards',
    mode: 'Public API',
    publicEndpoint: 'https://boards-api.greenhouse.io/v1/boards/cloudflare/jobs',
    hasSubmissionKey: () => Boolean(process.env.GREENHOUSE_JOB_BOARD_API_KEY),
  },
  {
    id: 'lever',
    name: 'Lever Postings API',
    category: 'ATS & Official Boards',
    mode: 'Public API',
    publicEndpoint: 'https://api.lever.co/v0/postings/atlassian?mode=json',
    hasSubmissionKey: () => Boolean(process.env.LEVER_POSTINGS_API_KEY),
  },
  {
    id: 'ashby',
    name: 'Ashby Public Job Postings',
    category: 'ATS & Official Boards',
    mode: 'Public API',
    publicEndpoint: 'https://api.ashbyhq.com/posting-api/job-board/posthog',
  },
  {
    id: 'workable',
    name: 'Workable Public Listings',
    category: 'ATS & Official Boards',
    mode: 'Public API',
  },
  {
    id: 'remotive',
    name: 'Remotive Remote API',
    category: 'Global Remote',
    mode: 'Public API',
    publicEndpoint: 'https://remotive.com/api/remote-jobs?limit=1',
  },
  {
    id: 'arbeitnow',
    name: 'Arbeitnow Tech API',
    category: 'Global Tech',
    mode: 'Public API',
    publicEndpoint: 'https://www.arbeitnow.com/api/job-board-api',
  },
  {
    id: 'jobicy',
    name: 'Jobicy Remote API',
    category: 'Global Remote',
    mode: 'Public API',
    publicEndpoint: 'https://jobicy.com/api/v2/remote-jobs?count=1',
  },
  {
    id: 'remoteok',
    name: 'RemoteOK Public API',
    category: 'Global Remote',
    mode: 'Public API',
    publicEndpoint: 'https://remoteok.com/api',
  },
  {
    id: 'weworkremotely',
    name: 'WeWorkRemotely RSS',
    category: 'Global Remote',
    mode: 'Official RSS',
    publicEndpoint: 'https://weworkremotely.com/categories/remote-full-stack-programming-jobs.rss',
  },
  {
    id: 'ycombinator',
    name: 'HN / YC Hiring Feed',
    category: 'Startups',
    mode: 'Algolia API',
    publicEndpoint: 'https://hn.algolia.com/api/v1/search_by_date?tags=ask_hn&query=Who+is+hiring&hitsPerPage=1',
  },
  {
    id: 'career_page',
    name: 'Public Company Career Pages',
    category: 'Direct Employers',
    mode: 'JSON-LD Public Feed',
  },
  {
    id: 'wellfound',
    name: 'Wellfound Public Feed',
    category: 'Startups',
    mode: 'Public Feed (Best-Effort)',
  },
  {
    id: 'internshala',
    name: 'Internshala Public Feed',
    category: 'Internships',
    mode: 'Public Feed (Best-Effort)',
  },
  {
    id: 'linkedin',
    name: 'LinkedIn Jobs',
    category: 'Professional Network',
    mode: 'Manual Handoff Only',
    manualHandoffOnly: true,
  },
  {
    id: 'indeed',
    name: 'Indeed Global',
    category: 'Aggregator',
    mode: 'Requires Partner API',
    requiresPartnerCredentials: true,
  },
  {
    id: 'naukri',
    name: 'Naukri Enterprise',
    category: 'India Tech',
    mode: 'Requires Partner API',
    requiresPartnerCredentials: true,
  },
];

export class SettingsController {
  public static async getSettings(req: AuthenticatedRequest, res: Response): Promise<void> {
    let settings = await AutomationSettings.findOne({ userId: req.userId });
    if (!settings) {
      settings = await AutomationSettings.create({
        userId: req.userId,
        organizationId: req.organizationId,
        enabled: false,
        autoApplyThreshold: 75,
        dailyApplicationLimit: 30,
        dailyEmailOutreachLimit: 15,
        dailyWhatsAppLimit: 10,
      });
    }

    res.json({ success: true, settings });
  }

  public static async updateSettings(req: AuthenticatedRequest, res: Response): Promise<void> {
    const validated = AutomationSettingsSchema.parse(req.body);

    const user = await User.findById(req.userId).select('subscriptionTier').lean().catch(() => null);
    const plan = resolvePlanForTier(user?.subscriptionTier);

    const clamped = {
      ...validated,
      dailyApplicationLimit: Math.min(validated.dailyApplicationLimit, plan.limits.maxDailyApplications),
      dailyEmailOutreachLimit: Math.min(validated.dailyEmailOutreachLimit, plan.limits.maxDailyEmailOutreach),
      dailyWhatsAppLimit: Math.min(validated.dailyWhatsAppLimit, plan.limits.maxDailyWhatsApp),
      enabled: plan.limits.allowAutonomousSubmission ? validated.enabled : false,
    };

    const settings = await AutomationSettings.findOneAndUpdate(
      { userId: req.userId },
      {
        userId: req.userId,
        organizationId: req.organizationId,
        ...clamped,
      },
      { upsert: true, new: true }
    );

    res.json({
      success: true,
      message: 'Automation settings updated successfully',
      settings,
    });
  }

  public static async getIntegrationsHealth(req: AuthenticatedRequest, res: Response): Promise<void> {
    const [emailAccounts, whatsappAccount, queueHealth, jobCounts, connectorConfigs] = await Promise.all([
      EmailAccount.find({ userId: req.userId }).select(
        'provider emailAddress isActive isVerified accessTokenEncrypted refreshTokenEncrypted tokenExpiresAt lastSyncedAt'
      ),
      WhatsAppAccount.findOne({ userId: req.userId }),
      QueueService.getInstance().getBackendHealth(),
      Job.aggregate([
        {
          $group: {
            _id: '$source',
            total: { $sum: 1 },
            active: { $sum: { $cond: [{ $eq: ['$isExpired', false] }, 1, 0] } },
            lastDiscovered: { $max: '$discoveredAt' },
          },
        },
      ]),
      ConnectorConfiguration.find().lean(),
    ]);

    const sourceMap = new Map<string, { total: number; active: number; lastDiscovered?: Date }>();
    for (const row of jobCounts) {
      sourceMap.set(row._id, { total: row.total, active: row.active, lastDiscovered: row.lastDiscovered });
    }

    const configMap = new Map<string, any>();
    for (const cfg of connectorConfigs) {
      configMap.set(cfg.source, cfg);
    }

    const gmailAccount = emailAccounts.find((a) => a.provider === 'gmail' && a.isActive && a.isVerified);
    const smtpAccount = emailAccounts.find((a) => a.provider === 'smtp' && a.isActive && a.isVerified);
    const [gmailHealth, metaHealth] = await Promise.all([checkGmail(gmailAccount), checkWhatsApp(whatsappAccount)]);
    const envSmtpConfigured = Boolean(config.email.smtpUser && config.email.smtpPass);
    const envWhatsappConfigured = Boolean(config.whatsapp.accessToken && config.whatsapp.phoneNumberId);
    const aiConfigured =
      (config.ai.provider === 'gemini' && Boolean(config.ai.geminiApiKey)) ||
      (config.ai.provider === 'openai' && Boolean(config.openai.apiKey));

    const connectors = CONNECTOR_CATALOG.map((def) => {
      const stats = sourceMap.get(def.id);
      const cfg = configMap.get(def.id);
      const hasApiKey = Boolean(cfg?.apiKeyEncrypted || def.hasSubmissionKey?.());
      const hasCareerUrls =
        def.id === 'career_page'
          ? Array.isArray(cfg?.settings?.careerUrls) && cfg.settings.careerUrls.length > 0
          : true;

      let configured = false;
      let status = 'requires_credentials';

      if (def.requiresPartnerCredentials) {
        configured = Boolean(cfg?.apiKeyEncrypted && cfg?.isEnabled);
        status = configured
          ? cfg?.lastSyncStatus === 'failed'
            ? 'error'
            : stats && stats.total > 0
            ? 'connected'
            : 'ready'
          : 'requires_credentials';
      } else if (def.manualHandoffOnly) {
        configured = false;
        status = 'manual_handoff_only';
      } else if (cfg?.isEnabled === false) {
        configured = false;
        status = 'disabled';
      } else {
        configured = hasCareerUrls;
        if (!configured) {
          status = 'unconfigured';
        } else if (cfg?.lastSyncStatus === 'failed') {
          status = 'error';
        } else if (cfg?.lastSyncStatus === 'partial' && (!stats || stats.total === 0)) {
          status = 'degraded';
        } else if (stats && stats.total > 0 && cfg?.lastSyncStatus === 'success') {
          status = 'connected';
        } else if (stats && stats.total > 0) {
          status = 'connected';
        } else {
          status = 'unverified';
        }
      }

      return {
        id: def.id,
        name: def.name,
        category: def.category,
        mode: def.mode,
        configured,
        isEnabled: cfg ? cfg.isEnabled : !def.requiresPartnerCredentials && !def.manualHandoffOnly,
        apiSubmissionConfigured: hasApiKey,
        activeJobs: stats?.active || 0,
        totalJobs: stats?.total || 0,
        lastSyncAt: cfg?.lastSyncAt || stats?.lastDiscovered || null,
        lastSyncStatus: cfg?.lastSyncStatus || 'idle',
        errorMessage: cfg?.errorMessage || null,
        status,
      };
    });

    res.json({
      success: true,
      services: {
        gmailOAuth: {
          configured: Boolean(config.google.clientId && config.google.clientSecret),
          ...gmailHealth,
          email: gmailAccount?.emailAddress || null,
          lastSyncedAt: gmailAccount?.lastSyncedAt || null,
        },
        smtp: {
          configured: envSmtpConfigured || Boolean(smtpAccount),
          connected: Boolean(smtpAccount?.isVerified),
          envConfiguredOnly: envSmtpConfigured && !smtpAccount,
          email: smtpAccount?.emailAddress || null,
        },
        whatsapp: {
          configured: envWhatsappConfigured || Boolean(whatsappAccount),
          ...metaHealth,
          phoneNumberId: whatsappAccount?.phoneNumberId || null,
          businessPhoneNumber: whatsappAccount?.businessPhoneNumber || null,
        },
        aiEngine: {
          provider: config.ai.provider,
          model: config.ai.provider === 'gemini' ? config.ai.geminiModel : config.openai.model,
          connected: aiConfigured,
          fallbackConfigured: Boolean(config.openai.apiKey && config.ai.geminiApiKey),
        },
        queueBackend: queueHealth,
      },
      connectors,
    });
  }

  public static async checkConnectorsHealth(req: AuthenticatedRequest, res: Response): Promise<void> {
    const requestedId = typeof req.body?.connectorId === 'string' ? req.body.connectorId : undefined;
    const targets = CONNECTOR_CATALOG.filter(
      (c) => c.publicEndpoint && (!requestedId || c.id === requestedId)
    );

    const results: Array<{ id: string; reachable: boolean; httpStatus?: number; error?: string }> = [];

    await Promise.all(
      targets.map(async (conn) => {
        try {
          const response = await axios.get(conn.publicEndpoint!, {
            timeout: 8000,
            validateStatus: () => true,
            headers: { 'User-Agent': 'HirvantaAI-HealthCheck/2.0' },
          });
          const reachable = response.status >= 200 && response.status < 400;
          await ConnectorConfiguration.findOneAndUpdate(
            { source: conn.id },
            {
              $setOnInsert: {
                source: conn.id,
                displayName: conn.name,
                isEnabled: true,
              },
              $set: {
                lastSyncAt: new Date(),
                lastSyncStatus: reachable ? 'success' : 'failed',
                errorMessage: reachable ? undefined : `HTTP ${response.status}`,
              },
            },
            { upsert: true }
          );
          results.push({ id: conn.id, reachable, httpStatus: response.status });
        } catch (err: any) {
          await ConnectorConfiguration.findOneAndUpdate(
            { source: conn.id },
            {
              $setOnInsert: {
                source: conn.id,
                displayName: conn.name,
                isEnabled: true,
              },
              $set: {
                lastSyncAt: new Date(),
                lastSyncStatus: 'failed',
                errorMessage: err.message,
              },
            },
            { upsert: true }
          );
          results.push({ id: conn.id, reachable: false, error: err.message });
        }
      })
    );

    res.json({ success: true, checked: results.length, results });
  }
}
