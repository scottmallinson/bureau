// Proof of concept: concurrent cold reads of the overview each call the
// providers, because load() has no in-flight de-duplication. Buffer counts
// every request against a shared quota (see Dispatch's client), so this is
// the request multiplier that matters.
import { describe, expect, it } from 'vitest';
import { Bureau } from '../src/server/bureau.js';
import type { Provider } from '../src/server/providers/types.js';
import { fileStorage } from '../src/server/store.js';
import { tempDir } from './helpers.js';

function countingProvider() {
  let calls = 0;
  const provider: Provider = {
    id: 'buffer',
    mode: 'live',
    async listChannels() {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 20)); // a real round trip
      return [{ id: 'buffer:li', provider: 'buffer', platform: 'linkedin', name: 'LI' }];
    },
    async listItems() {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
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

describe('PoC: overview under concurrent load', () => {
  it('makes one provider round per concurrent request when the cache is cold', async () => {
    const dir = await tempDir();
    const counter = countingProvider();
    const bureau = new Bureau([counter.provider], fileStorage(dir));

    await Promise.all(Array.from({ length: 10 }, () => bureau.overview()));

    // Today: 10 requests x 2 provider calls = 20. With single-flight it would be 2.
    expect(counter.calls()).toBe(20);
  });
});
