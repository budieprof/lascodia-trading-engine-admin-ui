import { describe, expect, it } from 'vitest';

import { piAccountRoute, piRoute, riRoute, strategyIdOfKey, tradingRoute } from './pi-routes';

describe('pi-routes — one link per related record', () => {
  it('PI records and account views are absolute routes', () => {
    expect(piAccountRoute(7)).toEqual(['/portfolio-intelligence', 'accounts', 7, 'timeline']);
    expect(piAccountRoute(7, 'allocation')).toEqual([
      '/portfolio-intelligence',
      'accounts',
      7,
      'allocation',
    ]);
    expect(piRoute.comparison(91)).toEqual(['/portfolio-intelligence', 'comparisons', 91]);
    expect(piRoute.benchmarkRun(31)).toEqual(['/portfolio-intelligence', 'benchmark', 'runs', 31]);
    expect(piRoute.statistic(301)).toEqual(['/portfolio-intelligence', 'statistics', 301]);
  });

  it('trading and RI records', () => {
    expect(tradingRoute.strategy(1209)).toEqual(['/strategies', 1209]);
    expect(tradingRoute.signal(5)).toEqual(['/trade-signals', 5]);
    expect(tradingRoute.order(6)).toEqual(['/orders', 6]);
    expect(tradingRoute.position(8)).toEqual(['/positions', 8]);
    expect(tradingRoute.portfolioBacktest(3)).toEqual(['/portfolio-backtests', 3]);
    expect(tradingRoute.riskProfile(2)).toEqual(['/risk-profiles']);
    expect(riRoute.investigation(21)).toEqual([
      '/research-studio/intelligence',
      'investigations',
      21,
    ]);
  });

  it('a missing or non-positive id is no link (shown as text, never a broken link)', () => {
    expect(piRoute.decision(null)).toBeNull();
    expect(piRoute.decision(0)).toBeNull();
    expect(tradingRoute.order(-1)).toBeNull();
    expect(riRoute.finding(1.5)).toBeNull();
  });

  it('member keys: only strategy:<id>, s<id> or a bare id become a strategy link', () => {
    expect(strategyIdOfKey('strategy:1209')).toBe(1209);
    expect(strategyIdOfKey('s42')).toBe(42);
    expect(strategyIdOfKey('77')).toBe(77);
    expect(strategyIdOfKey('EURUSD:H1')).toBeNull();
    expect(strategyIdOfKey('')).toBeNull();
    expect(strategyIdOfKey(null)).toBeNull();
  });
});
