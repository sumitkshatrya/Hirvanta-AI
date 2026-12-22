import axios from 'axios';
import { config } from '../config';
import type { IEmailAccountDocument } from '../models/EmailAccount';
import type { IWhatsAppAccountDocument } from '../models/WhatsAppAccount';
import { decrypt } from '../utils/crypto';
import { GoogleOAuthService } from './GoogleOAuthService';

export interface ConnectionCheck {
  connected: boolean;
  problem?: string;
}

export async function checkGmail(account?: IEmailAccountDocument | null): Promise<ConnectionCheck> {
  if (!account?.isActive || !account.isVerified) return { connected: false };
  if (!config.google.clientId || !config.google.clientSecret) {
    return { connected: false, problem: 'Google OAuth credentials are missing on the server.' };
  }
  let auth;
  try {
    auth = GoogleOAuthService.getInstance().clientFromAccount(account);
  } catch {
    return { connected: false, problem: 'Saved Gmail credentials are unreadable. Reconnect Gmail.' };
  }
  try {
    const { data } = await auth.request({
      url: 'https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress',
      timeout: 8000,
      retry: false,
    });
    if (data.emailAddress?.toLowerCase() === account.emailAddress.toLowerCase()) return { connected: true };
    return { connected: false, problem: 'Mailbox does not match. Reconnect Gmail.' };
  } catch (err: any) {
    const denied = [400, 401, 403].includes(err.response?.status);
    return { connected: false, problem: denied ? 'Gmail authorization failed. Reconnect Gmail.' : 'Gmail verification unavailable. Retry later.' };
  }
}

export async function checkWhatsApp(account?: IWhatsAppAccountDocument | null): Promise<ConnectionCheck> {
  if (account && !account.isActive) return { connected: false, problem: 'Reconnect the inactive WhatsApp account.' };
  const phoneId = account ? account.phoneNumberId : config.whatsapp.phoneNumberId;
  let token: string;
  try {
    token = account ? decrypt(account.accessTokenEncrypted) : config.whatsapp.accessToken;
  } catch {
    return { connected: false, problem: 'Saved Meta credentials are unreadable. Reconnect WhatsApp.' };
  }
  if (!phoneId || !token) return { connected: false };
  try {
    const { data } = await axios.get(config.whatsapp.apiEndpoint + '/' + encodeURIComponent(phoneId), {
      params: { fields: 'id' }, headers: { Authorization: 'Bearer ' + token }, timeout: 8000, maxRedirects: 0,
    });
    if (account && !account.isVerified) return { connected: false, problem: 'Verify the saved number in WhatsApp Center.' };
    return String(data?.id) === phoneId
      ? { connected: true }
      : { connected: false, problem: 'Meta returned a different phone number ID.' };
  } catch (err: any) {
    if (err.response?.data?.error?.code === 190) {
      return { connected: false, problem: 'Meta rejected the access token. Replace it in WhatsApp Center.' };
    }
    return { connected: false, problem: 'Could not verify the Meta phone number. Check permissions and retry.' };
  }
}
