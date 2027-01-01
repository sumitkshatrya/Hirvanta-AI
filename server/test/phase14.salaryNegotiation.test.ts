import { afterEach, describe, expect, it, vi } from 'vitest';
import { logger } from '../src/utils/logger';
import { computeCompensationBreakdown, SalaryNegotiationService } from '../src/services/SalaryNegotiationService';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 14 — Salary Negotiation Assistant Gate', () => {
  it('computes ₹12 LPA fixed + ₹1 lakh joining bonus as ₹1L monthly gross fixed, ₹13L first-year cash, and ₹12L recurring cash', () => {
    const b = computeCompensationBreakdown({
      currency: 'INR',
      fixedAmount: 12,
      fixedUnit: 'lpa',
      oneTimeBonus: 1,
      oneTimeBonusUnit: 'lpa',
    });

    expect(b.annualFixed).toBe(1200000);
    expect(b.monthlyGrossFixed).toBe(100000);
    expect(b.recurringCash).toBe(1200000);
    expect(b.firstYearCash).toBe(1300000);
  });

  it('handles missing variable pay, avoids double-counting overlapping CTC totals, and flags mixed currencies', () => {
    const overlap = computeCompensationBreakdown({
      currency: 'INR',
      fixedAmount: 15,
      fixedUnit: 'lpa',
      employerContributions: 72000,
      employerContributionsUnit: 'annual',
      reportedCtc: 16,
      reportedCtcUnit: 'lpa',
      componentsIncludedInCtc: true,
    });
    expect(overlap.annualVariable).toBe(0);
    expect(overlap.ctc).toBe(1600000);
    expect(overlap.doubleCountingAvoided).toBe(true);

    const svc = new SalaryNegotiationService();
    const comparison = svc.compareOfferBreakdowns([
      { companyName: 'IndiaCo', roleTitle: 'SDE-2', currency: 'INR', fixedAmount: 24, fixedUnit: 'lpa' },
      { companyName: 'USCo', roleTitle: 'Senior SWE', currency: 'USD', fixedAmount: 140000, fixedUnit: 'annual' },
    ]);
    expect(comparison.mixedCurrencies).toBe(true);
    expect(comparison.mixedCurrencyNote).toContain('without fabricated exchange rates');
  });

  it('generates unsent EN/Hinglish counteroffer drafts and redacts salary amounts in logs', () => {
    const logSpy = vi.spyOn(logger, 'info');
    const svc = new SalaryNegotiationService();

    const enDraft = svc.generateCounterofferDraft({
      companyName: 'Acme',
      roleTitle: 'Backend Engineer',
      currency: 'INR',
      currentFixedAnnual: 1200000,
      targetFixedAnnual: 1500000,
      language: 'en',
    });
    expect(enDraft.draftStatus).toBe('unsent_draft');
    expect(enDraft.draft).toContain('₹12 LPA');
    expect(enDraft.draft).toContain('₹15 LPA');

    const hiDraft = svc.generateCounterofferDraft({
      companyName: 'Acme',
      roleTitle: 'Backend Engineer',
      currency: 'INR',
      currentFixedAnnual: 1200000,
      targetFixedAnnual: 1500000,
      language: 'hinglish',
    });
    expect(hiDraft.draftStatus).toBe('unsent_draft');
    expect(hiDraft.draft).toContain('unsent draft');

    const serializedLogs = JSON.stringify(logSpy.mock.calls);
    expect(serializedLogs).not.toContain('1200000');
    expect(serializedLogs).not.toContain('1500000');
    expect(serializedLogs).toContain('amountsRedacted');
  });
});
