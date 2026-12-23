import { describe, expect, it } from 'vitest';

import type { StudyDataSource, StudyDataSources } from '../types/data.types';
import { sourceRowId, sourcesGridPage, storedHistoryText } from './data-coverage';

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
