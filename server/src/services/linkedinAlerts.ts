import { Notification } from '../models/Notification';
import { hashString } from '../utils/crypto';

export function linkedinJobLink(input: string) {
  const match = /^https:\/\/(?:www\.)?linkedin\.com\/jobs\/view\/(\d{1,20})\/?(?:[?#][^\s]*)?$/i.exec(input.trim());
  return match ? 'https://www.linkedin.com/jobs/view/' + match[1] : undefined;
}

export function alertLinks(sender: string, authentication: string, payload: any) {
  if (!/^jobs-(?:noreply|alerts)@linkedin\.com$/i.test(sender) ||
      !/^mx\.google\.com;/i.test(authentication) ||
      !/\bdmarc=pass\b[^;]*\bheader\.from=linkedin\.com(?:[\s;]|$)/i.test(authentication)) return [];
  const links = new Set<string>();
  const parts = [payload];
  for (let count = 0; parts.length && count < 32; count++) {
    const part = parts.pop();
    if (part?.filename) continue;
    if (Array.isArray(part?.parts)) parts.push(...part.parts.slice(0, 32));
    if (!/^text\/(?:html|plain)$/i.test(part?.mimeType) || !part.body?.data) continue;
    const text = Buffer.from(part.body.data.slice(0, 400000), 'base64url').toString();
    for (const token of text.match(/https:\/\/[^\s"'<>]+/gi) || []) {
      const url = linkedinJobLink(token);
      if (url) links.add(url);
      if (links.size >= 30) return [...links];
    }
  }
  return [...links];
}

export async function saveAlert(userId: string, organizationId: unknown, mailbox: string, message: string, link: string) {
  const url = linkedinJobLink(link);
  if (!url) throw new Error('Invalid LinkedIn job link');
  const _id = hashString(JSON.stringify([userId, organizationId, mailbox, message, url])).slice(0, 24);
  await Notification.updateOne({ _id, userId }, { $setOnInsert: {
    userId, organizationId, createdAt: new Date(), title: 'LinkedIn job for review', message: 'Open the posting and apply manually.',
    link: url, type: 'info', metadata: { kind: 'linkedin_review' },
  } }, { upsert: true, timestamps: false, setDefaultsOnInsert: true });
}
