import { createHash, timingSafeEqual } from 'node:crypto';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { buildCalendar } from '../core/calendar.js';
import { Bureau, BureauError, errorStatus } from './bureau.js';
import type { IntegrationInput, Integrations } from './integrations.js';

/** Compares digests, so the check takes the same time whatever the guess. */
function tokenMatches(given: string | undefined, expected: string): boolean {
  if (!given) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

function integrationId(id: string): 'ghost' | 'buffer' {
  if (id !== 'ghost' && id !== 'buffer') throw new BureauError(`Unknown integration ${id}`, 404);
  return id;
}

/** Rejects state-changing requests a browser marks as coming from another site. */
const sameOrigin: MiddlewareHandler = async (c, next) => {
  const site = c.req.header('sec-fetch-site');
  const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method);
  if (unsafe && site && site !== 'same-origin' && site !== 'none') {
    return c.json({ error: 'Cross-site request refused' }, 403);
  }
  await next();
};

function body<T>(value: unknown, check: (v: Record<string, unknown>) => T): T {
  if (!value || typeof value !== 'object') throw new BureauError('Expected a JSON object');
  return check(value as Record<string, unknown>);
}

/**
 * The JSON API the desktop app's window talks to. Every route is a thin call
 * into Bureau. The server only listens on loopback, so there is no login.
 */
export function createApi(
  bureau: Bureau,
  integrations?: Integrations,
  calendarToken?: string,
): Hono {
  const api = new Hono();

  api.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    const status = errorStatus(error);
    // Only errors Bureau wrote on purpose reach the browser; anything else is
    // logged here and answered without its message (paths, database errors).
    if (status === 500) {
      console.error(error);
      return c.json({ error: 'Something went wrong. The server log has the details.' }, 500);
    }
    return c.json({ error: error.message }, status as 400);
  });

  // Calendar apps cannot send the app's headers, so the feed answers on its own
  // token from the URL. It is registered before the same-origin guard, which is
  // for writes; the feed is read-only.
  api.get('/calendar.ics', async (c) => {
    if (!calendarToken) {
      return c.json({ error: 'The calendar feed is off.' }, 404);
    }
    if (!tokenMatches(c.req.query('token'), calendarToken)) {
      return c.json({ error: 'Unknown calendar token' }, 401);
    }
    const { items } = await bureau.overview();
    return c.body(buildCalendar(items, { now: new Date() }), 200, {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="bureau.ics"',
      'Cache-Control': 'no-cache',
    });
  });

  api.use('*', sameOrigin);

  api.get('/health', (c) => c.json({ ok: true }));

  // Where the calendar feed is, for the Settings page to show. The path only;
  // the page adds this server's address.
  api.get('/calendar-link', (c) =>
    c.json(
      calendarToken
        ? { enabled: true, path: `/api/calendar.ics?token=${encodeURIComponent(calendarToken)}` }
        : { enabled: false },
    ),
  );

  api.get('/overview', async (c) => c.json(await bureau.overview()));

  api.put('/items/:id/schedule', async (c) => {
    const input = body(await c.req.json().catch(() => null), (v) => {
      if (v.scheduledAt !== null && typeof v.scheduledAt !== 'string') {
        throw new BureauError('scheduledAt must be an ISO date string or null');
      }
      return { scheduledAt: v.scheduledAt as string | null, cascade: v.cascade === true };
    });
    const result = await bureau.reschedule(c.req.param('id'), input.scheduledAt, {
      cascade: input.cascade,
    });
    return c.json(result);
  });

  api.post('/relationships', async (c) => {
    const input = body(await c.req.json().catch(() => null), (v) => {
      if (!Array.isArray(v.itemIds) || !v.itemIds.every((id) => typeof id === 'string')) {
        throw new BureauError('itemIds must be an array of item ids');
      }
      return {
        itemIds: v.itemIds as string[],
        reason: typeof v.reason === 'string' ? v.reason : undefined,
      };
    });
    return c.json(await bureau.link(input.itemIds, input.reason), 201);
  });

  api.delete('/relationships/:id', async (c) => {
    await bureau.unlink(c.req.param('id'));
    return c.body(null, 204);
  });

  api.put('/channels/:id/followers', async (c) => {
    const input = body(await c.req.json().catch(() => null), (v) => {
      if (v.followers !== null && typeof v.followers !== 'number') {
        throw new BureauError('followers must be a number or null');
      }
      return v.followers as number | null;
    });
    await bureau.setFollowers(c.req.param('id'), input);
    return c.body(null, 204);
  });

  api.get('/analytics', async (c) => {
    const options: { from?: string; to?: string; refresh?: boolean } = {};
    const from = c.req.query('from');
    const to = c.req.query('to');
    if (from) options.from = from;
    if (to) options.to = to;
    if (c.req.query('refresh') === '1') options.refresh = true;
    return c.json(await bureau.analytics(options));
  });

  api.get('/analytics/history', async (c) => c.json(await bureau.history()));

  api.get('/changes', async (c) => c.json(await bureau.recentChanges()));

  // Settings: connecting Ghost and Buffer from the app. Keys go in, never out.
  if (integrations) {
    const input = async (c: Context): Promise<IntegrationInput> => {
      const id = integrationId(c.req.param('id') ?? '');
      return body(await c.req.json().catch(() => null), (v) => ({ ...v, id }) as IntegrationInput);
    };

    api.get('/settings/integrations', async (c) => c.json(await integrations.status()));

    api.put('/settings/integrations/:id', async (c) => {
      return c.json(await integrations.save(await input(c)));
    });

    api.delete('/settings/integrations/:id', async (c) => {
      return c.json(await integrations.clear(integrationId(c.req.param('id'))));
    });

    api.post('/settings/integrations/:id/test', async (c) => {
      return c.json(await integrations.test(await input(c)));
    });
  }

  return api;
}

export function createApp(
  bureau: Bureau,
  integrations?: Integrations,
  calendarToken?: string,
): Hono {
  const app = new Hono();
  app.route('/api', createApi(bureau, integrations, calendarToken));
  return app;
}
