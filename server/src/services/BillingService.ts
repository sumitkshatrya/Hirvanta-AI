import crypto from 'crypto';
import axios from 'axios';
import {
  AgentExecutionState,
  Application,
  AutomationSettings,
  Subscription,
  UsageEvent,
  User,
} from '../models';
import { MemoryCache } from '../utils/cache';

export interface PlanDefinition {
  id: 'free' | 'starter' | 'pro' | 'premium';
  name: string;
  priceInrMonthly: number;
  priceDisplay: string;
  tagline: string;
  limits: {
    maxDailyApplications: number;
    maxDailyEmailOutreach: number;
    maxDailyWhatsApp: number;
    aiCreditsPerDay: number;
    allowVectorSearch: boolean;
    allowAutonomousSubmission: boolean;
  };
  features: string[];
}

export const PLAN_CATALOG: Record<'free' | 'starter' | 'pro' | 'premium', PlanDefinition> = {
  free: {
    id: 'free',
    name: 'Free Explorer',
    priceInrMonthly: 0,
    priceDisplay: '₹0',
    tagline: 'For Indian freshers exploring verified ATS jobs and building a truthful Career Twin.',
    limits: {
      maxDailyApplications: 5,
      maxDailyEmailOutreach: 3,
      maxDailyWhatsApp: 0,
      aiCreditsPerDay: 20,
      allowVectorSearch: true,
      allowAutonomousSubmission: false,
    },
    features: [
      'Up to 5 reviewed applications/day',
      '20 AI credits/day for ATS & Career Twin checks',
      'India-first ATS job discovery & 9-criteria scoring',
      'Resume Studio PDF & DOCX export',
    ],
  },
  starter: {
    id: 'starter',
    name: 'Starter Candidate',
    priceInrMonthly: 499,
    priceDisplay: '₹499',
    tagline: 'For active job seekers running tailored resumes & Interview Studio daily.',
    limits: {
      maxDailyApplications: 20,
      maxDailyEmailOutreach: 15,
      maxDailyWhatsApp: 5,
      aiCreditsPerDay: 100,
      allowVectorSearch: true,
      allowAutonomousSubmission: true,
    },
    features: [
      'Up to 20 applications/day',
      '100 AI credits/day across 11 specialized agents',
      'Chrome Extension (MV3) Greenhouse & Lever autofill',
      'Interview Studio & 30/60/90-day Career Roadmap',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro Autonomous Hunter',
    priceInrMonthly: 1499,
    priceDisplay: '₹1,499',
    tagline: 'Full AI Career Operating System with priority reply monitoring & outreach.',
    limits: {
      maxDailyApplications: 50,
      maxDailyEmailOutreach: 30,
      maxDailyWhatsApp: 15,
      aiCreditsPerDay: 400,
      allowVectorSearch: true,
      allowAutonomousSubmission: true,
    },
    features: [
      'Up to 50 applications/day with domain rate protection',
      '400 AI credits/day',
      'Gmail OAuth reply detection & interview tracking',
      'Priority WhatsApp alerts & follow-up drafts',
    ],
  },
  premium: {
    id: 'premium',
    name: 'Premium Career OS',
    priceInrMonthly: 3999,
    priceDisplay: '₹3,999',
    tagline: 'Maximum daily throughput, unlimited resume versions, and priority workers.',
    limits: {
      maxDailyApplications: 150,
      maxDailyEmailOutreach: 75,
      maxDailyWhatsApp: 40,
      aiCreditsPerDay: 1500,
      allowVectorSearch: true,
      allowAutonomousSubmission: true,
    },
    features: [
      'Up to 150 applications/day across verified ATS boards',
      '1,500 AI credits/day',
      'Unlimited Resume Studio tailoring & comparisons',
      'Dedicated queue priority & full analytics exports',
    ],
  },
};

export function resolvePlanForTier(tier?: string | null): PlanDefinition {
  const key = (tier || 'free').toLowerCase();
  if (key === 'enterprise' || key === 'custom') {
    return PLAN_CATALOG.premium;
  }
  return PLAN_CATALOG[key as keyof typeof PLAN_CATALOG] || PLAN_CATALOG.free;
}

export class BillingService {
  private static instance: BillingService;

  private constructor() {}

  public static getInstance(): BillingService {
    if (!BillingService.instance) {
      BillingService.instance = new BillingService();
    }
    return BillingService.instance;
  }

  public getPlans(): PlanDefinition[] {
    const cached = MemoryCache.get<PlanDefinition[]>('billing:plans');
    if (cached) return cached;
    const plans = Object.values(PLAN_CATALOG);
    MemoryCache.set('billing:plans', plans, 60000);
    return plans;
  }

  public isRazorpayConfigured(): boolean {
    return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
  }

  public async getBillingSummary(userId: string) {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const [user, subscription, settings, appsToday, agentRunsToday, usageEventsToday] = await Promise.all([
      User.findById(userId).select('subscriptionTier email fullName'),
      Subscription.findOne({ userId, status: { $in: ['active', 'trialing'] } }).sort({ createdAt: -1 }),
      AutomationSettings.findOne({ userId }).lean(),
      Application.countDocuments({
        userId,
        $or: [
          { 'submissionResult.submittedAt': { $gte: startOfDay } },
          { lastAttemptAt: { $gte: startOfDay } },
          { createdAt: { $gte: startOfDay } },
        ],
        status: { $in: ['applied', 'submitting', 'under_review', 'interview', 'offer', 'rejected'] },
      }),
      AgentExecutionState.find({
        userId,
        createdAt: { $gte: startOfDay },
        status: { $in: ['completed', 'running'] },
      })
        .select('costCreditsUsed')
        .lean(),
      UsageEvent.countDocuments({ userId, createdAt: { $gte: startOfDay } }),
    ]);

    const plan = resolvePlanForTier(subscription?.tier || user?.subscriptionTier);
    const aiCreditsUsedToday = agentRunsToday.reduce((sum, r) => sum + (r.costCreditsUsed || 0), 0);

    return {
      currentTier: plan.id,
      plan,
      subscription,
      razorpay: {
        configured: this.isRazorpayConfigured(),
        currency: 'INR',
        mode: this.isRazorpayConfigured() ? 'live_or_test_configured' : 'unconfigured',
      },
      usage: {
        applicationsToday: appsToday,
        dailyApplicationLimit: Math.min(
          settings?.dailyApplicationLimit || plan.limits.maxDailyApplications,
          plan.limits.maxDailyApplications
        ),
        aiCreditsUsedToday,
        aiCreditsPerDay: plan.limits.aiCreditsPerDay,
        aiCreditsRemaining: Math.max(0, plan.limits.aiCreditsPerDay - aiCreditsUsedToday),
        usageEventsToday,
      },
    };
  }

  public async initiateCheckout(userId: string, targetTier: 'free' | 'starter' | 'pro' | 'premium') {
    const plan = PLAN_CATALOG[targetTier];
    if (!plan) {
      throw Object.assign(new Error(`Invalid billing plan: ${targetTier}`), { statusCode: 400 });
    }

    if (targetTier === 'free') {
      await User.updateOne({ _id: userId }, { $set: { subscriptionTier: 'free' } });
      const sub = await Subscription.findOneAndUpdate(
        { userId },
        {
          $set: {
            tier: 'free',
            status: 'active',
            limits: plan.limits,
          },
        },
        { upsert: true, new: true }
      );
      await AutomationSettings.updateOne(
        { userId },
        { $set: { dailyApplicationLimit: plan.limits.maxDailyApplications } }
      );
      return {
        activated: true,
        requiresPayment: false,
        tier: 'free',
        subscription: sub,
      };
    }

    if (!this.isRazorpayConfigured()) {
      return {
        activated: false,
        requiresPayment: true,
        paymentGatewayConfigured: false,
        gateway: 'razorpay',
        amountInr: plan.priceInrMonthly,
        message:
          'Razorpay credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured. No real payment or silent tier upgrade was fabricated.',
      };
    }

    const keyId = process.env.RAZORPAY_KEY_ID!;
    const keySecret = process.env.RAZORPAY_KEY_SECRET!;
    const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

    const orderResp = await axios.post(
      'https://api.razorpay.com/v1/orders',
      {
        amount: plan.priceInrMonthly * 100,
        currency: 'INR',
        receipt: `hirvanta_${userId.slice(-6)}_${Date.now()}`,
        notes: { userId, tier: targetTier },
      },
      {
        headers: { Authorization: `Basic ${authHeader}` },
        timeout: 10000,
      }
    );

    return {
      activated: false,
      requiresPayment: true,
      paymentGatewayConfigured: true,
      gateway: 'razorpay',
      orderId: orderResp.data.id,
      amountPaise: orderResp.data.amount,
      currency: 'INR',
      keyId,
    };
  }

  public verifyRazorpayWebhookSignature(
    rawBody: string,
    signatureHeader: string,
    webhookSecret: string
  ): boolean {
    if (!rawBody || !signatureHeader || !webhookSecret) return false;
    const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signatureHeader.trim(), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
}
