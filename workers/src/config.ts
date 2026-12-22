import { config as serverConfig } from '@hirvanta/server/dist/config';
import dotenv from 'dotenv';
import path from 'path';

if (serverConfig.env === 'development') {
  dotenv.config({ path: path.resolve(__dirname, '../.env'), override: false });
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export const config = {
  env: serverConfig.env,
  mongoUri: serverConfig.mongoUri,
  redis: serverConfig.redis,
  concurrency: positiveInteger(process.env.WORKER_CONCURRENCY, 5),
  pollIntervalMs: positiveInteger(process.env.WORKER_POLL_INTERVAL_MS, 2000),
};
