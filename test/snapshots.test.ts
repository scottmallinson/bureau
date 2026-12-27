import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Bureau } from '../src/server/bureau.js';
import { MockBufferProvider, MockGhostProvider } from '../src/server/providers/mock.js';
import { fileStorage } from '../src/server/store.js';
import { NOW, tempDir } from './helpers.js';

const DAY = 86_400_000;

function bureauIn(dir: string, clock: { at: Date }) {
  const storage = fileStorage(dir);
  const now = () => clock.at;
  return new Bureau(
    [new MockGhostProvider(storage, now), new MockBufferProvider(storage, now)],
    storage,
    { now, historyDays: 90 },
  );
}

const legacyState = (snapshots: unknown[]) => ({
  version: 1,
  manual: [],
  dismissed: [],
  followers: {},
  changes: [],
  snapshots,
});

describe('snapshot history', () => {
  it('moves earlier snapshots out of the state document, keeping their totals', async () => {
    const dir = await tempDir();
    await writeFile(
      join(dir, 'bureau.json'),
      JSON.stringify(
        legacyState([
          {
            takenAt: '2026-03-01T10:00:00.000Z',
            channels: [{ channelId: 'ghost:site', followers: 40, followersSource: 'api' }],
            items: [
              { itemId: 'ghost:a', metrics: { views: 10, reactions: 2 } },
              { itemId: 'buffer:b', metrics: { impressions: 5, reactions: 1 } },
            ],
          },
        ]),
      ),
    );
    const bureau = bureauIn(dir, { at: NOW });

    const history = await bureau.history();

    expect(history).toEqual([
      {
        takenAt: '2026-03-01T10:00:00.000Z',
        followers: { 'ghost:site': 40 },
        views: 15,
        engagements: 3,
      },
    ]);
    const state = JSON.parse(await readFile(join(dir, 'bureau.json'), 'utf8'));
    expect(state.snapshots).toBeUndefined();
  });

  it('does not duplicate a point when a move is repeated', async () => {
    const dir = await tempDir();
    const legacy = legacyState([{ takenAt: '2026-03-01T10:00:00.000Z', channels: [], items: [] }]);
    await writeFile(join(dir, 'bureau.json'), JSON.stringify(legacy));
    const bureau = bureauIn(dir, { at: NOW });
    await bureau.history();

    await writeFile(join(dir, 'bureau.json'), JSON.stringify(legacy));
    expect(await bureau.history()).toHaveLength(1);
  });

  it('drops points older than the history window when the next one is written', async () => {
    const dir = await tempDir();
    const clock = { at: NOW };
    const bureau = bureauIn(dir, clock);
    await bureau.analytics({ refresh: true });

    clock.at = new Date(NOW.getTime() + 100 * DAY);
    await bureau.analytics({ refresh: true });

    const history = await bureau.history();
    expect(history).toHaveLength(1);
    expect(history[0]!.takenAt).toBe(clock.at.toISOString());
  });
});
