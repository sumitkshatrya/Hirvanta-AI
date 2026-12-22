import dotenv from 'dotenv';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export function loadEnvironment() {
  // Render supplies its settings at runtime. Never import local development
  // credentials into the deployed service or an isolated test run.
  if (process.env.RENDER_EXTERNAL_URL && process.env.NODE_ENV !== 'test') {
    process.env.NODE_ENV = 'production';
  }
  if (process.env.NODE_ENV === 'test') return;
  const root = path.resolve(__dirname, '../../..');
  const files = process.env.NODE_ENV === 'production'
    ? ['.env.production']
    : ['.env.development', '.env', 'server/.env'];
  for (const file of files) {
    dotenv.config({ path: path.join(root, file), override: false });
  }
  // A local production run may share the public callback, never development secrets.
  if (process.env.NODE_ENV === 'production' && !process.env.RENDER_EXTERNAL_URL &&
      !process.env.PUBLIC_API_URL && !process.env.GOOGLE_REDIRECT_URI_PROD && !process.env.GOOGLE_REDIRECT_URI) {
    const local = path.join(root, '.env');
    if (existsSync(local)) {
      const callback = dotenv.parse(readFileSync(local)).GOOGLE_REDIRECT_URI_PROD;
      if (callback) process.env.GOOGLE_REDIRECT_URI_PROD = callback;
    }
  }
}

function webOrigin(value?: string): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value.trim());
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.origin;
  } catch {
    return;
  }
}

export function resolveWebSettings(env: NodeJS.ProcessEnv) {
  const render = webOrigin(env.RENDER_EXTERNAL_URL);
  const production = env.NODE_ENV === 'production' || !!render;
  const selected = production ? env.GOOGLE_REDIRECT_URI_PROD : env.GOOGLE_REDIRECT_URI_DEV;
  const publicApi = render || webOrigin(env.PUBLIC_API_URL) ||
    (production && selected?.trim().startsWith('https://') ? webOrigin(selected) : undefined);
  const usable = (value?: string) => {
    const origin = webOrigin(value);
    if (!origin) return;
    const host = new URL(origin).hostname;
    if (publicApi && (host === 'localhost' || host.endsWith('.localhost') ||
      host === '[::1]' || host === '0.0.0.0' || host.startsWith('127.'))) return;
    return origin;
  };
  const allowed = (env.CORS_ORIGIN || '').split(',').map(usable).filter((o): o is string => !!o);
  const frontend = usable(env.FRONTEND_URL) || render || allowed[0] || publicApi || 'http://localhost:3000';
  const origins = new Set([...allowed, frontend]);
  if (publicApi) origins.add(publicApi);
  for (const entry of (env.CORS_ORIGIN || '').split(',').map(s => s.trim())) {
    if (/^chrome-extension:\/\/[a-p]{32}$/.test(entry) || (entry === '*' && env.NODE_ENV !== 'production')) {
      origins.add(entry);
    }
  }
  const explicit = [selected, env.GOOGLE_REDIRECT_URI]
    .map(value => value?.trim())
    .find(value => value && usable(value));
  const api = publicApi || 'http://localhost:' + (env.PORT || '5000');
  return {
    frontend,
    corsOrigin: [...origins].join(','),
    redirectUri: explicit || api + '/api/auth/google/callback',
  };
}
