import { compareTimes } from '../core/order.js';
import { buildAnalytics, engagementsOf, viewsOf, type AnalyticsReport } from '../core/analytics.js';
import { buildStories, detectLinks, pairKey, suggestLinks } from '../core/relationships.js';
import type {
  Channel,
  ChannelStats,
  ItemMetrics,
  ProviderId,
  QueueItem,
  Relationship,
  RelationshipSuggestion,
  ScheduleChange,
  LegacySnapshot,
  Snapshot,
  Story,
} from '../core/types.js';
import { MockBufferProvider } from './providers/mock.js';
import { ProviderError, type Provider } from './providers/types.js';
import type { Storage, Store } from './store.js';

export interface BureauState {
  version: 1;
  /** Links people made or confirmed. */
  manual: Relationship[];
  /** Pair keys of detected links or suggestions people rejected. */
  dismissed: string[];
  /** Hand-entered follower counts, by channel id. */
  followers: Record<string, { value: number; updatedAt: string }>;
  /** Read once and moved to the snapshots document; see `migrateSnapshots`. */
  snapshots?: LegacySnapshot[];
  changes: Array<ScheduleChange & { at: string }>;
  demoFollowersSeeded?: boolean;
}

function initialState(): BureauState {
  return { version: 1, manual: [], dismissed: [], followers: {}, changes: [] };
}

/** History points, kept in their own document so that reading the schedule stays small. */
interface SnapshotState {
  version: 1;
  points: Snapshot[];
}

type LoadedItems = Omit<Overview, 'stories' | 'suggestions'>;

export interface Overview {
  providers: Array<{ id: ProviderId; mode: 'live' | 'mock'; error?: string }>;
  channels: Channel[];
  items: QueueItem[];
  stories: Story[];
  suggestions: RelationshipSuggestion[];
}

export interface RescheduleResult {
  changes: ScheduleChange[];
  skipped: Array<{ itemId: string; reason: string }>;
}

export class BureauError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = 'BureauError';
  }
}

/**
 * Where Bureau gets its providers. A fixed list, or a function for when they
 * can change while it runs, as they do when someone connects Ghost or Buffer
 * in Settings. A function should return the same array until something
 * changes: a new array is what tells Bureau to drop what it cached.
 */
export type ProviderSource = Provider[] | (() => Promise<Provider[]>);

const ITEMS_TTL_MS = 30_000;
const METRICS_TTL_MS = 5 * 60_000;
const SNAPSHOT_EVERY_MS = 60 * 60_000;
/** Kept for as long as the history view looks back: the default `historyDays`. */
const SNAPSHOT_RETAIN_MS = 90 * 86_400_000;
const MAX_CHANGES = 200;
const MIN_LEAD_MS = 60_000;

/**
 * The application service: one place that combines the providers with
 * Bureau's own state (manual links, follower counts, snapshots). The HTTP API
 * and the MCP server are both thin layers over this.
 */
export class Bureau {
  private readonly store: Store<BureauState>;
  private readonly snapshots: Store<SnapshotState>;
  private itemsCache: { at: number; value: Omit<Overview, 'stories' | 'suggestions'> } | undefined;
  private metricsCache: { at: number; metrics: ItemMetrics[]; stats: ChannelStats[] } | undefined;
  private current: Provider[] | undefined;
  /** The read in progress, so concurrent requests share one round of provider calls. */
  private reading: { providers: Provider[]; value: Promise<LoadedItems> } | undefined;

  constructor(
    private readonly source: ProviderSource,
    storage: Storage,
    private readonly options: { historyDays?: number; now?: () => Date } = {},
  ) {
    this.store = storage('bureau', initialState);
    this.snapshots = storage('snapshots', () => ({ version: 1, points: [] }));
  }

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  /** The providers in use, dropping caches when they have changed. */
  private async providers(): Promise<Provider[]> {
    const providers = Array.isArray(this.source) ? this.source : await this.source();
    if (providers !== this.current) {
      this.current = providers;
      this.itemsCache = undefined;
      this.metricsCache = undefined;
    }
    return providers;
  }

  private async provider(id: ProviderId): Promise<Provider> {
    const provider = (await this.providers()).find((p) => p.id === id);
    if (!provider) throw new BureauError(`No ${id} provider configured`, 404);
    return provider;
  }

  invalidate(): void {
    this.itemsCache = undefined;
    // A read already in flight may predate the change, so later requests start their own.
    this.reading = undefined;
  }

