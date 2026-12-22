import dotenv from 'dotenv';
import dns from 'dns';
import fs from 'fs';
import path from 'path';

// Ensure Windows Node.js resolves MongoDB Atlas SRV records and Google APIs reliably
try {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
} catch {
  // Ignore in environments where setting servers is restricted
}

dotenv.config();
const rootEnvPath = path.resolve(__dirname, '../../.env');
if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
}
if (fs.existsSync('./server/.env')) {
  dotenv.config({ path: './server/.env' });
}

export const DEFAULT_DEV_JWT_SECRET = 'dev_super_secret_jwt_key_hirvanta_ai_2026';
export const DEFAULT_DEV_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const rawMongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/hirvanta';
const sanitizedMongoUri = rawMongoUri.replace(
  /^(mongodb(?:\+srv)?:\/\/[^/]+\/)([^/?]+)(\?|$)/i,
  (_match, prefix, dbName, suffix) => {
    const cleanDb = dbName.trim().replace(/\s+|%20/g, '_').toLowerCase();
    return `${prefix}${cleanDb}${suffix}`;
  }
);

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '5000', 10),
  mongoUri: sanitizedMongoUri,
  redis: {
    url: process.env.REDIS_URL || '',
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
    password: process.env.REDIS_PASSWORD || undefined,
  },
  jwtSecret: process.env.JWT_SECRET || DEFAULT_DEV_JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  encryptionKey: process.env.ENCRYPTION_KEY || DEFAULT_DEV_ENCRYPTION_KEY, // 32 bytes hex
  ai: {
    provider: (process.env.AI_PROVIDER || 'gemini').toLowerCase(), // 'gemini' or 'openai'
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-3-flash-preview',
    timeoutMs: parseInt(process.env.AI_TIMEOUT_MS || '15000', 10),
  },
  openai: {
    apiKey: process.env.OPENAI_API_KEY || '',
    model: process.env.OPENAI_MODEL || 'gpt-4o',
    embeddingModel: process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small',
  },
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri:
      process.env.GOOGLE_REDIRECT_URI ||
      (process.env.RENDER_EXTERNAL_URL
        ? `${process.env.RENDER_EXTERNAL_URL.replace(/\/+$/, '')}/api/auth/google/callback`
        : 'http://localhost:5000/api/auth/google/callback'),
  },
  email: {
    smtpHost: process.env.SMTP_HOST || 'smtp.gmail.com',
    smtpPort: parseInt(process.env.SMTP_PORT || '465', 10),
    smtpSecure: process.env.SMTP_SECURE !== 'false',
    smtpUser: process.env.SMTP_USER || process.env.GMAIL_USER || '',
    smtpPass: process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '',
    fromAddress: process.env.NOTIFICATION_FROM_EMAIL || process.env.SMTP_USER || '',
    fromName: process.env.NOTIFICATION_FROM_NAME || 'Hirvanta AI Autopilot',
  },
  whatsapp: {
    apiEndpoint: process.env.WHATSAPP_API_ENDPOINT || 'https://graph.facebook.com/v21.0',
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN || '',
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
    wabaId: process.env.WHATSAPP_WABA_ID || '',
    webhookVerifyToken: process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '',
    callMeBotApiKey: process.env.CALLMEBOT_API_KEY || '',
  },
  playwright: {
    headless: process.env.PLAYWRIGHT_HEADLESS !== 'false',
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    timeoutMs: parseInt(process.env.PLAYWRIGHT_TIMEOUT_MS || '30000', 10),
  },
  corsOrigin:
    process.env.CORS_ORIGIN ||
    process.env.RENDER_EXTERNAL_URL ||
    'http://localhost:3000',
  storage: {
    uploadDir: process.env.UPLOAD_DIR || './uploads',
  },
};
