import { describe, expect, it } from 'vitest';
import { formatDescription } from '../src/services/jobDescription';

describe('job description HTML formatting', () => {
  it('preserves plain text and decodes character entities', () => {
    expect(formatDescription('React &amp; Node\nRemote')).toBe('React & Node\nRemote');
  });
  it('keeps paragraph and bullet text without link URLs or scripts', () => {
    const result = formatDescription('<p>Role <a href="https://example.com">engineer</a></p><ul><li>React</li><li>Node</li></ul><script>hidden()</script>');
    expect(result).toContain('Role engineer');
    expect(result).toContain('• React');
    expect(result).toContain('• Node');
    expect(result).not.toContain('example.com');
    expect(result).not.toContain('hidden()');
  });
  it('accepts escaped markup and ignores images', () => {
    expect(formatDescription('&lt;p&gt;Hello&lt;/p&gt;<img src="x">')).toBe('Hello');
  });
  it('handles deeply nested untrusted markup without recursive traversal', () => {
    expect(formatDescription('<span>'.repeat(20000) + 'text' + '</span>'.repeat(20000))).toBe('text');
  });
});
