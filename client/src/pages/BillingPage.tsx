import React, { useEffect, useState } from 'react';
import { CreditCard, CheckCircle2, Zap, Shield, AlertCircle } from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import { api } from '../lib/api';

const FALLBACK_PLANS = [
  {
    id: 'free',
    name: 'Free Explorer',
    priceDisplay: '₹0',
    tagline: 'For Indian freshers exploring verified ATS jobs and building a truthful Career Twin.',
    limits: { maxDailyApplications: 5, aiCreditsPerDay: 20 },
    features: [
      'Up to 5 reviewed applications/day',
      '20 AI credits/day for ATS & Career Twin checks',
      'India-first ATS job discovery & 9-criteria scoring',
      'Resume Studio PDF & DOCX export',
    ],
  },
  {
    id: 'starter',
    name: 'Starter Candidate',
    priceDisplay: '₹499',
    tagline: 'For active job seekers running tailored resumes & Interview Studio daily.',
    limits: { maxDailyApplications: 20, aiCreditsPerDay: 100 },
    features: [
      'Up to 20 applications/day',
      '100 AI credits/day across 11 specialized agents',
      'Chrome Extension (MV3) Greenhouse & Lever autofill',
      'Interview Studio & 30/60/90-day Career Roadmap',
    ],
  },
  {
    id: 'pro',
    name: 'Pro Autonomous Hunter',
    priceDisplay: '₹1,499',
    tagline: 'Full AI Career Operating System with priority reply monitoring & outreach.',
    limits: { maxDailyApplications: 50, aiCreditsPerDay: 400 },
    highlighted: true,
    features: [
      'Up to 50 applications/day with domain rate protection',
      '400 AI credits/day',
      'Gmail OAuth reply detection & interview tracking',
      'Priority WhatsApp alerts & follow-up drafts',
    ],
  },
  {
    id: 'premium',
    name: 'Premium Career OS',
    priceDisplay: '₹3,999',
    tagline: 'Maximum daily throughput, unlimited resume versions, and priority workers.',
    limits: { maxDailyApplications: 150, aiCreditsPerDay: 1500 },
    features: [
      'Up to 150 applications/day across verified ATS boards',
      '1,500 AI credits/day',
      'Unlimited Resume Studio tailoring & comparisons',
      'Dedicated queue priority & full analytics exports',
    ],
  },
];

