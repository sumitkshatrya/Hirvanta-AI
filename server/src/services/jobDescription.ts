import { Parser } from 'htmlparser2';

const blocks = new Set(['address', 'article', 'aside', 'blockquote', 'div', 'footer', 'header', 'main', 'nav', 'p', 'section', 'table', 'tr', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

export function formatDescription(value?: string): string {
  if (!value) return '';
  const decoded = /&lt;\/?(?:p|div|ul|li|br|h[1-6]|strong|span)\b/i.test(value)
    ? value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    : value;
  // Stream the HTML tokens instead of constructing and recursively traversing a DOM.
  // Job descriptions originate from external websites; scripts and styles are not content.
  const output: string[] = [];
  let ignored = 0;
  const lists: { ordered: boolean; count: number }[] = [];
  const parser = new Parser({
    onopentag(name) {
      if (name === 'script' || name === 'style') { ignored++; return; }
      if (ignored) return;
      if (name === 'ul' || name === 'ol') lists.push({ ordered: name === 'ol', count: 0 });
      if (name === 'br') output.push('\n');
      else if (name === 'li') {
        const list = lists[lists.length - 1];
        output.push('\n', list?.ordered ? `${++list.count}. ` : '\u2022 ');
      } else if (blocks.has(name)) output.push('\n\n');
    },
    ontext(text) { if (!ignored) output.push(text); },
    onclosetag(name) {
      if (name === 'script' || name === 'style') { ignored = Math.max(0, ignored - 1); return; }
      if (ignored) return;
      if (name === 'ul' || name === 'ol') lists.pop();
      if (name === 'li') output.push('\n');
      else if (blocks.has(name)) output.push('\n\n');
    },
  }, { decodeEntities: true });
  parser.end(decoded);
  return output.join('').replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
