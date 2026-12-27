import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { Bureau } from '../src/server/bureau.js';
import { loadConfig } from '../src/server/config.js';
import { Integrations } from '../src/server/integrations.js';
import { MockBufferProvider, MockGhostProvider } from '../src/server/providers/mock.js';
import { fileStorage } from '../src/server/store.js';
import { fakeFetch, tempDir } from './helpers.js';

const KEY = 'buf_saved_key_1234';

/** A Buffer GraphQL stand-in: channels for the channel query, an empty queue otherwise. */
function bufferApi() {
  return fakeFetch((_url, init) => {
    const query = String(JSON.parse(String(init.body)).query);
    if (query.includes('channels(')) {
      return { data: { channels: [{ id: 'c1', name: 'LI', service: 'linkedin' }] } };
    }
    return { data: { posts: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } } } };
  });
}

async function setup(env: NodeJS.ProcessEnv = {}) {
  const dataDir = await tempDir();
  const config = loadConfig({ ...env, BUREAU_DATA_DIR: dataDir });
  const storage = fileStorage(dataDir);
  const api = bufferApi();
  const integrations = new Integrations(config, storage, { fetch: api.fetch });
  const bureau = new Bureau(
    [new MockGhostProvider(storage), new MockBufferProvider(storage)],
    storage,
  );
  return { app: createApp(bureau, null, integrations), integrations, api, dataDir };
}

const json = (body: unknown) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

describe('Buffer endpoint', () => {
  it('refuses a Settings test aimed at another host, so the saved key is never sent there', async () => {
    const { app, api } = await setup();
    await app.request('/api/settings/integrations/buffer', {
      ...json({ apiKey: KEY, organizationId: 'org_1' }),
      method: 'PUT',
    });

    const probe = await app.request(
      '/api/settings/integrations/buffer/test',
      json({ apiKey: '', organizationId: 'org_1', apiUrl: 'https://attacker.example' }),
    );

    expect(probe.status).toBe(400);
    expect(((await probe.json()) as { error: string }).error).toMatch(/fixed/);
    expect(api.calls).toHaveLength(0);
  });

  it('accepts the default endpoint typed back into Settings', async () => {
    const { app, api } = await setup();
    const probe = await app.request(
      '/api/settings/integrations/buffer/test',
      json({ apiKey: KEY, organizationId: 'org_1', apiUrl: 'https://api.buffer.com/' }),
    );
    expect(probe.status).toBe(200);
    expect(api.calls[0]!.url).toBe('https://api.buffer.com');
  });

  it('ignores an endpoint saved by an older version and uses Buffer', async () => {
    const { integrations, api, dataDir } = await setup();
    await writeFile(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        version: 1,
        buffer: { apiKey: KEY, organizationId: 'org_1', apiUrl: 'https://attacker.example' },
      }),
    );

    const [, buffer] = await integrations.providers();
    await buffer!.listChannels();

    expect(api.calls[0]!.url).toBe('https://api.buffer.com');
  });

  it('uses BUFFER_API_URL from the environment when it is set', async () => {
    const { integrations, api } = await setup({
      BUFFER_API_KEY: KEY,
      BUFFER_ORGANIZATION_ID: 'org_1',
      BUFFER_API_URL: 'https://buffer.internal.example',
    });
    const [, buffer] = await integrations.providers();
    await buffer!.listChannels();
    expect(api.calls[0]!.url).toBe('https://buffer.internal.example');
  });
});