export const BillingPage: React.FC = () => {
  const { user, checkAuth } = useAuthStore();
  const [summary, setSummary] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>(FALLBACK_PLANS);
  const [checkoutFeedback, setCheckoutFeedback] = useState<string | null>(null);
  const [busyTier, setBusyTier] = useState<string | null>(null);

  const loadBilling = async () => {
    const [plansRes, summaryRes] = await Promise.allSettled([
      api.get('/billing/plans'),
      api.get('/billing/summary'),
    ]);
    if (plansRes.status === 'fulfilled' && Array.isArray(plansRes.value.data?.plans)) {
      setPlans(plansRes.value.data.plans);
    }
    if (summaryRes.status === 'fulfilled') {
      setSummary(summaryRes.value.data);
    }
  };

  useEffect(() => {
    loadBilling();
  }, []);

  const currentTier = (summary?.currentTier || user?.subscriptionTier || 'free').toLowerCase();
  const usage = summary?.usage;
  const razorpayConfigured = Boolean(summary?.razorpay?.configured);

  const loadRazorpayScript = (): Promise<boolean> => {
    if (typeof window === 'undefined') return Promise.resolve(false);
    if ((window as any).Razorpay) return Promise.resolve(true);
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  const handlePlanSelect = async (tier: string) => {
    setBusyTier(tier);
    setCheckoutFeedback(null);
    try {
      const res = await api.post('/billing/checkout', { tier });
      if (res.data?.activated) {
        await checkAuth();
        setCheckoutFeedback(`Switched to ${tier.toUpperCase()} plan cleanly.`);
        await loadBilling();
      } else if (res.data?.paymentGatewayConfigured === false) {
        setCheckoutFeedback(
          res.data.message ||
            'Razorpay credentials are not configured; paid checkout is transparently disabled until keys are added.'
        );
      } else if (res.data?.orderId) {
        const loaded = await loadRazorpayScript();
        if (!loaded || !(window as any).Razorpay) {
          setCheckoutFeedback(
            `Razorpay checkout order created (${res.data.orderId}), but Razorpay checkout.js could not be loaded in this browser.`
          );
          return;
        }
        const rzp = new (window as any).Razorpay({
          key: res.data.keyId,
          amount: res.data.amountPaise,
          currency: res.data.currency || 'INR',
          order_id: res.data.orderId,
          name: 'Hirvanta AI',
          description: `${tier.toUpperCase()} Subscription`,
          prefill: {
            name: user?.fullName || '',
            email: user?.email || '',
          },
          handler: async () => {
            setCheckoutFeedback(
              `Payment received for ${tier.toUpperCase()} plan (Order ${res.data.orderId}). Refreshing subscription status...`
            );
            await checkAuth();
            await loadBilling();
          },
        });
        rzp.on('payment.failed', (resp: any) => {
          setCheckoutFeedback(resp?.error?.description || 'Razorpay payment failed or was cancelled.');
        });
        rzp.open();
      }
    } catch (err: any) {
      setCheckoutFeedback(err?.response?.data?.message || 'Unable to process plan request.');
    } finally {
      setBusyTier(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Quotas & AI Credits Header */}
      <div className="surface-panel bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-lg font-bold text-adaptive text-white flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-blue-400" />
              India Billing, Plans &amp; AI Usage Credits
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-blue-600/20 text-blue-400 border border-blue-500/30">
              Active: {currentTier}
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                razorpayConfigured
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
              }`}
            >
              Razorpay: {razorpayConfigured ? 'Configured' : 'Keys Not Configured'}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Real-time daily application caps, AI agent token credits, and transparent INR billing plans.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-center">
          <div className="px-4 py-2.5 rounded-xl surface-subpanel bg-slate-950 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase font-semibold">Apps Today</div>
            <div className="text-base font-bold text-adaptive text-white mt-0.5">
              {usage?.applicationsToday ?? 0} / {usage?.dailyApplicationLimit ?? summary?.plan?.limits?.maxDailyApplications ?? 5}
            </div>
          </div>
          <div className="px-4 py-2.5 rounded-xl surface-subpanel bg-slate-950 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase font-semibold">AI Credits Used</div>
            <div className="text-base font-bold text-blue-400 mt-0.5">
              {usage?.aiCreditsUsedToday ?? 0} / {usage?.aiCreditsPerDay ?? summary?.plan?.limits?.aiCreditsPerDay ?? 20}
            </div>
          </div>
          <div className="px-4 py-2.5 rounded-xl surface-subpanel bg-slate-950 border border-slate-800 col-span-2 sm:col-span-1">
            <div className="text-[10px] text-slate-400 uppercase font-semibold">AI Credits Left</div>
            <div className="text-base font-bold text-emerald-400 mt-0.5">
              {usage?.aiCreditsRemaining ?? 20}
            </div>
          </div>
        </div>
      </div>

      {checkoutFeedback && (
        <div className="alert surface-panel bg-slate-900 border border-blue-500/30 text-adaptive text-slate-200 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-blue-400 shrink-0" />
          <span>{checkoutFeedback}</span>
        </div>
      )}

      {/* Plans Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        {plans.map((plan) => {
          const isCurrent = currentTier === plan.id;
          return (
            <div
              key={plan.id}
              className={`rounded-2xl p-6 border flex flex-col justify-between transition-all ${
                plan.highlighted || plan.id === 'pro'
                  ? 'bg-gradient-to-b from-blue-50 to-white border-blue-300 shadow-lg shadow-blue-900/10 dark:from-blue-950/40 dark:to-slate-900 dark:border-blue-500/40'
                  : 'surface-panel bg-slate-900 border-slate-800'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h3 className="font-bold text-base text-adaptive text-white">{plan.name}</h3>
                  {plan.id === 'pro' && (
                    <span className="px-2 py-0.5 rounded-md bg-blue-600 text-white text-[10px] font-bold flex items-center gap-1">
                      <Zap className="w-3 h-3" /> Popular
                    </span>
                  )}
                </div>

                <div className="flex items-baseline gap-1 mt-2">
                  <span className="text-3xl font-bold text-adaptive text-white">{plan.priceDisplay}</span>
                  <span className="text-xs text-slate-400">/ month</span>
                </div>
                <p className="text-xs text-slate-400 mt-2">{plan.tagline}</p>

                <ul className="space-y-2.5 mt-5 pt-4 border-t border-slate-800">
                  {(plan.features || []).map((feat: string, i: number) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-adaptive text-slate-300">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  disabled={isCurrent || busyTier === plan.id}
                  onClick={() => handlePlanSelect(plan.id)}
                  className={`w-full py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    isCurrent
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 cursor-default'
                      : 'bg-blue-600 hover:bg-blue-500 text-white'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" />
                  {isCurrent
                    ? 'Current Active Plan'
                    : busyTier === plan.id
                    ? 'Checking...'
                    : plan.id === 'free'
                    ? 'Activate Free Plan'
                    : razorpayConfigured
                    ? `Upgrade via Razorpay (${plan.priceDisplay})`
                    : `Preview Upgrade (${plan.priceDisplay})`}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
