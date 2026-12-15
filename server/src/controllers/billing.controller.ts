import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/auth';
import { BillingService, PLAN_CATALOG } from '../services/BillingService';
import { Subscription, User } from '../models';

const billingService = BillingService.getInstance();

const CheckoutBodySchema = z.object({
  tier: z.enum(['free', 'starter', 'pro', 'premium']),
});

export class BillingController {
  public static async listPlans(_req: Request, res: Response): Promise<void> {
    res.json({
      success: true,
      razorpayConfigured: billingService.isRazorpayConfigured(),
      plans: billingService.getPlans(),
    });
  }

  public static async getSummary(req: AuthenticatedRequest, res: Response): Promise<void> {
    const summary = await billingService.getBillingSummary(req.userId!);
    res.json({ success: true, ...summary });
  }

  public static async checkout(req: AuthenticatedRequest, res: Response): Promise<void> {
    const { tier } = CheckoutBodySchema.parse(req.body);
    const result = await billingService.initiateCheckout(req.userId!, tier);
    res.json({ success: true, ...result });
  }

  public static async handleRazorpayWebhook(req: Request, res: Response): Promise<void> {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || '';
    const signature = (req.headers['x-razorpay-signature'] as string) || '';
    const rawBody =
      (req as any).rawBody ||
      (typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}));

    if (!webhookSecret) {
      res.status(503).json({
        success: false,
        message: 'RAZORPAY_WEBHOOK_SECRET not configured on server.',
      });
      return;
    }

    const valid = billingService.verifyRazorpayWebhookSignature(rawBody, signature, webhookSecret);
    if (!valid) {
      res.status(401).json({ success: false, message: 'Invalid Razorpay webhook signature' });
      return;
    }

    const payload = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const event = String(payload?.event || '');
    const allowedEvents = new Set([
      'payment.captured',
      'order.paid',
      'subscription.activated',
      'subscription.charged',
    ]);
    if (!allowedEvents.has(event)) {
      res.json({ success: true, received: true, ignoredEvent: event || 'unknown' });
      return;
    }

    const paymentEntity = payload?.payload?.payment?.entity;
    if (paymentEntity?.status && ['failed', 'refunded'].includes(String(paymentEntity.status))) {
      res.json({ success: true, received: true, ignoredStatus: paymentEntity.status });
      return;
    }

    const notes = paymentEntity?.notes || payload?.notes || {};
    const userId = typeof notes.userId === 'string' ? notes.userId : '';
    const tier = notes.tier as keyof typeof PLAN_CATALOG;

    if (userId && mongoose.Types.ObjectId.isValid(userId) && tier && PLAN_CATALOG[tier]) {
      const plan = PLAN_CATALOG[tier];
      const expectedAmountPaise = plan.priceInrMonthly * 100;
      if (
        typeof paymentEntity?.amount === 'number' &&
        expectedAmountPaise > 0 &&
        paymentEntity.amount < expectedAmountPaise
      ) {
        res.status(400).json({ success: false, message: 'Payment amount below selected plan price' });
        return;
      }

      await User.updateOne({ _id: userId }, { $set: { subscriptionTier: tier } });
      await Subscription.findOneAndUpdate(
        { userId },
        {
          $set: {
            tier,
            status: 'active',
            limits: plan.limits,
            razorpayOrderId: paymentEntity?.order_id,
          },
        },
        { upsert: true }
      );
    }

    res.json({ success: true, received: true });
  }
}
