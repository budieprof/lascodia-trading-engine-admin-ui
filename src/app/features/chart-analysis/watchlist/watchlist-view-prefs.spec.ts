import { afterEach, describe, expect, it } from 'vitest';

import { appStorage } from '@core/storage/app-storage';
import {
  ALL_OPEN,
  DEFAULT_DENSITY,
  DENSITY_KEY,
  DETAILS_KEY,
  DETAIL_SECTIONS,
  ROW_HEIGHT,
  ScrollMemory,
  hiddenSelection,
  loadCollapsed,
  loadDensity,
  otherDensity,
  parseCollapsed,
  parseDensity,
  pickAnchor,
  saveCollapsed,
  saveDensity,
  scrollToReveal,
  scrollTopFor,
  toggleCollapsed,
  viewKeyOf,
  type RowBox,
} from './watchlist-view-prefs';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

const throwing = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('quota');
  },
};

describe('row density preference', () => {
  afterEach(() => appStorage.removeItem(DENSITY_KEY));

  it('uses the watchlist namespace keys', () => {
    expect(DENSITY_KEY).toBe('lascodia.chart.watchlist.density');
    expect(DETAILS_KEY).toBe('lascodia.chart.watchlist.detailsCollapsed');
  });

  it('defaults to comfortable, the height rows always had', () => {
    expect(DEFAULT_DENSITY).toBe('comfortable');
    expect(ROW_HEIGHT.comfortable).toBe(30);
    expect(ROW_HEIGHT.compact).toBeLessThan(ROW_HEIGHT.comfortable);
    expect(parseDensity(null)).toBe('comfortable');
    expect(parseDensity('')).toBe('comfortable');
    expect(parseDensity('tiny')).toBe('comfortable');
    expect(parseDensity('compact')).toBe('compact');
  });

  it('round-trips through a storage and survives a blocked one', () => {
    const s = memoryStorage();
    expect(loadDensity(s)).toBe('comfortable');
    saveDensity(s, 'compact');
    expect(s.data.get(DENSITY_KEY)).toBe('compact');
    expect(loadDensity(s)).toBe('compact');
    expect(loadDensity(throwing)).toBe('comfortable');
    expect(() => saveDensity(throwing, 'compact')).not.toThrow();
  });

  it('persists through appStorage', () => {
    saveDensity(appStorage, 'compact');
    expect(appStorage.getItem(DENSITY_KEY)).toBe('compact');
    expect(loadDensity(appStorage)).toBe('compact');
  });

  it('flips between the two densities', () => {
    expect(otherDensity('compact')).toBe('comfortable');
    expect(otherDensity('comfortable')).toBe('compact');
  });
});

describe('details section collapse preference', () => {
  afterEach(() => appStorage.removeItem(DETAILS_KEY));

  it('names news, performance, seasonality and technicals in display order', () => {
    expect(DETAIL_SECTIONS.map((s) => s.key)).toEqual([
      'news',
      'performance',
      'seasonality',
      'technicals',
    ]);
    expect(DETAIL_SECTIONS.every((s) => s.label.length > 0)).toBe(true);
  });

  it('opens everything when nothing (or garbage) is stored', () => {
    expect(parseCollapsed(null)).toEqual(ALL_OPEN);
    expect(parseCollapsed('not json')).toEqual(ALL_OPEN);
    expect(parseCollapsed('[true]')).toEqual(ALL_OPEN);
    expect(parseCollapsed('null')).toEqual(ALL_OPEN);
    expect(parseCollapsed('"x"')).toEqual(ALL_OPEN);
  });

  it('reads each section on its own and ignores unknown keys and non-boolean values', () => {
    expect(parseCollapsed('{"news":true,"technicals":"yes","bogus":true}')).toEqual({
      ...ALL_OPEN,
      news: true,
    });
  });

  it('toggles one section without touching the others', () => {
    const a = toggleCollapsed(ALL_OPEN, 'seasonality');
    expect(a).toEqual({ ...ALL_OPEN, seasonality: true });
    const b = toggleCollapsed(a, 'news');
    expect(b).toEqual({ ...ALL_OPEN, seasonality: true, news: true });
    expect(toggleCollapsed(b, 'seasonality')).toEqual({ ...ALL_OPEN, news: true });
    expect(ALL_OPEN.seasonality).toBe(false);
  });

  it('round-trips through appStorage and survives a blocked storage', () => {
    const state = { ...ALL_OPEN, performance: true, technicals: true };
    saveCollapsed(appStorage, state);
    expect(JSON.parse(appStorage.getItem(DETAILS_KEY)!)).toEqual(state);
    expect(loadCollapsed(appStorage)).toEqual(state);
    expect(loadCollapsed(throwing)).toEqual(ALL_OPEN);
    expect(() => saveCollapsed(throwing, state)).not.toThrow();
  });
});

