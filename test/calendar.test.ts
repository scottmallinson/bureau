import { describe, expect, it } from 'vitest';
import { buildCalendar, escapeText, fold, utcStamp } from '../src/core/calendar.js';
import type { QueueItem } from '../src/core/types.js';
import { item } from './helpers.js';

const NOW = new Date('2026-03-02T07:00:00.000Z');

/** Undoes RFC 5545 line folding, so assertions read whole lines. */
function unfold(ics: string): string[] {
  return ics.replace(/\r\n[ \t]/g, '').split('\r\n');
}

function events(ics: string): Array<Record<string, string>> {
  const found: Array<Record<string, string>> = [];
  let current: Record<string, string> | undefined;
  for (const line of unfold(ics)) {
    if (line === 'BEGIN:VEVENT') current = {};
    else if (line === 'END:VEVENT') {
      found.push(current!);
      current = undefined;
    } else if (current) {
      const colon = line.indexOf(':');
      current[line.slice(0, colon)] = line.slice(colon + 1);
    }
  }
  return found;
}

describe('calendar feed', () => {
  it('writes UTC date-times and CRLF line endings', () => {
    expect(utcStamp(new Date('2026-03-02T07:05:09.123Z'))).toBe('20260302T070509Z');

    const ics = buildCalendar([], { now: NOW });
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/\n/);
  });

  it('gives each scheduled item an event with a stable UID and its publishing time', () => {
    const items = [
      item({
        id: 'buffer:abc',
        title: 'Ship it',
        scheduledAt: '2026-03-03T09:30:00.000Z',
        platform: 'linkedin',
        excerpt: 'Short preview',
        url: 'https://example.com/post',
      }),
    ];
    const [event] = events(buildCalendar(items, { now: NOW }));

    expect(event).toMatchObject({
      UID: 'buffer:abc@bureau',
      DTSTAMP: '20260302T070000Z',
      DTSTART: '20260303T093000Z',
      DTEND: '20260303T094500Z',
      SUMMARY: 'LinkedIn: Ship it',
      URL: 'https://example.com/post',
      CATEGORIES: 'LinkedIn',
    });
    expect(event!.DESCRIPTION).toBe('Short preview\\n\\nStatus: Scheduled on LinkedIn');
  });

  it('keeps the UID when the time changes, and drops items that are gone', () => {
    const before = item({ id: 'ghost:post-1', title: 'Post', scheduledAt: '2026-03-03T09:00:00Z' });
    const after = { ...before, scheduledAt: '2026-03-05T16:00:00Z' };

    const [moved] = events(buildCalendar([after], { now: NOW }));
    const [original] = events(buildCalendar([before], { now: NOW }));
    expect(moved!.UID).toBe(original!.UID);
    expect(moved!.DTSTART).toBe('20260305T160000Z');

    expect(events(buildCalendar([], { now: NOW }))).toHaveLength(0);
  });

  it('leaves out drafts and items without a valid time, and sorts the rest', () => {
    const items: QueueItem[] = [
      item({ id: 'buffer:late', scheduledAt: '2026-03-09T10:00:00Z' }),
      item({ id: 'buffer:draft', status: 'draft', scheduledAt: '2026-03-04T10:00:00Z' }),
      item({ id: 'buffer:none' }),
      item({ id: 'buffer:bad', scheduledAt: 'not a date' }),
      item({ id: 'buffer:early', scheduledAt: '2026-03-02T10:00:00Z' }),
      item({ id: 'buffer:published', status: 'published', scheduledAt: '2026-03-01T10:00:00Z' }),
    ];
    const uids = events(buildCalendar(items, { now: NOW })).map((e) => e.UID);
    expect(uids).toEqual(['buffer:published@bureau', 'buffer:early@bureau', 'buffer:late@bureau']);
  });

  it('escapes text values and folds long lines at 75 octets without splitting characters', () => {
    expect(escapeText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');

    const title = 'Ünïcode, with; punctuation '.repeat(8);
    const ics = buildCalendar(
      [item({ id: 'buffer:long', title, scheduledAt: '2026-03-03T09:00:00Z' })],
      { now: NOW },
    );
    for (const line of ics.split('\r\n')) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    const [event] = events(ics);
    expect(event!.SUMMARY).toBe(`LinkedIn: ${escapeText(title)}`);
  });

  it('folds a line into continuation lines that each start with a space', () => {
    const folded = fold('x'.repeat(200));
    const parts = folded.split('\r\n');
    expect(parts[0]).toHaveLength(75);
    expect(parts.slice(1).every((p) => p.startsWith(' '))).toBe(true);
    expect(parts.map((p) => p.replace(/^ /, '')).join('')).toBe('x'.repeat(200));
  });
});
