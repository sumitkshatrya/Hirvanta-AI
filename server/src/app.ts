import express, { Application, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import mongoose from 'mongoose';
import path from 'path';
import fs from 'fs';
import { config } from './config';
import { apiRateLimiter } from './middleware/rateLimiter';
import { errorHandler } from './middleware/errorHandler';
import { sanitizeMiddleware } from './middleware/sanitize';
import routes from './routes';

export const createApp = (): Application => {
  const app = express();

  app.set('trust proxy', 1);

  // Security Middleware
  app.use(
    helmet({
      contentSecurityPolicy: config.env === 'production' ? undefined : false,
      crossOriginEmbedderPolicy: false,
      hsts: config.env === 'production',
    })
  );

  // Strict CORS Allowlist Configuration (auto-includes Render's external URL when hosted monolithically)
  const allowedOrigins = [
    ...(config.corsOrigin || 'http://localhost:3000').split(','),
    ...(process.env.RENDER_EXTERNAL_URL ? [process.env.RENDER_EXTERNAL_URL] : []),
    ...(process.env.CHROME_EXTENSION_ID ? [`chrome-extension://${process.env.CHROME_EXTENSION_ID}`] : []),
  ]
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow non-browser / same-origin server-to-server requests without Origin header
        if (!origin) return callback(null, true);
        const normalizedOrigin = origin.replace(/\/+$/, '');

        if (config.env !== 'production') {
          if (
            allowedOrigins.includes('*') ||
            allowedOrigins.includes(normalizedOrigin) ||
            /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalizedOrigin) ||
            normalizedOrigin.startsWith('chrome-extension://')
          ) {
            return callback(null, true);
          }
        }

        if (allowedOrigins.includes(normalizedOrigin)) {
          return callback(null, true);
        }

        return callback(new Error(`CORS policy: origin ${origin} is not allowlisted`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Idempotency-Key'],
    })
  );

  // Request Parsers & NoSQL / Prototype Sanitization (preserve rawBody for webhook HMAC verification)
  app.use(
    express.json({
      limit: '10mb',
      verify: (req: any, _res, buf) => {
        req.rawBody = buf.toString('utf8');
      },
    })
  );
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.use(sanitizeMiddleware);

  // General Rate Limiter
  app.use('/api', apiRateLimiter);

  // Health Check with real dependency state
  const buildHealthPayload = () => {
    const dbStateMap: Record<number, string> = {
      0: 'disconnected',
      1: 'connected',
      2: 'connecting',
      3: 'disconnecting',
    };
    const dbState = dbStateMap[mongoose.connection.readyState] || 'unknown';
    return {
      status: dbState === 'connected' ? 'healthy' : 'degraded',
      version: '2.0.0',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      service: 'Hirvanta AI Backend API',
      environment: config.env,
      dependencies: {
        mongodb: dbState,
      },
    };
  };

  app.get('/health', (_req: Request, res: Response) => {
    const payload = buildHealthPayload();
    res.status(payload.status === 'healthy' ? 200 : 503).json(payload);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const payload = buildHealthPayload();
    res.status(payload.status === 'healthy' ? 200 : 503).json(payload);
  });

  // REST API Routes
  app.use('/api', routes);

  // Serve static client build in production if available (Render / VPS / Monolithic hosting)
  const clientDistPath = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/health')) {
        return next();
      }
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  // Global Error Handler
  app.use(errorHandler);

  return app;
};