describe('scroll memory', () => {
  it('keys a list by id, a flag and a hotlist apart', () => {
    expect(viewKeyOf({ kind: 'list' }, 7)).toBe('list:7');
    expect(viewKeyOf({ kind: 'list' }, null)).toBe('list:none');
    expect(viewKeyOf({ kind: 'flag', flag: 'red' }, 7)).toBe('flag:red');
    expect(viewKeyOf({ kind: 'hotlist', hot: 'gainers' }, 7)).toBe('hot:gainers');
  });

  it('remembers an offset per view and rejects nonsense', () => {
    const m = new ScrollMemory();
    expect(m.get('list:1')).toBeNull();
    m.set('list:1', 120.4);
    m.set('hot:x', 40);
    m.set('list:2', -5);
    m.set('list:3', Number.NaN);
    expect(m.get('list:1')).toBe(120);
    expect(m.get('hot:x')).toBe(40);
    expect(m.get('list:2')).toBeNull();
    expect(m.get('list:3')).toBeNull();
    m.clear();
    expect(m.get('list:1')).toBeNull();
  });
});

describe('scroll anchoring', () => {
  // 10 rows of 30 px; the viewport shows 100 px from scrollTop.
  const rows: RowBox[] = Array.from({ length: 10 }, (_, i) => ({
    symbol: `S${i}`,
    top: i * 30,
    height: 30,
  }));

  it('anchors on the selected row while any of it is visible', () => {
    expect(pickAnchor(rows, 50, 100, 'S4')).toEqual({ symbol: 'S4', offset: 70 });
  });

  it('falls back to the first visible row when the selection is off screen or absent', () => {
    expect(pickAnchor(rows, 50, 100, 'S9')).toEqual({ symbol: 'S1', offset: -20 });
    expect(pickAnchor(rows, 50, 100, null)).toEqual({ symbol: 'S1', offset: -20 });
    expect(pickAnchor(rows, 0, 100, 'ZZZ')).toEqual({ symbol: 'S0', offset: 0 });
  });

  it('has no anchor for an empty list', () => {
    expect(pickAnchor([], 0, 100, 'S0')).toBeNull();
  });

  it('puts the anchor back at the same place after rows change height', () => {
    const anchor = pickAnchor(rows, 50, 100, 'S4')!;
    // Compact: S4 now starts at 4 × 24 = 96.
    expect(scrollTopFor(anchor, 96)).toBe(26);
    // Never scrolls above the top.
    expect(scrollTopFor({ symbol: 'S0', offset: 40 }, 10)).toBe(0);
  });

  it('reveals a row with the least movement, below the sticky header', () => {
    const row = { symbol: 'S5', top: 150, height: 30 };
    expect(scrollToReveal(row, 100, 100, 26)).toBeNull();
    expect(scrollToReveal(row, 0, 100, 26)).toBe(80);
    expect(scrollToReveal(row, 140, 100, 26)).toBe(124);
    expect(scrollToReveal({ symbol: 'S0', top: 0, height: 30 }, 10, 100, 26)).toBe(0);
  });
});

describe('selection hidden by a collapsed watchlist section', () => {
  it('names the selected symbol only when its section is collapsed', () => {
    expect(hiddenSelection(true, ['EURUSD', 'GBPUSD'], 'GBPUSD')).toBe('GBPUSD');
    expect(hiddenSelection(false, ['EURUSD', 'GBPUSD'], 'GBPUSD')).toBeNull();
    expect(hiddenSelection(true, ['EURUSD'], 'GBPUSD')).toBeNull();
  });
});
