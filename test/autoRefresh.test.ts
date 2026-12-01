import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_REFRESH_MINUTES,
  isRefreshDue,
  parseRefreshMinutes,
  readRefreshMinutes,
  writeRefreshMinutes,
} from '../src/web/autoRefresh.js';

const g = globalThis as { localStorage?: unknown };

afterEach(() => {
  delete g.localStorage;
});

function fakeStorage(values: Record<string, string> = {}) {
  const data = { ...values };
  g.localStorage = {
    getItem: (key: string) => (key in data ? data[key]! : null),
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
  return data;
}

describe('analytics auto-refresh due check', () => {
  const HOUR = 3_600_000;

  it('is due once the interval has passed since the last load', () => {
    expect(isRefreshDue(0, 2 * HOUR, 60)).toBe(true);
    expect(isRefreshDue(HOUR, HOUR + HOUR - 1, 60)).toBe(false);
    expect(isRefreshDue(HOUR, HOUR + HOUR, 60)).toBe(true);
  });

  it('is never due when auto-refresh is off', () => {
    expect(isRefreshDue(0, 10 * HOUR, 0)).toBe(false);
  });
});

describe('analytics auto-refresh preference', () => {
  it('accepts only the offered intervals', () => {
    expect(parseRefreshMinutes('5')).toBe(5);
    expect(parseRefreshMinutes('0')).toBe(0);
    expect(parseRefreshMinutes('7')).toBe(DEFAULT_REFRESH_MINUTES);
    expect(parseRefreshMinutes('-15')).toBe(DEFAULT_REFRESH_MINUTES);
    expect(parseRefreshMinutes('soon')).toBe(DEFAULT_REFRESH_MINUTES);
    expect(parseRefreshMinutes(null)).toBe(DEFAULT_REFRESH_MINUTES);
    expect(parseRefreshMinutes('')).toBe(DEFAULT_REFRESH_MINUTES);
  });

  it('defaults when nothing is stored or storage is unavailable', () => {
    expect(readRefreshMinutes()).toBe(DEFAULT_REFRESH_MINUTES);
    g.localStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readRefreshMinutes()).toBe(DEFAULT_REFRESH_MINUTES);
    expect(() => writeRefreshMinutes(30)).not.toThrow();
  });

  it('round-trips a chosen interval', () => {
    const data = fakeStorage();
    writeRefreshMinutes(30);
    expect(data['bureau.analyticsRefresh']).toBe('30');
    expect(readRefreshMinutes()).toBe(30);
    writeRefreshMinutes(0);
    expect(readRefreshMinutes()).toBe(0);
  });
});