  private async load(): Promise<LoadedItems> {
    // Providers first: a change of provider empties the cache.
    const providers = await this.providers();
    if (this.itemsCache && Date.now() - this.itemsCache.at < ITEMS_TTL_MS) {
      return this.itemsCache.value;
    }
    // Buffer counts every request against a shared quota, so a burst of
    // requests on a cold cache waits for one read instead of making its own.
    if (this.reading?.providers !== providers) {
      const value = this.fetchItems(providers);
      this.reading = { providers, value };
      void value
        .finally(() => {
          if (this.reading?.value === value) this.reading = undefined;
        })
        .catch(() => undefined);
    }
    return this.reading.value;
  }

  private async fetchItems(providers: Provider[]): Promise<LoadedItems> {
    const since = new Date(this.now().getTime() - (this.options.historyDays ?? 90) * 86_400_000);
    const results = await Promise.all(
      providers.map(async (provider) => {
        try {
          const [channels, items] = await Promise.all([
            provider.listChannels(),
            provider.listItems(since),
          ]);
          return { provider, channels, items };
        } catch (error) {
          return { provider, channels: [], items: [], error: (error as Error).message };
        }
      }),
    );
    const value = {
      providers: results.map(({ provider, error }) => ({
        id: provider.id,
        mode: provider.mode,
        ...(error ? { error } : {}),
      })),
      channels: results.flatMap((r) => r.channels),
      items: results
        .flatMap((r) => r.items)
        .sort((a, b) => compareTimes(a.scheduledAt, b.scheduledAt)),
    };
    // Only cache a read that still matches the providers in use.
    if (this.current === providers) this.itemsCache = { at: Date.now(), value };
    return value;
  }

  private relationshipsFor(items: QueueItem[], state: BureauState): Relationship[] {
    const dismissed = new Set(state.dismissed);
    const auto = detectLinks(items).filter(
      (rel) => !dismissed.has(pairKey(rel.itemIds[0]!, rel.itemIds[1]!)),
    );
    return [...auto, ...state.manual];
  }

  async overview(): Promise<Overview> {
    const [base, state] = await Promise.all([this.load(), this.store.read()]);
    const relationships = this.relationshipsFor(base.items, state);
    const stories = buildStories(base.items, relationships);
    const storyOf = new Map<string, string>();
    for (const story of stories) for (const id of story.itemIds) storyOf.set(id, story.id);
    const suggestions = suggestLinks(
      base.items,
      (a, b) => storyOf.get(a) !== undefined && storyOf.get(a) === storyOf.get(b),
      new Set(state.dismissed),
    );
    return { ...base, stories, suggestions };
  }

  async item(itemId: string): Promise<QueueItem> {
    const { items } = await this.load();
    const item = items.find((i) => i.id === itemId);
    if (!item) throw new BureauError(`Unknown item ${itemId}`, 404);
    return item;
  }

  /**
   * Sets, moves or clears an item's publishing time. With `cascade`, the other
   * scheduled items in the same story move by the same amount, so a LinkedIn
   * post that went out two hours after its article still does.
   */
  async reschedule(
    itemId: string,
    at: string | null,
    options: { cascade?: boolean } = {},
  ): Promise<RescheduleResult> {
    const overview = await this.overview();
    const item = overview.items.find((i) => i.id === itemId);
    if (!item) throw new BureauError(`Unknown item ${itemId}`, 404);
    if (!item.reschedulable)
      throw new BureauError(`${item.title} can no longer be rescheduled`, 409);

    let target: string | null = null;
    if (at !== null) {
      const parsed = Date.parse(at);
      if (Number.isNaN(parsed)) throw new BureauError(`Not a date: ${at}`);
      if (parsed < this.now().getTime() + MIN_LEAD_MS) {
        throw new BureauError('Publishing times must be at least a minute in the future');
      }
      target = new Date(parsed).toISOString();
    }

    const result: RescheduleResult = { changes: [], skipped: [] };
    const apply = async (subject: QueueItem, to: string | null) => {
      const updated = await (await this.provider(subject.provider)).setSchedule(subject.id, to);
      const change: ScheduleChange = { itemId: subject.id };
      if (subject.scheduledAt) change.from = subject.scheduledAt;
      if (updated.scheduledAt) change.to = updated.scheduledAt;
      result.changes.push(change);
    };

    try {
      await apply(item, target);

      if (options.cascade && target !== null && item.scheduledAt) {
        const delta = Date.parse(target) - Date.parse(item.scheduledAt);
        const story = overview.stories.find((s) => s.itemIds.includes(item.id));
        for (const id of story?.itemIds ?? []) {
          if (id === item.id || delta === 0) continue;
          const other = overview.items.find((i) => i.id === id);
          if (!other) continue;
          if (other.status !== 'scheduled' || !other.scheduledAt || !other.reschedulable) {
            result.skipped.push({ itemId: id, reason: 'not scheduled' });
            continue;
          }
          const moved = Date.parse(other.scheduledAt) + delta;
          if (moved < this.now().getTime() + MIN_LEAD_MS) {
            result.skipped.push({ itemId: id, reason: 'would move into the past' });
            continue;
          }
          try {
            await apply(other, new Date(moved).toISOString());
          } catch (error) {
            result.skipped.push({ itemId: id, reason: (error as Error).message });
          }
        }
      }
    } finally {
      this.invalidate();
      if (result.changes.length) {
        const stamp = this.now().toISOString();
        await this.store.update((state) => {
          state.changes.push(...result.changes.map((c) => ({ ...c, at: stamp })));
          state.changes = state.changes.slice(-MAX_CHANGES);
        });
      }
    }

    return result;
  }

