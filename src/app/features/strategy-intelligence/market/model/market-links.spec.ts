import { describe, expect, it } from 'vitest';

import { MARKET_AREA } from './market-logic';
import {
  MARKET_LINK_AREA,
  accountMarketLinks,
  comparisonsQuery,
  declinesQuery,
  modelMarketLinks,
  recordsQuery,
  strategyMarketLinks,
} from './market-links';

describe('market links (into the SX-2 pages from other areas)', () => {
  it('uses the market area root', () => {
    expect(MARKET_LINK_AREA).toBe(MARKET_AREA);
  });

  it('records carry only the filters the subject has; an unknown timeframe and bad ids are left off', () => {
    expect(
      recordsQuery({
        strategyId: 42,
        tradingAccountId: 7,
        tradeSignalId: 3301,
        classificationKey: ' EURUSD|H1|7781 ',
        symbol: 'eurusd',
        timeframe: 'H1',
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-08T00:00:00.000Z',
        asOf: '2026-12-22T15:00:00.000Z',
      }),
    ).toEqual({
      strategyId: 42,
      tradingAccountId: 7,
      tradeSignalId: 3301,
      classificationKey: 'EURUSD|H1|7781',
      symbol: 'EURUSD',
      timeframe: 'H1',
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-08T00:00:00.000Z',
      asOf: '2026-12-22T15:00:00.000Z',
    });
    expect(recordsQuery({ strategyId: 0, modelId: -1, timeframe: 'W1', symbol: '  ', asOf: null })).toEqual({});
  });

  it('declines take the strategy and as-of only; comparisons the account and / or strategy', () => {
    expect(declinesQuery({ strategyId: 42, tradingAccountId: 7, asOf: 'x' })).toEqual({ strategyId: 42, asOf: 'x' });
    expect(comparisonsQuery({ strategyId: 42, tradingAccountId: 7, symbol: 'EURUSD' })).toEqual({
      tradingAccountId: 7,
      strategyId: 42,
    });
  });

  it('a strategy gets records, declines and comparisons links; none without an id', () => {
    const links = strategyMarketLinks({ strategyId: 42, symbol: 'EURUSD', timeframe: 'H1', asOf: 'A' }, 'p');
    expect(links.map((l) => l.testId)).toEqual(['p-records', 'p-declines', 'p-comparisons']);
    expect(links[0].route).toEqual(['/strategy-intelligence/market', 'records']);
    expect(links[0].queryParams).toEqual({ strategyId: 42, symbol: 'EURUSD', timeframe: 'H1', asOf: 'A' });
    expect(links[1].queryParams).toEqual({ strategyId: 42, asOf: 'A' });
    expect(links[2].route).toEqual(['/strategy-intelligence/market', 'comparisons']);
    expect(links[2].queryParams).toEqual({ strategyId: 42, asOf: 'A' });
    expect(strategyMarketLinks({ strategyId: null }, 'p')).toEqual([]);
  });

  it('an account gets records and comparisons; a model gets records', () => {
    const a = accountMarketLinks({ tradingAccountId: 7 }, 'acct');
    expect(a.map((l) => [l.testId, l.queryParams])).toEqual([
      ['acct-records', { tradingAccountId: 7 }],
      ['acct-comparisons', { tradingAccountId: 7 }],
    ]);
    expect(accountMarketLinks({}, 'acct')).toEqual([]);
    expect(modelMarketLinks({ modelId: 12, symbol: 'GBPUSD', timeframe: 'H4' }, 'ml')[0].queryParams).toEqual({
      modelId: 12,
      symbol: 'GBPUSD',
      timeframe: 'H4',
    });
    expect(modelMarketLinks({ modelId: null }, 'ml')).toEqual([]);
  });
});
