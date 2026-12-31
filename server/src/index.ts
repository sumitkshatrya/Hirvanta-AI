import mongoose from 'mongoose';
import { prepareMongoDns } from './utils/mongoDns';
import { createApp } from './app';
import { config, DEFAULT_DEV_ENCRYPTION_KEY, DEFAULT_DEV_JWT_SECRET } from './config';
import { logger } from './utils/logger';
import { Job } from './models/Job';
import { JobDiscoveryService } from './services/JobDiscoveryService';

async function bootstrap() {
  if (config.env === 'production') {
    if (
      !process.env.JWT_SECRET ||
      config.jwtSecret === DEFAULT_DEV_JWT_SECRET ||
      !process.env.ENCRYPTION_KEY ||
      config.encryptionKey === DEFAULT_DEV_ENCRYPTION_KEY
    ) {
      throw new Error(
        'FATAL: JWT_SECRET and ENCRYPTION_KEY must be explicitly configured with non-default secrets in production.'
      );
    }
  }

  const app = createApp();

  // 1. Bind HTTP listener immediately so cloud health checks (Render/AWS/GCP) pass instantly
  const server = app.listen(config.port, '0.0.0.0', () => {
    logger.info(`🚀 Hirvanta AI REST Server running on port ${config.port} (${config.env})`);
  });

  let listenRetries = 0;
  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      listenRetries += 1;
      if (listenRetries > 3) {
        logger.error(`Port ${config.port} remained busy after 3 retries. Exiting.`);
        process.exit(1);
        return;
      }
      logger.error(`Port ${config.port} is currently busy (EADDRINUSE). Waiting for port release (attempt ${listenRetries}/3)...`);
      setTimeout(() => {
        try {
          server.close();
          server.listen(config.port, '0.0.0.0');
        } catch {
          // Ignore
        }
      }, 1500);
    } else {
      logger.error(`Server listen error: ${err.message}`);
    }
  });

  // 2. Connect to MongoDB and initialize background autonomous engines
  let stopping = false;
  let retryTimer: NodeJS.Timeout | undefined;
  const connectDatabase = async () => {
    try {
      await prepareMongoDns(config.mongoUri);
      await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 15000 });
    } catch (error: any) {
      logger.warn(`MongoDB connection failed (${error.name}). Retrying in 5 seconds.`);
      if (!stopping) retryTimer = setTimeout(connectDatabase, 5000);
      return;
    }
    if (stopping) return;
    logger.info('Connected to MongoDB database successfully.');

    if ((process.env.AUTOPILOT_OWNER || 'api') === 'api') {
      const { AutonomousHunterService } = await import('./services/AutonomousHunterService');
      AutonomousHunterService.getInstance().startAutopilotLoop(10 * 60 * 1000);
    }
  };

  const shutdown = async () => {
    stopping = true;
    clearTimeout(retryTimer);
    logger.info('Shutting down API server gracefully...');
    const { AutonomousHunterService } = await import('./services/AutonomousHunterService');
    const { QueueService } = await import('./services/QueueService');
    if ((process.env.AUTOPILOT_OWNER || 'api') === 'api') AutonomousHunterService.getInstance().stopAutopilotLoop();
    await QueueService.getInstance().shutdown();
    server.close(async () => {
      await mongoose.disconnect();
      logger.info('Closed DB connections, queues, and HTTP server.');
      process.exit(0);
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  await connectDatabase();
}

if (process.env.NODE_ENV !== 'test') {
  bootstrap();
}