  async link(itemIds: string[], reason = 'Linked by hand'): Promise<Relationship> {
    const unique = [...new Set(itemIds)];
    if (unique.length < 2) throw new BureauError('A link needs at least two items');
    const { items } = await this.load();
    for (const id of unique) {
      if (!items.some((i) => i.id === id)) throw new BureauError(`Unknown item ${id}`, 404);
    }
    const relationship: Relationship = {
      id: `manual:${crypto.randomUUID()}`,
      itemIds: unique,
      source: 'manual',
      reason,
    };
    await this.store.update((state) => {
      const pairs = new Set<string>();
      for (const a of unique) for (const b of unique) if (a !== b) pairs.add(pairKey(a, b));
      state.dismissed = state.dismissed.filter((key) => !pairs.has(key));
      state.manual.push(relationship);
    });
    return relationship;
  }

  /** Removes a manual link, or rejects a detected one so it stays gone. */
  async unlink(relationshipId: string): Promise<void> {
    if (relationshipId.startsWith('manual:')) {
      const removed = await this.store.update((state) => {
        const before = state.manual.length;
        state.manual = state.manual.filter((rel) => rel.id !== relationshipId);
        return before !== state.manual.length;
      });
      if (!removed) throw new BureauError(`Unknown relationship ${relationshipId}`, 404);
      return;
    }
    const match = /^(?:auto|suggest):(.+)\|(.+)$/.exec(relationshipId);
    if (!match) throw new BureauError(`Unknown relationship ${relationshipId}`, 404);
    const key = pairKey(match[1]!, match[2]!);
    await this.store.update((state) => {
      if (!state.dismissed.includes(key)) state.dismissed.push(key);
    });
  }

  async setFollowers(channelId: string, value: number | null): Promise<void> {
    const { channels } = await this.load();
    if (!channels.some((c) => c.id === channelId))
      throw new BureauError(`Unknown channel ${channelId}`, 404);
    if (value !== null && (!Number.isInteger(value) || value < 0)) {
      throw new BureauError('Followers must be a whole number, zero or more');
    }
    await this.store.update((state) => {
      if (value === null) delete state.followers[channelId];
      else state.followers[channelId] = { value, updatedAt: this.now().toISOString() };
    });
    if (this.metricsCache) this.metricsCache.at = 0;
  }

  async channelStats(): Promise<ChannelStats[]> {
    const { stats } = await this.metrics(false);
    return stats;
  }

  private async metrics(
    refresh: boolean,
  ): Promise<{ metrics: ItemMetrics[]; stats: ChannelStats[]; fetchedAt: string }> {
    const { items, channels } = await this.load();
    const providers = await this.providers();
    await this.seedDemoFollowers();
    await this.migrateIfNeeded();
    const state = await this.store.read();

    if (refresh || !this.metricsCache || Date.now() - this.metricsCache.at > METRICS_TTL_MS) {
      const fetched = await Promise.all(
        providers.map(async (provider) => {
          const own = channels.filter((c) => c.provider === provider.id);
          const [metrics, stats] = await Promise.all([
            provider.fetchMetrics(items.filter((i) => i.provider === provider.id)).catch(() => []),
            provider.fetchChannelStats(own).catch(() => []),
          ]);
          return { metrics, stats };
        }),
      );
      this.metricsCache = {
        at: Date.now(),
        metrics: fetched.flatMap((f) => f.metrics),
        stats: fetched.flatMap((f) => f.stats),
      };
    }

    // Hand-entered counts win: someone typed them on purpose.
    const apiStats = new Map(this.metricsCache.stats.map((s) => [s.channelId, s]));
    const stats: ChannelStats[] = channels.map((channel) => {
      const manual = state.followers[channel.id];
      if (manual) {
        return {
          channelId: channel.id,
          followers: manual.value,
          followersSource: 'manual',
          updatedAt: manual.updatedAt,
        };
      }
      return apiStats.get(channel.id) ?? { channelId: channel.id };
    });

    const last = (await this.snapshots.read()).points.at(-1);
    if (refresh || !last || Date.now() - Date.parse(last.takenAt) > SNAPSHOT_EVERY_MS) {
      const { metrics } = this.metricsCache;
      const snapshot: Snapshot = {
        takenAt: this.now().toISOString(),
        channels: stats,
        views: metrics.reduce((sum, m) => sum + viewsOf(m.metrics), 0),
        engagements: metrics.reduce((sum, m) => sum + engagementsOf(m.metrics), 0),
      };
      await this.snapshots.update((doc) => {
        doc.points = this.retained([...doc.points, snapshot]);
      });
    }

    return {
      metrics: this.metricsCache.metrics,
      stats,
      fetchedAt: new Date(this.metricsCache.at).toISOString(),
    };
  }

