import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ListingEvidence } from '../src/components/ListingEvidence';

it('warns about partial listings and labels unconfirmed skills', () => {
  const html = renderToStaticMarkup(<ListingEvidence job={{ location: 'London', employmentType: 'unknown', inferredSkills: ['Illustrator'] }} />);
  expect(html).toContain('Partial listing');
  expect(html).toContain('unconfirmed');
  expect(html).toContain('Illustrator');
});

it('renders high_risk scam screening warnings and disclaimer safely', () => {
  const html = renderToStaticMarkup(
    <ListingEvidence
      job={{
        location: 'Bengaluru',
        country: 'India',
        workplaceType: 'remote',
        employmentType: 'full_time',
        riskAssessment: {
          version: '1.0.0',
          status: 'high_risk',
          assessedAt: '2026-12-31T00:00:00.000Z',
          listingHash: 'abc',
          disclaimer: 'Automated screening checks common scam patterns only. Not a guarantee.',
          reasons: [
            {
              code: 'ADVANCE_PAYMENT_DEMAND',
              severity: 'high',
              summary: 'Listing appears to request an upfront fee.',
              evidence: 'registration fee',
              action: 'Do not pay fees.',
            },
          ],
        },
      }}
    />
  );
  expect(html).toContain('High Risk');
  expect(html).toContain('ADVANCE_PAYMENT_DEMAND');
  expect(html).toContain('Not a guarantee');
});
