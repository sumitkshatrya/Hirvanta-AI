import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { config } from '../src/config';
import { Application, Subscription, User } from '../src/models';
import { AgentOrchestratorService } from '../src/services/AgentOrchestratorService';
import { RecruiterOutreachService } from '../src/services/RecruiterOutreachService';
import { WhatsAppBusinessService } from '../src/services/WhatsAppBusinessService';
import { validateSafeExternalUrl } from '../src/utils/network';
import { escapeHtml, escapeRegex, sanitizeHttpUrl } from '../src/utils/escape';
import { decrypt, encrypt } from '../src/utils/crypto';

describe('Security & Reliability Hardening Regression Tests', () => {
  const app = createApp();

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    delete process.env.WHATSAPP_APP_SECRET;
  });

  it('should reject non-auth purpose JWTs (gmail_oauth / recruiter_opt_out) in authenticateJwt', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const oauthStateToken = jwt.sign({ userId, purpose: 'gmail_oauth' }, config.jwtSecret, { expiresIn: '15m' });
    const optOutToken = new RecruiterOutreachService().generateOptOutToken('recruiter@example.com', userId);

    for (const token of [oauthStateToken, optOutToken]) {
      const res = await request(app).get('/api/profile').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(401);
      expect(res.body.message).toContain('Invalid authentication token purpose');
    }
  });

  it('should block unauthenticated cross-tenant opt-out without a signed token', async () => {
    const res = await request(app)
      .post('/api/recruiter/opt-out')
      .send({ email: 'recruiter@example.com' });
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('should prevent WhatsApp webhook verification bypass when WHATSAPP_WEBHOOK_VERIFY_TOKEN is empty', () => {
    const orig = config.whatsapp.webhookVerifyToken;
    config.whatsapp.webhookVerifyToken = '';
    try {
      const wa = new WhatsAppBusinessService();
      expect(wa.verifyWebhook('subscribe', '', 'challenge_123')).toBeNull();
    } finally {
      config.whatsapp.webhookVerifyToken = orig;
    }
  });

  it('should verify Meta X-Hub-Signature-256 on WhatsApp inbound webhook when WHATSAPP_APP_SECRET is set', async () => {
    process.env.WHATSAPP_APP_SECRET = 'meta_app_secret_xyz';
    const bodyStr = JSON.stringify({ entry: [] });

    const invalidRes = await request(app)
      .post('/api/whatsapp/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', 'sha256=deadbeef')
      .send(bodyStr);
    expect(invalidRes.status).toBe(401);

    const validSig = 'sha256=' + crypto.createHmac('sha256', 'meta_app_secret_xyz').update(bodyStr).digest('hex');
    const validRes = await request(app)
      .post('/api/whatsapp/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', validSig)
      .send(bodyStr);
    expect(validRes.status).toBe(200);
  });

  it('should verify Razorpay webhook HMAC against raw body and ignore failed payment events', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_wh_secret_abc';
    const userId = new mongoose.Types.ObjectId().toString();
    const userUpdateSpy = vi.spyOn(User, 'updateOne').mockResolvedValue({ modifiedCount: 1 } as any);
    const subSpy = vi.spyOn(Subscription, 'findOneAndUpdate').mockResolvedValue({} as any);

    const failedPayload = JSON.stringify({
      event: 'payment.failed',
      payload: { payment: { entity: { status: 'failed', notes: { userId, tier: 'pro' } } } },
    });
    const failedSig = crypto.createHmac('sha256', 'rzp_wh_secret_abc').update(failedPayload).digest('hex');
    const failedRes = await request(app)
      .post('/api/billing/webhook/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', failedSig)
      .send(failedPayload);
    expect(failedRes.status).toBe(200);
    expect(userUpdateSpy).not.toHaveBeenCalled();

    const capturedPayload = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { status: 'captured', amount: 149900, order_id: 'ord_1', notes: { userId, tier: 'pro' } } } },
    });
    const capturedSig = crypto.createHmac('sha256', 'rzp_wh_secret_abc').update(capturedPayload).digest('hex');
    const capturedRes = await request(app)
      .post('/api/billing/webhook/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', capturedSig)
      .send(capturedPayload);
    expect(capturedRes.status).toBe(200);
    expect(userUpdateSpy).toHaveBeenCalledWith({ _id: userId }, { $set: { subscriptionTier: 'pro' } });
    expect(subSpy).toHaveBeenCalled();
  });

  it('should enforce application ownership in AgentOrchestratorService application_submission', async () => {
    const orchestrator = AgentOrchestratorService.getInstance();
    const attackerUserId = new mongoose.Types.ObjectId().toString();
    const victimAppId = new mongoose.Types.ObjectId().toString();

    vi.spyOn(Application, 'findOne').mockReturnValue({
      select: vi.fn().mockResolvedValue(null),
    } as any);

    await expect(
      (orchestrator as any).dispatchAgentAction('application_submission', attackerUserId, undefined, {
        applicationId: victimAppId,
      })
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('should block SSRF internal/metadata hosts and sanitize HTML/URLs/Regex', async () => {
    const blockedUrls = [
      'http://172.16.0.1/admin',
      'http://192.168.1.10/router',
      'http://169.254.169.254/latest/meta-data/',
      'http://0.0.0.0:5000/',
      'http://[::1]:3000/',
      'file:///etc/passwd',
    ];
    for (const u of blockedUrls) {
      const check = await validateSafeExternalUrl(u, { resolveDns: false });
      expect(check.safe).toBe(false);
    }

    expect(escapeHtml('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(sanitizeHttpUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeHttpUrl('https://boards.greenhouse.io/acme/jobs/1')).toBe('https://boards.greenhouse.io/acme/jobs/1');
    expect(escapeRegex('Acme (India) + Labs.*')).toBe('Acme \\(India\\) \\+ Labs\\.\\*');

    const cipher = encrypt('secret-token');
    expect(decrypt(cipher)).toBe('secret-token');
    const [ivHex, , encHex] = cipher.split(':');
    expect(() => decrypt(`${ivHex}:abcd:${encHex}`)).toThrow();
  });
});
