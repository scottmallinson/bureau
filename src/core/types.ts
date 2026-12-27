/**
 * Bureau's domain model.
 *
 * Everything the UI, the HTTP API and the MCP server exchange is one of these
 * shapes. Providers (Ghost, Buffer) translate their own payloads into them, so
 * nothing above the provider layer knows which service an item came from beyond
 * the `provider` and `platform` fields.
 */

/** The service Bureau talks to. One provider can publish to many platforms. */
export type ProviderId = 'ghost' | 'buffer';

/** Where an item actually appears to readers. */
export type Platform =
  | 'ghost'
  | 'linkedin'
  | 'twitter'
  | 'mastodon'
  | 'bluesky'
  | 'threads'
  | 'facebook'
  | 'instagram'
  | 'other';

export type ItemStatus = 'draft' | 'scheduled' | 'published' | 'failed';

export interface Channel {
  /** Globally unique: `<provider>:<external id>`. */
  id: string;
  provider: ProviderId;
  platform: Platform;
  name: string;
  /** A link to the channel's public profile or site, when known. */
  url?: string;
}

export interface QueueItem {
  /** Globally unique: `<provider>:<external id>`. */
  id: string;
  provider: ProviderId;
  platform: Platform;
  channelId: string;
  title: string;
  /** A short plain-text preview of the body. */
  excerpt: string;
  status: ItemStatus;
  /** ISO timestamp the item is (or was) due to publish. Absent when unscheduled. */
  scheduledAt?: string;
  /** ISO timestamp the item actually went out. */
  publishedAt?: string;
  /** The item's own public URL once published (or its preview URL). */
  url?: string;
  /**
   * Links the item points at: a social post's shared article, for instance.
   * Relationship detection reads these.
   */
  links: string[];
  /** For Ghost posts: the slug the post will publish at. */
  slug?: string;
  /** Whether Bureau may change this item's publishing time. */
  reschedulable: boolean;
}

/**
 * Metrics normalised across platforms. Every field is optional because no
 * platform reports all of them; an absent field means "not reported", which is
 * different from zero and is kept distinct all the way to the UI.
 */
export interface NormalisedMetrics {
  /** Page views on Ghost; views or impressions on social platforms. */
  views?: number;
  impressions?: number;
  reach?: number;
  reactions?: number;
  comments?: number;
  shares?: number;
  clicks?: number;
  saves?: number;
  /** Followers gained from this item. */
  follows?: number;
  emailRecipients?: number;
  emailOpens?: number;
  /** Free member sign-ups attributed to the post (Ghost). */
  signups?: number;
  /** Paid conversions attributed to the post (Ghost). */
  conversions?: number;
}

export type MetricKey = keyof NormalisedMetrics;

export interface ItemMetrics {
  itemId: string;
  metrics: NormalisedMetrics;
  /** When the source last refreshed these numbers. */
  updatedAt?: string;
}

export interface ChannelStats {
  channelId: string;
  /** Followers, subscribers or members, depending on the platform. */
  followers?: number;
  /** Where the follower count came from. */
  followersSource?: 'api' | 'manual';
  updatedAt?: string;
}

/** A link between two or more items on different channels about the same thing. */
export interface Relationship {
  id: string;
  itemIds: string[];
  /** `auto` links were detected; `manual` ones a person made or confirmed. */
  source: 'auto' | 'manual';
  reason: string;
}

/** A possible link Bureau is not sure enough about to apply on its own. */
export interface RelationshipSuggestion {
  id: string;
  itemIds: [string, string];
  reason: string;
  score: number;
}

/** A connected set of related items, usually one article and its social posts. */
export interface Story {
  id: string;
  /** The item the others point at (the Ghost post when there is one). */
  anchorId: string;
  itemIds: string[];
  relationships: Relationship[];
  warnings: StoryWarning[];
}

export interface StoryWarning {
  itemId: string;
  kind: 'before-anchor' | 'anchor-unscheduled';
  message: string;
}

export interface ScheduleChange {
  itemId: string;
  from?: string;
  to?: string;
}

export interface AnalyticsTotals {
  posts: number;
  views: number;
  engagements: number;
  /** Engagements per view, 0..1. Absent when there are no views. */
  engagementRate?: number;
  clicks: number;
  followers: number;
  followsGained: number;
  emailOpens: number;
  signups: number;
}

/** Totals that count what was published in a period, and so can be compared with the period before. */
export type CountMetric =
  'posts' | 'views' | 'engagements' | 'clicks' | 'followsGained' | 'emailOpens' | 'signups';

/** Followers is absent on purpose: Bureau stores only the current count, not a history. */
export type ComparedMetric = CountMetric | 'engagementRate';

export interface MetricChange {
  /** The value in the period being reported. */
  current: number;
  /** The value in the equivalent period before it. */
  previous: number;
  /** current minus previous. For engagementRate this is in rate points (0..1). */
  delta: number;
  /** Relative change, 0.25 for +25%. Absent when the previous period had none. */
  change?: number;
}

export type TotalsComparison = Partial<Record<ComparedMetric, MetricChange>>;

export interface PlatformAnalytics extends AnalyticsTotals {
  platform: Platform;
  channels: number;
  topItemId?: string;
  /** Against the previous period. Absent when the report has no range to compare. */
  comparison?: TotalsComparison;
}

export interface PostAnalytics {
  item: QueueItem;
  metrics: NormalisedMetrics;
  engagements: number;
  engagementRate?: number;
  storyId?: string;
  updatedAt?: string;
}

export interface StoryAnalytics {
  storyId: string;
  anchorId: string;
  title: string;
  items: number;
  platforms: Platform[];
  totals: AnalyticsTotals;
}

export interface AnalyticsSummary {
  range: { from?: string; to?: string };
  totals: AnalyticsTotals;
  /**
   * The equivalent period before `range`: the same length, ending where the
   * range starts. Absent when the range has no start (all time).
   */
  previousRange?: { from: string; to: string };
  /** `totals` against the previous period. Absent when there is no previous range. */
  comparison?: TotalsComparison;
  generatedAt: string;
}

/** One point in the history: follower counts and reach totals at one time. */
export interface Snapshot {
  takenAt: string;
  channels: ChannelStats[];
  views: number;
  engagements: number;
}

/** A point stored before totals were kept per point, with every item's metrics. */
export interface LegacySnapshot {
  takenAt: string;
  channels: ChannelStats[];
  items: ItemMetrics[];
}
