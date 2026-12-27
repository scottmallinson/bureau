import { describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { loadConfig } from '../src/server/config.js';
import { demoBureau } from './helpers.js';

const TOKEN = 'a-calendar-token-that-is-long-enough-to-pass';

async function countEvents(app: ReturnType<typeof createApp>): Promise<number> {
  const overview = (await (await app.request('/api/overview')).json()) as {
    items: Array<{ status: string; scheduledAt?: string }>;
  };
  return overview.items.filter((i) => i.status !== 'draft' && i.scheduledAt).length;
}

describe('calendar feed endpoint', () => {
  it('is off unless a token is configured', async () => {
    const app = createApp(await demoBureau());
    const res = await app.request('/api/calendar.ics?token=anything');
    expect(res.status).toBe(404);
  });

  it('serves the schedule as iCalendar to a request with the token', async () => {
    const app = createApp(await demoBureau(), undefined, TOKEN);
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
    const app = createApp(await demoBureau(), undefined, TOKEN);
    expect((await app.request('/api/calendar.ics')).status).toBe(401);
    expect((await app.request('/api/calendar.ics?token=nope')).status).toBe(401);
    expect((await app.request(`/api/calendar.ics?token=${TOKEN}x`)).status).toBe(401);
  });

  it('keeps writes behind the same-origin guard', async () => {
    const app = createApp(await demoBureau(), undefined, TOKEN);
    const res = await app.request('/api/relationships', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' },
      body: JSON.stringify({ itemIds: [] }),
    });
    expect(res.status).toBe(403);
  });
});

describe('calendar link', () => {
  it('says the feed is off without a token', async () => {
    const res = await createApp(await demoBureau()).request('/api/calendar-link');
    expect(await res.json()).toEqual({ enabled: false });
  });

  it('gives the path to the feed with the token, which the page completes', async () => {
    const res = await createApp(await demoBureau(), undefined, TOKEN).request('/api/calendar-link');
    expect(await res.json()).toEqual({
      enabled: true,
      path: `/api/calendar.ics?token=${TOKEN}`,
    });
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
