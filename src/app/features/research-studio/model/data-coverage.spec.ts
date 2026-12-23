import { describe, expect, it } from 'vitest';

import type { StudyDataSource, StudyDataSources } from '../types/data.types';
import {
  lastCandle,
  parseSourceSort,
  sameSourceSort,
  sourceRowId,
  sourceSortKeyOf,
  sourceSortQuery,
  sourceSortText,
  sourcesGridPage,
  storedHistoryText,
  storedSpanDays,
  timeframesStored,
} from './data-coverage';

const ROW: StudyDataSource = {
  symbol: 'EURUSD',
  assetClass: 'FxMajor',
  priceBasis: 'bid',
  source: 'mt5:ea',
  settlementCurrency: 'USD',
  calendar: 'fx-24x5',
  timeZone: 'UTC',
  pipSize: 0.0001,
  status: 'Active',
  coverage: {
    D1: { firstUtc: '2010-01-01T00:00:00Z', lastUtc: '2026-12-15T00:00:00Z' },
    H1: { firstUtc: '2015-01-01T00:00:00Z', lastUtc: '2026-12-15T00:00:00Z' },
  },
};

const LIST = (
  instruments: StudyDataSource[],
  pager: StudyDataSources['pager'],
): StudyDataSources => ({
  instruments,
  pager,
  sideInputKinds: [],
  economicCountries: [],
  externalDependencies: [],
});

describe('the instrument catalogue grid (follow-up 2026-12-23)', () => {
  it('reads each row’s stored history from its own coverage, timeframes in order', () => {
    expect(storedHistoryText(ROW)).toBe('H1: Jan 2015 → 15 Dec 2026 · D1: Jan 2010 → 15 Dec 2026');
    expect(storedHistoryText({ ...ROW, coverage: { H1: { firstUtc: null, lastUtc: null } } })).toBe(
      'none stored',
    );
    expect(storedHistoryText({ ...ROW, coverage: null })).toBe('not reported by this engine');
  });

  it('a row is one symbol on one feed', () => {
    expect(sourceRowId(ROW)).toBe('EURUSD|mt5:ea');
  });

  it('uses the engine’s pager as sent: total, page count and rows in the engine’s order', () => {
    const { view, page } = sourcesGridPage(
      LIST([ROW, { ...ROW, symbol: 'AEURUSD' }], {
        currentPage: 3,
        itemCountPerPage: 25,
        totalItemCount: 1234,
        filter: null,
      }),
      '',
      3,
      25,
    );
    expect(view.server).toBe(true);
    expect(view.from).toBe(51);
    expect(view.to).toBe(52);
    expect(page.pager.totalItemCount).toBe(1234);
    expect(page.pager.pageNo).toBe(50);
    expect(page.data.map((r) => r.symbol)).toEqual(['EURUSD', 'AEURUSD']);
  });

  it('pages an older engine’s whole answer locally and says so (view.server false)', () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ ...ROW, symbol: `S${i}` }));
    const { view, page } = sourcesGridPage(LIST(rows, undefined), '', 2, 25);
    expect(view.server).toBe(false);
    expect(page.data).toHaveLength(5);
    expect(page.pager.totalItemCount).toBe(30);
    expect(page.pager.pageNo).toBe(2);
  });

  it('an empty answer is one page of nothing, never a negative range', () => {
    const { view, page } = sourcesGridPage(
      LIST([], { currentPage: 1, itemCountPerPage: 25, totalItemCount: 0, filter: 'ZZZ' }),
      'ZZZ',
      1,
      25,
    );
    expect(view.from).toBe(0);
    expect(page.pager.pageNo).toBe(1);
    expect(page.data).toEqual([]);
  });
});

describe('the engine sorts the data-source list (gaps round 2)', () => {
  it('reads a sort from the URL, dropping anything the engine would refuse', () => {
    expect(parseSourceSort('lastUpdate', 'desc', 'D1')).toEqual({
      by: 'lastUpdate',
      direction: 'desc',
      timeframe: 'D1',
    });
    expect(parseSourceSort('pipSize', 'desc', 'M30')).toEqual({
      by: null,
      direction: null,
      timeframe: 'H1',
    });
    expect(parseSourceSort('symbol', 'sideways', null)).toEqual({
      by: 'symbol',
      direction: null,
      timeframe: 'H1',
    });
    expect(parseSourceSort(null, 'asc', 'H4').direction).toBeNull();
  });

  it('writes the URL keys back (defaults removed) and compares sorts', () => {
    expect(sourceSortQuery({ by: 'coverage', direction: 'asc', timeframe: 'H4' })).toEqual({
      dsSort: 'coverage',
      dsDir: 'asc',
      dsTf: 'H4',
    });
    expect(sourceSortQuery({ by: null, direction: 'asc', timeframe: 'H1' })).toEqual({
      dsSort: null,
      dsDir: null,
      dsTf: null,
    });
    const a = parseSourceSort('symbol', 'asc', null);
    expect(sameSourceSort(a, { ...a })).toBe(true);
    expect(sameSourceSort(a, { ...a, direction: 'desc' })).toBe(false);
  });

  it('only the engine’s keys are sortable columns', () => {
    expect(sourceSortKeyOf('symbol')).toBe('symbol');
    expect(sourceSortKeyOf('timeframes')).toBe('timeframes');
    expect(sourceSortKeyOf('coverage')).toBe('coverage');
    expect(sourceSortKeyOf('lastUpdate')).toBe('lastUpdate');
    expect(sourceSortKeyOf('pipSize')).toBeNull();
    expect(sourceSortKeyOf(undefined)).toBeNull();
  });

  it('says the sort in words, with the engine’s default directions', () => {
    expect(sourceSortText({ by: null, direction: null, timeframe: 'H1' })).toBeNull();
    expect(sourceSortText({ by: 'symbol', direction: null, timeframe: 'H1' })).toBe(
      'symbol, A → Z',
    );
    expect(sourceSortText({ by: 'lastUpdate', direction: null, timeframe: 'D1' })).toBe(
      'last candle on D1, newest first',
    );
    expect(sourceSortText({ by: 'coverage', direction: 'asc', timeframe: 'H1' })).toBe(
      'stored span on H1, shortest first',
    );
    expect(sourceSortText({ by: 'timeframes', direction: 'desc', timeframe: 'H1' })).toBe(
      'timeframes stored, most first',
    );
  });

  it('shows the values the engine sorts on from each row’s own coverage (not reported ≠ 0)', () => {
    expect(timeframesStored(ROW)).toBe(2);
    expect(timeframesStored({ ...ROW, coverage: { H1: { firstUtc: null, lastUtc: null } } })).toBe(
      0,
    );
    expect(timeframesStored({ ...ROW, coverage: null })).toBeNull();
    expect(lastCandle(ROW, 'H1')).toBe('2026-12-15T00:00:00Z');
    expect(lastCandle(ROW, 'M5')).toBeNull();
    expect(storedSpanDays(ROW, 'D1')).toBeGreaterThan(6000);
    expect(storedSpanDays(ROW, 'M5')).toBeNull();
    expect(
      storedSpanDays(
        {
          ...ROW,
          coverage: { H1: { firstUtc: '2026-12-01T00:00:00Z', lastUtc: '2026-12-11T12:00:00Z' } },
        },
        'H1',
      ),
    ).toBe(10.5);
  });
});
