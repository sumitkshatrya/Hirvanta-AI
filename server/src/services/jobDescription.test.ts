import { describe, expect, it } from 'vitest';
import { formatDescription } from './jobDescription';

describe('job descriptions', () => {
  it('keeps long postings and section breaks', () => {
    const content = 'a'.repeat(3000);
    expect(formatDescription('<p>' + content + '</p><p>Benefits</p>')).toBe(content + '\n\nBenefits');
  });

  it('decodes escaped markup and keeps list items separate', () => {
    const html = '&lt;ul&gt;&lt;li&gt;Design&lt;/li&gt;&lt;li&gt;Build&lt;/li&gt;&lt;/ul&gt;';
    expect(formatDescription(html)).toBe('\u2022 Design\n\u2022 Build');
  });

  it('keeps plain text line breaks and handles absent text', () => {
    expect(formatDescription('Role\nSkills')).toBe('Role\nSkills');
    expect(formatDescription()).toBe('');
  });
});
