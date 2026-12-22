import { describe, expect, it } from 'vitest';
import { resolveWebSettings } from '../src/config/environment';

const render = 'https://autoapply-ai-p5e3.onrender.com';
const callback = '/api/auth/google/callback';

describe('Web origins and Gmail callbacks', () => {
  const urls = {
    GOOGLE_REDIRECT_URI_DEV: 'http://localhost:5050' + callback,
    GOOGLE_REDIRECT_URI_PROD: render + callback,
    GOOGLE_REDIRECT_URI: 'https://legacy.example.com' + callback,
  };

  it('selects only the development callback locally', () => {
    expect(resolveWebSettings({ ...urls, NODE_ENV: 'development' }).redirectUri).toBe(urls.GOOGLE_REDIRECT_URI_DEV);
  });

  it('selects the production callback and uses its origin when no host is provided', () => {
    expect(resolveWebSettings({ ...urls, NODE_ENV: 'production' })).toEqual({
      redirectUri: urls.GOOGLE_REDIRECT_URI_PROD, frontend: render, corsOrigin: render,
    });
  });

  it('uses the Render host if both configured production callbacks point to localhost', () => {
    expect(resolveWebSettings({
      RENDER_EXTERNAL_URL: render, GOOGLE_REDIRECT_URI_PROD: urls.GOOGLE_REDIRECT_URI_DEV,
      GOOGLE_REDIRECT_URI: urls.GOOGLE_REDIRECT_URI_DEV,
    }).redirectUri).toBe(render + callback);
  });

  it('uses the local API and Vite frontend during development', () => {
    expect(resolveWebSettings({ NODE_ENV: 'development' })).toEqual({
      redirectUri: 'http://localhost:5000' + callback,
      frontend: 'http://localhost:3000',
      corsOrigin: 'http://localhost:3000',
    });
    expect(resolveWebSettings({ PORT: '5050' }).redirectUri).toBe('http://localhost:5050' + callback);
  });

  it('ignores copied local overrides on Render, including localhost in the allowlist', () => {
    expect(resolveWebSettings({
      NODE_ENV: 'production',
      RENDER_EXTERNAL_URL: render + '/',
      PORT: '10000',
      FRONTEND_URL: 'http://127.0.0.1:3000',
      CORS_ORIGIN: 'http://localhost:3000,*',
      GOOGLE_REDIRECT_URI: 'http://localhost:5000' + callback,
    })).toEqual({ frontend: render, corsOrigin: render, redirectUri: render + callback });
  });

  it('preserves explicit public URLs for a separate frontend', () => {
    const web = resolveWebSettings({
      NODE_ENV: 'production',
      RENDER_EXTERNAL_URL: render,
      FRONTEND_URL: 'https://app.example.com/',
      GOOGLE_REDIRECT_URI: 'https://api.example.com' + callback,
    });
    expect(web.frontend).toBe('https://app.example.com');
    expect(web.redirectUri).toBe('https://api.example.com' + callback);
    expect(web.corsOrigin.split(',')).toContain(web.frontend);
  });

  it('keeps local Docker callbacks usable without a public deployment URL', () => {
    const web = resolveWebSettings({ NODE_ENV: 'production', CORS_ORIGIN: 'http://localhost:3000' });
    expect(web.redirectUri).toBe('http://localhost:5000' + callback);
  });
});
