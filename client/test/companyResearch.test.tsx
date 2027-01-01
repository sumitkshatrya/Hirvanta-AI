import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { CompanyResearchPanel } from '../src/components/CompanyResearchPanel';

it('renders conflicting, stale, unknown facts, provider outage banner, and private notes', () => {
  const html = renderToStaticMarkup(
    <CompanyResearchPanel
      initialResearch={{
        companyId: '607f1f77bcf86cd799439033',
        name: 'NovaLabs',
        slug: 'novalabs',
        domain: 'novalabs.ai',
        verificationStatus: 'verified',
        cacheStatus: 'stale',
        providerUnavailableReason: 'Public company connector unavailable (timeout).',
        overview: {
          key: 'overview',
          label: 'Company Overview',
          value: 'Consumer fintech wallet app',
          status: 'conflicting',
          sourceUrl: 'https://novalabs.ai',
          retrievedAt: '2026-12-31T00:00:00.000Z',
          conflictingValues: [
            { value: 'Consumer fintech wallet app', sourceUrl: 'https://novalabs.ai' },
            { value: 'Enterprise robotics platform' },
          ],
        },
        industry: { key: 'industry', label: 'Industry & Focus', value: null, status: 'unknown' },
        products: { key: 'products', label: 'Products & Services', value: 'NovaOS', status: 'stale' },
        recentDevelopments: [],
        interviewQuestions: [],
        openings: [],
      }}
      initialNote="Private prep note for interview"
    />
  );

  expect(html).toContain('NovaLabs');
  expect(html).toContain('Conflicting');
  expect(html).toContain('Unknown');
  expect(html).toContain('Stale');
  expect(html).toContain('Public company connector unavailable');
  expect(html).toContain('Private prep note for interview');
});
