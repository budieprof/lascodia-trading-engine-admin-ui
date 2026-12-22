import { afterEach, describe, expect, it } from 'vitest';

import { appStorage } from '@core/storage/app-storage';

import {
  RECENT_STATISTICS_KEY,
  readRecentStatistics,
  rememberStatistic,
} from './pi-recent';

describe('recently opened statistics', () => {
  afterEach(() => appStorage.removeItem(RECENT_STATISTICS_KEY));

  const entry = (id: number) => ({
    id,
    name: `S${id}`,
    tradingAccountId: 7,
    comparisonId: null,
    openedAtUtc: '2026-12-21T09:00:00Z',
  });

  it('is empty when nothing (or garbage) is stored', () => {
    expect(readRecentStatistics()).toEqual([]);
    appStorage.setItem(RECENT_STATISTICS_KEY, '{not json');
    expect(readRecentStatistics()).toEqual([]);
    appStorage.setItem(RECENT_STATISTICS_KEY, JSON.stringify([{ id: 'x' }, { id: -1 }, null]));
    expect(readRecentStatistics()).toEqual([]);
  });

  it('keeps the newest first, moves a re-opened one to the front, and keeps at most 10', () => {
    for (let i = 1; i <= 12; i++) rememberStatistic(entry(i));
    rememberStatistic(entry(5));
    const ids = readRecentStatistics().map((r) => r.id);
    expect(ids[0]).toBe(5);
    expect(ids).toHaveLength(10);
    expect(new Set(ids).size).toBe(10);
    expect(ids).not.toContain(1);
  });
});
