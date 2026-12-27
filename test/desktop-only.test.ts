import { describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { loadConfig } from '../src/server/config.js';
import { demoBureau } from './helpers.js';

describe('configuration', () => {
  it('always listens on loopback, whatever HOST says', () => {
    expect(loadConfig({ HOST: '0.0.0.0' }).host).toBe('127.0.0.1');
  });

  it('keeps its state in the data directory', () => {
    expect(loadConfig({ BUREAU_DATA_DIR: '/srv/bureau' }).dataDir).toBe('/srv/bureau');
  });

  it('ignores the hosted-only variables it no longer reads', () => {
    const config = loadConfig({
      KV_REST_API_URL: 'https://db.example',
      KV_REST_API_TOKEN: 'token',
      BETTER_AUTH_SECRET: 'x'.repeat(32),
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secret',
      BUREAU_ALLOWED_EMAILS: 'you@example.com',
    });
    expect(config).not.toHaveProperty('auth');
    expect(config).not.toHaveProperty('store');
  });
});

describe('API without hosted sign-in', () => {
  it('has no session or sign-in routes', async () => {
    const app = createApp(await demoBureau());
    expect((await app.request('/api/session')).status).toBe(404);
    expect((await app.request('/api/auth/sign-in/social', { method: 'POST' })).status).toBe(404);
  });

  it('answers data routes without a login', async () => {
    const app = createApp(await demoBureau());
    expect((await app.request('/api/overview')).status).toBe(200);
  });

  it('still refuses writes that a browser marks as coming from another site', async () => {
    const app = createApp(await demoBureau());
    const res = await app.request('/api/relationships', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' },
      body: JSON.stringify({ itemIds: [] }),
    });
    expect(res.status).toBe(403);
  });
});
