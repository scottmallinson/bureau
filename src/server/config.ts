import { resolve } from 'node:path';

export interface GhostConfig {
  /** The site's URL, e.g. https://example.com. */
  url: string;
  /** Admin API key from a custom integration: `<id>:<secret>`. */
  adminApiKey: string;
}

export interface BufferConfig {
  apiUrl: string;
  apiKey: string;
  organizationId: string;
}

export const DEFAULT_BUFFER_API_URL = 'https://api.buffer.com';

export interface Config {
  port: number;
  /** Always loopback: Bureau has no login, so nothing beyond this machine may reach it. */
  host: '127.0.0.1';
  /** Where Bureau keeps its state: settings, relationships, analytics snapshots. */
  dataDir: string;
  /** Set from the environment. Absent means settings saved in the app apply, or mock data. */
  ghost?: GhostConfig;
  /** Set from the environment. Absent means settings saved in the app apply, or mock data. */
  buffer?: BufferConfig;
  /** `BUREAU_MOCK` is set: both integrations run on mock data whatever is configured. */
  forceMock: boolean;
  /** How far back to load published items, in days. */
  historyDays: number;
  /** Unlocks the calendar feed at `/api/calendar.ics`. Absent leaves the feed off. */
  calendarToken?: string;
}

/**
 * Reads configuration from the environment.
 *
 * Each integration is independent: set Ghost's two variables and leave
 * Buffer's empty, and Bureau talks to your real Ghost site next to a mocked
 * Buffer. Integrations the environment leaves out can be set up in the app's
 * Settings instead (see `integrations.ts`). `BUREAU_MOCK=1` forces both to
 * mock data regardless.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const forceMock = env.BUREAU_MOCK === '1' || env.BUREAU_MOCK === 'true';

  const config: Config = {
    port: Number(env.PORT ?? 8787),
    host: '127.0.0.1',
    dataDir: resolve(env.BUREAU_DATA_DIR ?? 'data'),
    historyDays: Number(env.BUREAU_HISTORY_DAYS ?? 90),
    forceMock,
  };

  if (!forceMock && env.GHOST_ADMIN_API_URL && env.GHOST_ADMIN_API_KEY) {
    config.ghost = {
      url: env.GHOST_ADMIN_API_URL.replace(/\/+$/, ''),
      adminApiKey: env.GHOST_ADMIN_API_KEY,
    };
  }

  if (!forceMock && env.BUFFER_API_KEY && env.BUFFER_ORGANIZATION_ID) {
    config.buffer = {
      apiUrl: env.BUFFER_API_URL ?? DEFAULT_BUFFER_API_URL,
      apiKey: env.BUFFER_API_KEY,
      organizationId: env.BUFFER_ORGANIZATION_ID,
    };
  }

  const calendarToken = env.BUREAU_CALENDAR_TOKEN ?? '';
  if (calendarToken) {
    if (calendarToken.length < MIN_CALENDAR_TOKEN) {
      throw new Error(
        `BUREAU_CALENDAR_TOKEN must be at least ${MIN_CALENDAR_TOKEN} characters (try: openssl rand -hex 32)`,
      );
    }
    config.calendarToken = calendarToken;
  }

  return config;
}

const MIN_CALENDAR_TOKEN = 32;
