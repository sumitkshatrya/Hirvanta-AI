import { afterEach, expect, it, vi } from 'vitest';
import axios from 'axios';
import { config } from '../src/config';
import { checkGmail, checkWhatsApp } from '../src/services/IntegrationHealth';
import { GoogleOAuthService } from '../src/services/GoogleOAuthService';
import { WhatsAppBusinessService } from '../src/services/WhatsAppBusinessService';
import { WhatsAppAccount } from '../src/models/WhatsAppAccount';
import { encrypt } from '../src/utils/crypto';

const google = { ...config.google };
const whatsapp = { ...config.whatsapp };
afterEach(() => {
  vi.restoreAllMocks();
  Object.assign(config.google, google);
  Object.assign(config.whatsapp, whatsapp);
});

it('requires Gmail reconnection for unreadable credentials despite saved verification', async () => {
  Object.assign(config.google, { clientId: 'test', clientSecret: 'test' });
  const result = await checkGmail({ isVerified: true, isActive: true, accessTokenEncrypted: 'bad' } as any);
  expect(result.connected).toBe(false);
  expect(result.problem).toContain('Reconnect Gmail');
});

it('checks only mailbox identity without sending mail', async () => {
  Object.assign(config.google, { clientId: 'test', clientSecret: 'test' });
  const request = vi.fn().mockResolvedValue({ data: { emailAddress: 'test@example.com' } });
  vi.spyOn(GoogleOAuthService.getInstance(), 'clientFromAccount').mockReturnValue({ request });
  expect(await checkGmail({ isVerified: true, isActive: true, emailAddress: 'test@example.com' } as any))
    .toEqual({ connected: true });
  expect(request.mock.calls[0][0].url).toMatch(/profile\?fields=emailAddress$/);
});

it('detects rejected Meta tokens without sending a message', async () => {
  vi.spyOn(axios, 'get').mockRejectedValue({ response: { data: { error: { code: 190 } } } });
  const post = vi.spyOn(axios, 'post').mockRejectedValue(new Error('Unexpected send'));
  const result = await checkWhatsApp({
    isVerified: true, isActive: true, phoneNumberId: '123', accessTokenEncrypted: encrypt('token'),
  } as any);
  expect(result.connected).toBe(false);
  expect(result.problem).toContain('Replace');
  expect(post).not.toHaveBeenCalled();
});

it('never substitutes a different template when Meta rejects the requested one', async () => {
  Object.assign(config.whatsapp, { callMeBotApiKey: '', accessToken: 'token', phoneNumberId: '123' });
  vi.spyOn(WhatsAppAccount, 'findOne').mockResolvedValue(null);
  const post = vi.spyOn(axios, 'post').mockRejectedValue({ response: { data: { error: { code: 132000 } } } });
  const result = await new WhatsAppBusinessService().sendTemplateMessage('test', {
    recipientPhone: '12025550123', templateName: 'alert', parameters: [],
  });
  expect(result.success).toBe(false);
  expect(post).toHaveBeenCalledTimes(1);
  expect((post.mock.calls[0][1] as any).template).not.toHaveProperty('components');
});
