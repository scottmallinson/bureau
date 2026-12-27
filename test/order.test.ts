import { describe, expect, it } from 'vitest';
import { compareTimes } from '../src/core/order.js';

describe('compareTimes', () => {
  it('orders by the moment named, whatever the offset or fraction', () => {
    const later = '2026-03-03T10:00:00+02:00'; // 08:00Z
    const earlier = '2026-03-03T09:00:00.000Z';
    const stamps = [later, earlier].sort(compareTimes);
    expect(stamps).toEqual([later, earlier]);
  });

  it('puts items without a time last', () => {
    expect(['2026-03-03T09:00:00Z', undefined].sort(compareTimes)).toEqual([
      '2026-03-03T09:00:00Z',
      undefined,
    ]);
  });
});
