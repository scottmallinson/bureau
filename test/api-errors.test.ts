import { describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { Bureau, BureauError } from '../src/server/bureau.js';
import { MockBufferProvider, MockGhostProvider } from '../src/server/providers/mock.js';
import { fileStorage } from '../src/server/store.js';
import { tempDir } from './helpers.js';

async function appWith(overview: () => Promise<never>) {
  const storage = fileStorage(await tempDir());
  const bureau = new Bureau(
    [new MockGhostProvider(storage), new MockBufferProvider(storage)],
    storage,
  );
  bureau.overview = overview;
  return createApp(bureau, null);
}

describe('API errors', () => {
  it('does not send internal error text to the browser', async () => {
    const app = await appWith(async () => {
      throw new Error('ENOENT: no such file, open /home/owner/data/bureau.json');
    });
    const response = await app.request('/api/overview');
    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: string };
    expect(body.error).not.toContain('/home/owner');
  });

  it('still shows the message of a refusal Bureau chose to make', async () => {
    const app = await appWith(async () => {
      throw new BureauError('Unknown item ghost:x', 404);
    });
    const response = await app.request('/api/overview');
    expect(response.status).toBe(404);
    expect(((await response.json()) as { error: string }).error).toBe('Unknown item ghost:x');
  });
});
