import dotenv from 'dotenv';
import path from 'path';

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const rawMongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/hirvanta';
const sanitizedMongoUri = rawMongoUri.replace(/\/([^/?]+)(\?|$)/, (_match, dbName, suffix) => {
  const cleanDb = dbName.trim().replace(/\s+|%20/g, '_').toLowerCase();
  return `/${cleanDb}${suffix}`;
});

export const config = {
  env: process.env.NODE_ENV || 'development',
  mongoUri: sanitizedMongoUri,
  redis: {
    url: process.env.REDIS_URL || '',
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
    password: process.env.REDIS_PASSWORD || undefined,
  },
  concurrency: parseInt(process.env.WORKER_CONCURRENCY || '5', 10),
  pollIntervalMs: parseInt(process.env.WORKER_POLL_INTERVAL_MS || '2000', 10),
};
