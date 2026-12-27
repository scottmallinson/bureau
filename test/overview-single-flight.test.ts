import { describe, expect, it } from 'vitest';
import { Bureau } from '../src/server/bureau.js';
import type { Provider } from '../src/server/providers/types.js';
import { fileStorage } from '../src/server/store.js';
import { tempDir } from './helpers.js';

/** A provider that takes a moment per call and counts them. */
function slowProvider() {
  let calls = 0;
  const wait = () => new Promise((resolve) => setTimeout(resolve, 20));
  const provider: Provider = {
    id: 'buffer',
    mode: 'live',
    async listChannels() {
      calls += 1;
      await wait();
      return [{ id: 'buffer:li', provider: 'buffer', platform: 'linkedin', name: 'LI' }];
    },
    async listItems() {
      calls += 1;
      await wait();
      return [];
    },
    async setSchedule() {
      throw new Error('unused');
    },
    async fetchMetrics() {
      return [];
    },
    async fetchChannelStats() {
      return [];
    },
  };
  return { provider, calls: () => calls };
}

describe('overview reads', () => {
  it('share one round of provider calls when requests arrive together', async () => {
    const counter = slowProvider();
    const bureau = new Bureau([counter.provider], fileStorage(await tempDir()));

    const overviews = await Promise.all(Array.from({ length: 10 }, () => bureau.overview()));

    expect(counter.calls()).toBe(2); // listChannels and listItems, once
    expect(overviews.every((o) => o.channels.length === 1)).toBe(true);
  });

  it('starts a fresh read after a change, even while one is in flight', async () => {
    const counter = slowProvider();
    const bureau = new Bureau([counter.provider], fileStorage(await tempDir()));

    const first = bureau.overview();
    await new Promise((resolve) => setTimeout(resolve, 5)); // its provider calls have started
    bureau.invalidate();
    await bureau.overview();
    await first;

    expect(counter.calls()).toBe(4);
  });
});
