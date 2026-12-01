/**
 * How often the Analytics page polls for fresh metrics. A per-viewer
 * convenience, so it lives in this browser's storage; the server keeps no copy.
 */

export const REFRESH_CHOICES = [
  { minutes: 0, label: 'Auto-refresh off' },
  { minutes: 5, label: 'Every 5 minutes' },
  { minutes: 15, label: 'Every 15 minutes' },
  { minutes: 30, label: 'Every 30 minutes' },
  { minutes: 60, label: 'Every hour' },
] as const;

export const DEFAULT_REFRESH_MINUTES = 15;

const KEY = 'bureau.analyticsRefresh';

interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function storage(): Store | undefined {
  return (globalThis as { localStorage?: Store }).localStorage;
}

/** Returns a minute count from REFRESH_CHOICES; anything else falls back to the default. */
export function parseRefreshMinutes(raw: string | null | undefined): number {
  // Number('') is 0, which would silently switch polling off, so blanks are rejected first.
  if (raw === null || raw === undefined || raw.trim() === '') return DEFAULT_REFRESH_MINUTES;
  const minutes = Number(raw);
  return REFRESH_CHOICES.some((choice) => choice.minutes === minutes)
    ? minutes
    : DEFAULT_REFRESH_MINUTES;
}

export function readRefreshMinutes(): number {
  try {
    return parseRefreshMinutes(storage()?.getItem(KEY));
  } catch {
    return DEFAULT_REFRESH_MINUTES;
  }
}

/** True when a scheduled refresh is due: auto-refresh is on and `minutes` have passed since `lastLoaded`. */
export function isRefreshDue(lastLoaded: number, now: number, minutes: number): boolean {
  return minutes > 0 && now - lastLoaded >= minutes * 60_000;
}

export function writeRefreshMinutes(minutes: number): void {
  try {
    storage()?.setItem(KEY, String(minutes));
  } catch {
    // Preference only; the page works without storage.
  }
}
