import { CompensationUnit, OfferScenario } from '../models/OfferScenario';
import { logger } from '../utils/logger';

export interface CompensationInput {
  currency?: string;
  fixedAmount: number;
  fixedUnit?: CompensationUnit;
  variablePay?: number;
  variableUnit?: CompensationUnit;
  employerContributions?: number;
  employerContributionsUnit?: CompensationUnit;
  oneTimeBonus?: number;
  oneTimeBonusUnit?: CompensationUnit;
  equityTotal?: number;
  equityVestingYears?: number;
  reportedCtc?: number;
  reportedCtcUnit?: CompensationUnit;
  componentsIncludedInCtc?: boolean;
}

export interface CompensationBreakdown {
  currency: string;
  annualFixed: number;
  monthlyGrossFixed: number;
  annualVariable: number;
  annualEmployerContributions: number;
  oneTimeBonus: number;
  annualizedEquity: number;
  recurringCash: number;
  firstYearCash: number;
  ctc: number;
  doubleCountingAvoided: boolean;
}

export function normalizeToAnnual(amount: number | undefined, unit: CompensationUnit = 'annual'): number {
  const val = typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? amount : 0;
  if (unit === 'lpa') return Math.round(val * 100000);
  if (unit === 'monthly') return Math.round(val * 12);
  return Math.round(val);
}

export function computeCompensationBreakdown(input: CompensationInput): CompensationBreakdown {
  const currency = (input.currency || 'INR').toUpperCase();
  const annualFixed = normalizeToAnnual(input.fixedAmount, input.fixedUnit || 'lpa');
  const monthlyGrossFixed = Math.round(annualFixed / 12);
  const annualVariable = normalizeToAnnual(input.variablePay ?? 0, input.variableUnit || 'lpa');
  const annualEmployerContributions = normalizeToAnnual(
    input.employerContributions ?? 0,
    input.employerContributionsUnit || 'annual'
  );
  const oneTimeBonus = normalizeToAnnual(input.oneTimeBonus ?? 0, input.oneTimeBonusUnit || 'lpa');
  const vestingYears =
    typeof input.equityVestingYears === 'number' && input.equityVestingYears >= 1
      ? input.equityVestingYears
      : 4;
  const annualizedEquity =
    typeof input.equityTotal === 'number' && Number.isFinite(input.equityTotal) && input.equityTotal > 0
      ? Math.round(input.equityTotal / vestingYears)
      : 0;

  const recurringCash = annualFixed + annualVariable;
  const firstYearCash = recurringCash + oneTimeBonus;

  const reportedCtcAnnual =
    input.reportedCtc !== undefined
      ? normalizeToAnnual(input.reportedCtc, input.reportedCtcUnit || 'lpa')
      : undefined;

  const doubleCountingAvoided = Boolean(reportedCtcAnnual !== undefined && input.componentsIncludedInCtc !== false);
  const ctc = doubleCountingAvoided
    ? reportedCtcAnnual!
    : recurringCash + annualEmployerContributions + annualizedEquity;

  return {
    currency,
    annualFixed,
    monthlyGrossFixed,
    annualVariable,
    annualEmployerContributions,
    oneTimeBonus,
    annualizedEquity,
    recurringCash,
    firstYearCash,
    ctc,
    doubleCountingAvoided,
  };
}

export function formatMoney(amount: number, currency = 'INR'): string {
  if (currency === 'INR') {
    const lpa = amount / 100000;
    if (lpa >= 1) {
      return `₹${Number.isInteger(lpa) ? lpa : lpa.toFixed(2)} LPA`;
    }
    return `₹${amount.toLocaleString('en-IN')}`;
  }
  return `${currency} ${amount.toLocaleString('en-US')}`;
}

export class SalaryNegotiationService {
  public compareOfferBreakdowns(offers: Array<{ _id?: string; companyName: string; roleTitle: string } & CompensationInput>) {
    const rows = offers.map((o) => ({
      id: o._id,
      companyName: o.companyName,
      roleTitle: o.roleTitle,
      breakdown: computeCompensationBreakdown(o),
    }));
    const currencies = Array.from(new Set(rows.map((r) => r.breakdown.currency)));
    const mixedCurrencies = currencies.length > 1;

    logger.info('[SalaryNegotiation] Compared offer scenarios', {
      count: rows.length,
      currencies,
      mixedCurrencies,
      amountsRedacted: true,
    });

    return {
      offers: rows,
      currencies,
      mixedCurrencies,
      mixedCurrencyNote: mixedCurrencies
        ? 'Offers use different currencies. Totals are shown in native currencies without fabricated exchange rates.'
        : undefined,
    };
  }

  public generateCounterofferDraft(params: {
    companyName: string;
    roleTitle: string;
    currency: string;
    currentFixedAnnual: number;
    targetFixedAnnual: number;
    language: 'en' | 'hinglish';
    marketEvidence?: {
      minAnnual?: number;
      maxAnnual?: number;
      sourceName: string;
      asOfDate: string;
      geography: string;
      role: string;
    };
  }) {
    const curLabel = formatMoney(params.currentFixedAnnual, params.currency);
    const targetLabel = formatMoney(params.targetFixedAnnual, params.currency);
    const hasEvidence = Boolean(
      params.marketEvidence?.sourceName &&
        params.marketEvidence?.asOfDate &&
        params.marketEvidence?.geography &&
        params.marketEvidence?.role
    );

    const evidenceLine = hasEvidence
      ? `Based on ${params.marketEvidence!.sourceName} (${params.marketEvidence!.asOfDate}) for ${params.marketEvidence!.role} in ${params.marketEvidence!.geography}, `
      : '';

    const draft =
      params.language === 'hinglish'
        ? `Hi Hiring Team,\n\n${params.companyName} ke ${params.roleTitle} offer ke liye thank you! Main role ko lekar bahut excited hoon.\n\nAbhi ka fixed component ${curLabel} hai. ${evidenceLine}mere relevant experience aur scope ko dekhte hue, kya hum fixed compensation ko ${targetLabel} tak align kar sakte hain?\n\nPlease batayein agar hum ispar ek quick call kar sakein. Yeh ek unsent draft hai—review karke hi bhejein.`
        : `Dear ${params.companyName} Hiring Team,\n\nThank you for extending the offer for the ${params.roleTitle} position. I am excited about the team and the scope of the role.\n\nThe current fixed compensation is ${curLabel}. ${evidenceLine}given my experience and the responsibilities discussed, I would like to explore adjusting the fixed base to ${targetLabel}.\n\nI would appreciate discussing this briefly at your convenience.`;

    logger.info('[SalaryNegotiation] Generated unsent counteroffer draft', {
      company: params.companyName,
      language: params.language,
      amountsRedacted: true,
    });

    return {
      draft,
      draftStatus: 'unsent_draft' as const,
      hasMarketEvidence: hasEvidence,
    };
  }

  public async listUserOffers(userId: string) {
    const docs = await OfferScenario.find({ userId }).sort({ createdAt: -1 }).lean();
    return docs.map((d: any) => ({
      ...d,
      breakdown: computeCompensationBreakdown(d),
    }));
  }
}
