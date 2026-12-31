import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ListingEvidence } from '../src/components/ListingEvidence';

it('warns about partial listings and labels unconfirmed skills', () => {
  const html = renderToStaticMarkup(<ListingEvidence job={{ location: 'London', employmentType: 'unknown', inferredSkills: ['Illustrator'] }} />);
  expect(html).toContain('Partial listing');
  expect(html).toContain('unconfirmed');
  expect(html).toContain('Illustrator');
});
