import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PwaStatusBar } from '../src/components/PwaStatusBar';

describe('Phase 18 — Mobile PWA Gate', () => {
  it('provides valid web app manifest separate from extension manifest and excludes /api/ from SW cache', () => {
    const webManifestPath = path.resolve(__dirname, '../public/manifest.webmanifest');
    const extManifestPath = path.resolve(__dirname, '../../extension/manifest.json');
    const swPath = path.resolve(__dirname, '../public/sw.js');

    expect(fs.existsSync(webManifestPath)).toBe(true);
    expect(fs.existsSync(extManifestPath)).toBe(true);

    const webManifest = JSON.parse(fs.readFileSync(webManifestPath, 'utf-8'));
    expect(webManifest.scope).toBe('/');
    expect(webManifest.start_url).toBe('/');
    expect(webManifest.display).toBe('standalone');
    expect(webManifest.icons.length).toBeGreaterThanOrEqual(2);
    expect(webManifest.shortcuts.some((s: any) => s.url === '/jobs')).toBe(true);
    expect(webManifest.shortcuts.some((s: any) => s.url === '/offers')).toBe(true);

    const swContent = fs.readFileSync(swPath, 'utf-8');
    expect(swContent).toContain("if (url.pathname.startsWith('/api/')) return;");
    expect(swContent).toContain('CLEAR_USER_CACHE');
    expect(swContent).toContain('/offline.html');
  });

  it('renders offline banner and safe update prompt without crashing when install prompt is unavailable', () => {
    const html = renderToStaticMarkup(<PwaStatusBar initialOffline initialUpdateReady />);
    expect(html).toContain('Offline mode');
    expect(html).toContain('Submissions, approvals, and sending are disabled');
    expect(html).toContain('New version of Hirvanta AI is ready');
    expect(html).toContain('Reload to Update');
  });
});