  /** Drops points older than the history window; the caller writes the result. */
  private retained(points: Snapshot[]): Snapshot[] {
    const cutoff = this.now().getTime() - SNAPSHOT_RETAIN_MS;
    return points.filter((point) => Date.parse(point.takenAt) >= cutoff);
  }

  /**
   * Moves snapshots written by earlier versions out of the state document, keeping
   * only their totals, so every read of the schedule stops loading them. Points
   * already moved are skipped, which makes an interrupted move safe to repeat.
   */
  private async migrateSnapshots(legacy: LegacySnapshot[]): Promise<void> {
    await this.snapshots.update((doc) => {
      const known = new Set(doc.points.map((point) => point.takenAt));
      for (const old of legacy) {
        if (known.has(old.takenAt)) continue;
        doc.points.push({
          takenAt: old.takenAt,
          channels: old.channels,
          views: old.items.reduce((sum, i) => sum + viewsOf(i.metrics), 0),
          engagements: old.items.reduce((sum, i) => sum + engagementsOf(i.metrics), 0),
        });
      }
      doc.points.sort((a, b) => Date.parse(a.takenAt) - Date.parse(b.takenAt));
      doc.points = this.retained(doc.points);
    });
    await this.store.update((state) => {
      delete state.snapshots;
    });
  }

  private async migrateIfNeeded(): Promise<void> {
    const state = await this.store.read();
    if (state.snapshots?.length) await this.migrateSnapshots(state.snapshots);
  }

  private async seedDemoFollowers(): Promise<void> {
    const mock = (await this.providers()).find(
      (p): p is MockBufferProvider => p instanceof MockBufferProvider,
    );
    if (!mock) return;
    const state = await this.store.read();
    if (state.demoFollowersSeeded) return;
    const demo = await mock.demoFollowers();
    await this.store.update((s) => {
      for (const [channelId, value] of Object.entries(demo)) {
        s.followers[channelId] ??= { value, updatedAt: this.now().toISOString() };
      }
      s.demoFollowersSeeded = true;
    });
  }

  async analytics(
    options: { from?: string; to?: string; refresh?: boolean } = {},
  ): Promise<AnalyticsReport & { channels: Channel[]; stats: ChannelStats[]; fetchedAt: string }> {
    const overview = await this.overview();
    const { metrics, stats, fetchedAt } = await this.metrics(options.refresh ?? false);
    const input: Parameters<typeof buildAnalytics>[0] = {
      items: overview.items,
      metrics,
      channels: overview.channels,
      stats,
      stories: overview.stories,
    };
    if (options.from) input.from = options.from;
    if (options.to) input.to = options.to;
    return { ...buildAnalytics(input), channels: overview.channels, stats, fetchedAt };
  }

  /** Follower and reach history from stored snapshots, oldest first. */
  async history(): Promise<
    Array<{
      takenAt: string;
      followers: Record<string, number>;
      views: number;
      engagements: number;
    }>
  > {
    await this.migrateIfNeeded();
    const { points } = await this.snapshots.read();
    return points.map((point) => ({
      takenAt: point.takenAt,
      followers: Object.fromEntries(
        point.channels
          .filter((c) => c.followers !== undefined)
          .map((c) => [c.channelId, c.followers!]),
      ),
      views: point.views,
      engagements: point.engagements,
    }));
  }

  async recentChanges(): Promise<BureauState['changes']> {
    return (await this.store.read()).changes.slice().reverse();
  }
}

export function errorStatus(error: unknown): number {
  if (error instanceof BureauError) return error.status;
  if (error instanceof ProviderError) return error.status;
  return 500;
}
