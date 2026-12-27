import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { existsSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { Hono } from 'hono';
import { createApp } from './app.js';
import type { Config } from './config.js';
import type { SecretBox } from './integrations.js';
import { createServices } from './setup.js';

export interface ServeOptions {
  /** The built UI to serve next to the API, when it exists. */
  webRoot?: string;
  secrets?: SecretBox;
  /** How live providers make requests. The desktop app passes Chromium's, see `main.ts`. */
  fetch?: typeof fetch;
  /**
   * The calendar feed's token. The desktop app passes one it keeps in its data
   * folder; otherwise the `BUREAU_CALENDAR_TOKEN` setting is used.
   */
  calendarToken?: string;
  /**
   * Answer only requests addressed to this server by its loopback address, so
   * a web page cannot reach it by pointing its own domain at 127.0.0.1 (DNS
   * rebinding). The desktop app turns this on; `npm run dev` cannot, because
   * Vite's proxy forwards its own Host header.
   */
  loopbackHostOnly?: boolean;
}

const LOOPBACK_NAMES = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** True when a Host header names this machine, whatever port it carries. */
export function isLoopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  try {
    return LOOPBACK_NAMES.has(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

/** Starts Bureau's HTTP server and resolves once it is listening. */
export function serveBureau(
  config: Config,
  options: ServeOptions = {},
): Promise<{ port: number; close: () => Promise<void> }> {
  const { bureau, integrations } = createServices(config, {
    secrets: options.secrets,
    fetch: options.fetch,
  });
  const app = new Hono();
  let port = config.port;

  if (options.loopbackHostOnly) {
    app.use('*', async (c, next) => {
      const host = c.req.header('host');
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
        return c.text('Unknown host', 421);
      }
      await next();
    });
  } else {
    // Without a login, anyone who can reach the port can read and change the
    // schedule, so answer only to loopback names. Checking the name, not the
    // port, lets Vite's dev proxy through (it keeps the browser's Host).
    app.use('*', async (c, next) => {
      if (!isLoopbackHost(c.req.header('host'))) return c.text('Unknown host', 421);
      await next();
    });
  }

  app.route('/', createApp(bureau, integrations, options.calendarToken ?? config.calendarToken));

  // In production the built UI is served from the same origin as the API. In
  // development Vite serves it and proxies /api here.
  if (options.webRoot && existsSync(options.webRoot)) {
    app.use('/*', serveStatic({ root: options.webRoot }));
    app.get('*', serveStatic({ root: options.webRoot, path: 'index.html' }));
  }

  return new Promise((resolve, reject) => {
    const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, () => {
      port = (server.address() as AddressInfo).port;
      resolve({
        port,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
    server.once('error', reject);
  });
}
