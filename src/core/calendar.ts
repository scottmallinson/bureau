import { platformLabel } from './platforms.js';
import type { QueueItem } from './types.js';

/**
 * The publishing schedule as an iCalendar (RFC 5545) document, for calendar
 * apps to subscribe to. Pure: no Node or browser APIs.
 *
 * Each item is one event whose UID is its Bureau id, so the same post keeps
 * the same event when its time changes and disappears from the feed when it
 * is removed. Calendar apps refetch the whole feed, so the feed is the state
 * of the schedule at the moment it is requested.
 */

/** How long each post's event lasts. Publishing is instant; this just gives the event a visible block. */
export const EVENT_MINUTES = 15;

export interface CalendarOptions {
  /** The time the feed is generated, written as each event's DTSTAMP. */
  now: Date;
  /** The calendar's name in apps that read `X-WR-CALNAME`. */
  name?: string;
}

const CRLF = '\r\n';
const MAX_OCTETS = 75;

/** Items that have a publishing time, oldest first. Drafts and unscheduled items are left out. */
export function scheduledItems(items: QueueItem[]): Array<QueueItem & { scheduledAt: string }> {
  return items
    .filter(
      (item): item is QueueItem & { scheduledAt: string } =>
        item.status !== 'draft' &&
        typeof item.scheduledAt === 'string' &&
        !Number.isNaN(Date.parse(item.scheduledAt)),
    )
    .sort(
      (a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt) || a.id.localeCompare(b.id),
    );
}

/** Builds the calendar. Lines end in CRLF, as RFC 5545 requires. */
export function buildCalendar(items: QueueItem[], options: CalendarOptions): string {
  const stamp = utcStamp(options.now);
  const lines = [
    'BEGIN:VCALENDAR',
    'PRODID:-//Bureau//Publishing schedule//EN',
    'VERSION:2.0',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(options.name ?? 'Bureau publishing schedule')}`,
    // Apple and Outlook read this as how often to refetch the feed.
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
  ];

  for (const item of scheduledItems(items)) {
    const start = Date.parse(item.scheduledAt);
    const end = start + EVENT_MINUTES * 60_000;
    const label = platformLabel(item.platform);
    const description = [item.excerpt, `Status: ${statusLabel(item.status)} on ${label}`]
      .filter(Boolean)
      .join('\n\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeText(item.id)}@bureau`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${utcStamp(new Date(start))}`,
      `DTEND:${utcStamp(new Date(end))}`,
      `SUMMARY:${escapeText(`${label}: ${item.title}`)}`,
      `DESCRIPTION:${escapeText(description)}`,
      `CATEGORIES:${escapeText(label)}`,
    );
    if (item.url) lines.push(`URL:${item.url.replace(/[\r\n]/g, '')}`);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.map(fold).join(CRLF) + CRLF;
}

function statusLabel(status: QueueItem['status']): string {
  switch (status) {
    case 'scheduled':
      return 'Scheduled';
    case 'published':
      return 'Published';
    case 'failed':
      return 'Failed';
    default:
      return 'Draft';
  }
}

/** `20260302T070000Z`: the UTC form RFC 5545 uses for date-times. */
export function utcStamp(date: Date): string {
  return date
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[-:]/g, '');
}

/** Escapes TEXT values: backslashes, semicolons, commas and newlines. */
export function escapeText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * Folds a content line at 75 octets, continuing with a leading space. Never
 * splits a character, so a multi-byte UTF-8 character stays whole.
 */
export function fold(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = '';
  let size = 0;
  let limit = MAX_OCTETS;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > limit) {
      parts.push(current);
      current = '';
      size = 0;
      // Continuation lines start with a space, which counts toward the limit.
      limit = MAX_OCTETS - 1;
    }
    current += char;
    size += bytes;
  }
  parts.push(current);
  return parts.map((part, index) => (index === 0 ? part : ` ${part}`)).join(CRLF);
}
