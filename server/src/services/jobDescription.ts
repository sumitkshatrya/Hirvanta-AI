import { convert } from 'html-to-text';

export function formatDescription(value?: string): string {
  if (!value) return '';
  const decoded = /&lt;\/?(?:p|div|ul|li|br|h[1-6]|strong|span)\b/i.test(value)
    ? value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    : value;
  return convert(decoded, {
    wordwrap: false,
    preserveNewlines: true,
    selectors: [
      { selector: 'a', options: { ignoreHref: true } },
      { selector: 'img', format: 'skip' },
      { selector: 'ul', options: { itemPrefix: '\u2022 ' } },
    ],
  }).replace(/\n{3,}/g, '\n\n').trim();
}
