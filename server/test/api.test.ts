import jwt from 'jsonwebtoken';
import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { config } from '../src/config';
import { User } from '../src/models/User';
import { QUEUE_NAMES } from '@hirvanta/shared';
import { QueueService } from '../src/services/QueueService';

describe('Backend API Security, RBAC, CORS & Health Tests', () => {
  const app = createApp();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should expose /health and /api/health with real dependency telemetry', async () => {
    const res = await request(app).get('/health');
    expect([200, 503]).toContain(res.status);
    expect(res.body).toHaveProperty('service', 'Hirvanta AI Backend API');
    expect(res.body).toHaveProperty('dependencies.mongodb');
  });

  it('should reject unauthenticated access to autopilot, profile, applications, settings, and admin routes', async () => {
    const protectedEndpoints = [
      { method: 'get', path: '/api/jobs/autopilot/status' },
      { method: 'post', path: '/api/jobs/autopilot/trigger' },
      { method: 'post', path: '/api/jobs/autopilot/toggle' },
      { method: 'post', path: '/api/jobs/autopilot/stop-all' },
      { method: 'get', path: '/api/jobs' },
      { method: 'get', path: '/api/profile' },
      { method: 'get', path: '/api/applications' },
      { method: 'get', path: '/api/settings' },
      { method: 'get', path: '/api/settings/integrations' },
      { method: 'get', path: '/api/analytics/metrics' },
      { method: 'get', path: '/api/admin/overview' },
      { method: 'get', path: '/api/auth/google/url' },
    ];

    for (const ep of protectedEndpoints) {
      const res = await (request(app) as any)[ep.method](ep.path);
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    }
  });

  it('should reject invalid login payloads with 400 validation error', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'not-an-email', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('should enforce admin role RBAC and return 403 for non-admin candidate tokens', async () => {
    vi.spyOn(User, 'findById').mockResolvedValueOnce({
      _id: '507f1f77bcf86cd799439011',
      email: 'candidate@example.com',
      role: 'candidate',
      isActive: true,
      organizationId: '507f1f77bcf86cd799439012',
    } as any);

    const token = jwt.sign(
      { userId: '507f1f77bcf86cd799439011', role: 'candidate' },
      config.jwtSecret
    );

    const res = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('should reject unlisted origins under strict production CORS policy and allow RENDER_EXTERNAL_URL', async () => {
    const origEnv = config.env;
    const origCors = config.corsOrigin;
    const origRenderUrl = process.env.RENDER_EXTERNAL_URL;
    try {
      (config as any).env = 'production';
      (config as any).corsOrigin = 'https://app.hirvanta.example';
      process.env.RENDER_EXTERNAL_URL = 'https://hirvanta-ai.onrender.com';
      const prodApp = createApp();

      const blocked = await request(prodApp)
        .get('/health')
        .set('Origin', 'https://malicious.example.com');
      expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
      expect(blocked.status).toBe(500);

      const allowed = await request(prodApp)
        .get('/health')
        .set('Origin', 'https://app.hirvanta.example');
      expect(allowed.headers['access-control-allow-origin']).toBe('https://app.hirvanta.example');

      const renderAllowed = await request(prodApp)
        .get('/health')
        .set('Origin', 'https://hirvanta-ai.onrender.com');
      expect(renderAllowed.headers['access-control-allow-origin']).toBe('https://hirvanta-ai.onrender.com');
    } finally {
      (config as any).env = origEnv;
      (config as any).corsOrigin = origCors;
      if (origRenderUrl === undefined) {
        delete process.env.RENDER_EXTERNAL_URL;
      } else {
        process.env.RENDER_EXTERNAL_URL = origRenderUrl;
      }
    }
  });

  it('should report QueueService backend health cleanly across all defined queues', async () => {
    const queueService = QueueService.getInstance();
    const health = await queueService.getBackendHealth();
    expect(['bullmq_redis', 'mongodb_persistent_queue']).toContain(health.mode);
    expect(Object.values(QUEUE_NAMES).length).toBeGreaterThanOrEqual(9);
  });
});
