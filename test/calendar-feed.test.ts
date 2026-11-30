import { describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import type { AuthConfig } from '../src/server/auth.js';
import { loadConfig } from '../src/server/config.js';
import { demoBureau } from './helpers.js';

const TOKEN = 'a-calendar-token-that-is-long-enough-to-pass';

const AUTH: AuthConfig = {
  secret: 'a-test-secret-that-is-long-enough-to-pass',
  allowedEmails: ['owner@example.com'],
  providers: { github: { clientId: 'id', clientSecret: 'secret' } },
  sessionDays: 7,
};

async function countEvents(app: ReturnType<typeof createApp>): Promise<number> {
  const overview = (await (await app.request('/api/overview')).json()) as {
    items: Array<{ status: string; scheduledAt?: string }>;
  };
  return overview.items.filter((i) => i.status !== 'draft' && i.scheduledAt).length;
}

describe('calendar feed endpoint', () => {
  it('is off unless a token is configured', async () => {
    const app = createApp(await demoBureau(), null);
    const res = await app.request('/api/calendar.ics?token=anything');
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({
      error: expect.stringMatching(/BUREAU_CALENDAR_TOKEN/),
    });
  });

  it('serves the schedule as iCalendar to a request with the token', async () => {
    const app = createApp(await demoBureau(), null, undefined, TOKEN);
    const res = await app.request(`/api/calendar.ics?token=${TOKEN}`);

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    const body = await res.text();
    expect(body.startsWith('BEGIN:VCALENDAR')).toBe(true);
    expect(body.match(/BEGIN:VEVENT/g)?.length).toBe(await countEvents(app));
    expect(body.match(/BEGIN:VEVENT/g)?.length).toBeGreaterThan(0);
  });

  it('refuses a missing or wrong token', async () => {
    const app = createApp(await demoBureau(), null, undefined, TOKEN);
    expect((await app.request('/api/calendar.ics')).status).toBe(401);
    expect((await app.request('/api/calendar.ics?token=nope')).status).toBe(401);
    expect((await app.request(`/api/calendar.ics?token=${TOKEN}x`)).status).toBe(401);
  });

  it('answers without a session when sign-in is on, but keeps the rest of the API behind it', async () => {
    const app = createApp(await demoBureau(), AUTH, undefined, TOKEN);

    const feed = await app.request(`/api/calendar.ics?token=${TOKEN}`);
    expect(feed.status).toBe(200);

    const overview = await app.request('/api/overview');
    expect(overview.status).toBe(401);
  });
});

describe('calendar token configuration', () => {
  it('leaves the feed off when the variable is absent', () => {
    expect(loadConfig({}).calendarToken).toBeUndefined();
  });

  it('reads a token of at least 32 characters', () => {
    expect(loadConfig({ BUREAU_CALENDAR_TOKEN: TOKEN }).calendarToken).toBe(TOKEN);
  });

  it('refuses a short token rather than serving a guessable feed', () => {
    expect(() => loadConfig({ BUREAU_CALENDAR_TOKEN: 'short' })).toThrow(/BUREAU_CALENDAR_TOKEN/);
  });
});
