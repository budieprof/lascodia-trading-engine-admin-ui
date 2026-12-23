import { describe, expect, it } from 'vitest';

import { MARKET_AREA } from './market-logic';
import {
  MARKET_LINK_AREA,
  accountMarketLinks,
  comparisonsQuery,
  declinesQuery,
  divergenceMarketLinks,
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
    expect(
      recordsQuery({ strategyId: 0, modelId: -1, timeframe: 'W1', symbol: '  ', asOf: null }),
    ).toEqual({});
  });

  it('declines take the strategy and as-of only; comparisons the account and / or strategy', () => {
    expect(declinesQuery({ strategyId: 42, tradingAccountId: 7, asOf: 'x' })).toEqual({
      strategyId: 42,
      asOf: 'x',
    });
    expect(comparisonsQuery({ strategyId: 42, tradingAccountId: 7, symbol: 'EURUSD' })).toEqual({
      tradingAccountId: 7,
      strategyId: 42,
    });
  });

  it('a strategy gets records, declines and comparisons links; none without an id', () => {
    const links = strategyMarketLinks(
      { strategyId: 42, symbol: 'EURUSD', timeframe: 'H1', asOf: 'A' },
      'p',
    );
    expect(links.map((l) => l.testId)).toEqual(['p-records', 'p-declines', 'p-comparisons']);
    expect(links[0].route).toEqual(['/strategy-intelligence/market', 'records']);
    expect(links[0].queryParams).toEqual({
      strategyId: 42,
      symbol: 'EURUSD',
      timeframe: 'H1',
      asOf: 'A',
    });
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
    expect(
      modelMarketLinks({ modelId: 12, symbol: 'GBPUSD', timeframe: 'H4' }, 'ml')[0].queryParams,
    ).toEqual({
      modelId: 12,
      symbol: 'GBPUSD',
      timeframe: 'H4',
    });
    expect(modelMarketLinks({ modelId: null }, 'ml')).toEqual([]);
  });

  describe('divergence links (gaps round 2: account / signal / classification key from the chains)', () => {
    const base = {
      strategyId: 42,
      symbol: 'EURUSD',
      windowFromUtc: '2026-10-22T00:00:00Z',
      windowToUtc: '2026-12-21T00:00:00Z',
      knownAtUtc: '2026-12-21T06:00:00Z',
    };

    it('a single classification key links the record exactly, filtered by account and signal; no window, no note', () => {
      const [rec, dec, cmp] = divergenceMarketLinks(
        {
          ...base,
          tradingAccountId: 7,
          tradingAccountIds: [7],
          tradeSignalId: 3101,
          tradeSignalIds: [3101],
          classificationKey: 'EURUSD|H1|7781',
          classificationKeys: ['EURUSD|H1|7781'],
        },
        'dv',
      );
      expect(rec.exact).toBe(true);
      expect(rec.note).toBeNull();
      expect(rec.queryParams).toEqual({
        strategyId: 42,
        tradingAccountId: 7,
        tradeSignalId: 3101,
        classificationKey: 'EURUSD|H1|7781',
        asOf: '2026-12-21T06:00:00Z',
      });
      expect(dec.queryParams).toEqual({ strategyId: 42, asOf: '2026-12-21T06:00:00Z' });
      expect(cmp.queryParams).toEqual({
        tradingAccountId: 7,
        strategyId: 42,
        asOf: '2026-12-21T06:00:00Z',
      });
      expect(cmp.note).toBeNull();
    });

    it('a single signal without a single key: that signal’s labels (approximate, says why)', () => {
      const [rec] = divergenceMarketLinks(
        {
          ...base,
          tradeSignalId: 3101,
          tradeSignalIds: [3101],
          classificationKey: null,
          classificationKeys: [],
          tradingAccountId: 7,
          tradingAccountIds: [7],
        },
        'dv',
      );
      expect(rec.exact).toBe(false);
      expect(rec.label).toBe('Regime labels of trade signal #3101');
      expect(rec.queryParams).toEqual({
        strategyId: 42,
        tradingAccountId: 7,
        tradeSignalId: 3101,
        asOf: '2026-12-21T06:00:00Z',
      });
      expect(rec.note).toBe(
        'Approximate — the labels of trade signal #3101: no single regime classification (its chains name no classification).',
      );
    });

    it('several of each: the window link, nothing guessed, and the note names what is several', () => {
      const [rec, , cmp] = divergenceMarketLinks(
        {
          ...base,
          tradingAccountId: null,
          tradingAccountIds: [7, 9],
          tradeSignalId: null,
          tradeSignalIds: [3101, 3102, 3103],
          classificationKey: null,
          classificationKeys: ['a', 'b'],
        },
        'dv',
      );
      expect(rec.queryParams).toEqual({
        strategyId: 42,
        symbol: 'EURUSD',
        from: '2026-10-22T00:00:00Z',
        to: '2026-12-21T00:00:00Z',
        asOf: '2026-12-21T06:00:00Z',
      });
      expect(rec.note).toBe(
        "Approximate — the strategy's labels over the analysed window: no single regime classification (its chains span 2 classifications); " +
          'no single account (its chains span 2 trading accounts); no single signal (its chains span 3 trade signals).',
      );
      expect(cmp.queryParams).toEqual({ strategyId: 42, asOf: '2026-12-21T06:00:00Z' });
      expect(cmp.note).toBe('Every account: its chains span 2 trading accounts.');
    });

    it('an older engine (no link fields): the window link, noted as not sent; none without a strategy', () => {
      const [rec] = divergenceMarketLinks(base, 'dv');
      expect(rec.note).toContain('the engine sent no classifications for its chains');
      expect(rec.queryParams['from']).toBe('2026-10-22T00:00:00Z');
      expect(divergenceMarketLinks({ ...base, strategyId: 0 }, 'dv')).toEqual([]);
    });
  });
});
