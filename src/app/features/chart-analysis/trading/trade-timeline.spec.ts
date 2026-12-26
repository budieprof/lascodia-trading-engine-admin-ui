import { describe, expect, it } from 'vitest';

import type {
  ParityTimelineFill,
  ScriptParityTimeline,
} from '@features/scripting/api/scripting-api.types';

import {
  TIMELINE_COLORS,
  slippageText,
  timelineDivergences,
  timelineMarkers,
  timelineSourceTag,
  timelineTrade,
  timelineSummary,
  timelineWindow,
} from './trade-timeline';

const fill = (over: Partial<ParityTimelineFill>): ParityTimelineFill => ({
  id: 'x',
  source: 'emulator',
  kind: 'entry',
  side: 'buy',
  direction: 'long',
  timeUtc: '2026-10-08T10:00:00Z',
  barTimeUtc: null,
  price: 1.1,
  lots: 1,
  tradeRef: 'emu:1:1',
  entryId: 'Long',
  orderKind: 'Market',
  sessionId: 1,
  accountId: null,
  orderId: null,
  positionId: null,
  signalId: null,
  paperExecutionId: null,
  outcome: null,
  ...over,
});

const timeline = (over: Partial<ScriptParityTimeline> = {}): ScriptParityTimeline => ({
  strategyId: 7,
  symbol: 'EURUSD',
  timeframe: 'H1',
  fromUtc: '2026-09-01T00:00:00Z',
  toUtc: '2026-10-09T00:00:00Z',
  pipSize: 0.0001,
  backtestRunId: 3301,
  truncated: false,
  notes: [],
  fills: [
    fill({ id: 'bt:3:entry', source: 'backtest', timeUtc: '2026-10-08T10:00:00Z' }),
    fill({ id: 'emu:8812', source: 'emulator', timeUtc: '2026-10-08T10:00:01Z' }),
    fill({
      id: 'acct:9001:entry',
      source: 'broker',
      timeUtc: '2026-10-08T10:00:03Z',
      accountId: 17,
    }),
    fill({
      id: 'acct:9001:exit',
      source: 'broker',
      kind: 'exit',
      side: 'sell',
      timeUtc: '2026-10-08T14:00:00Z',
    }),
    fill({
      id: 'pap:4',
      source: 'paper',
      direction: 'short',
      side: 'sell',
      timeUtc: '2026-10-08T12:00:00Z',
    }),
  ],
  pairs: [
    {
      kind: 'entry',
      fromFillId: 'bt:3:entry',
      toFillId: 'emu:8812',
      slippage: 0,
      slippagePips: 0,
      latencyMs: 1000,
    },
    {
      kind: 'entry',
      fromFillId: 'emu:8812',
      toFillId: 'acct:9001:entry',
      slippage: 0.0002,
      slippagePips: 2,
      latencyMs: 2000,
    },
    {
      kind: 'exit',
      fromFillId: 'emu:8813',
      toFillId: 'acct:9001:exit',
      slippage: -0.00004,
      slippagePips: -0.4,
      latencyMs: null,
    },
  ],
  ...over,
});

describe('trade timeline on the chart (BX-1)', () => {
  it('E06 distinguishes a bar interval from an observed instant without discarding slippage', () => {
    const bar = {
      ...fill({ id: 'emu:8812' }),
      timeBasis: 'bar' as const,
      barTimeUtc: '2026-10-08T10:00:00Z',
      barEndUtc: '2026-10-08T11:00:00Z',
    };
    const point = { ...bar, timeBasis: 'observed' as const };
    const [approximate] = timelineMarkers(timeline({ fills: [bar] }), 'EURUSD');
    expect(approximate.text).toContain('bar only');
    expect(approximate.text).toContain('±0.0p');
    expect(timelineMarkers(timeline({ fills: [point] }), 'EURUSD')[0].text).not.toContain(
      'bar only',
    );
  });

  it('marks slippage worse with + and better with −, nothing when unknown', () => {
    expect(slippageText({ slippage: 0.0002, slippagePips: 2 })).toBe('+2.0p');
    expect(slippageText({ slippage: -0.00004, slippagePips: -0.4 })).toBe('−0.4p');
    expect(slippageText({ slippage: 0, slippagePips: 0 })).toBe('±0.0p');
    expect(slippageText({ slippage: 0.1, slippagePips: null })).toBe('');
  });

  it('draws every source’s entries and exits at their own times with the slippage of their pair', () => {
    const marks = timelineMarkers(timeline(), 'EURUSD');
    expect(marks.map((m) => m.text)).toEqual([
      'BT buy',
      'Live buy ±0.0p',
      'Acct buy +2.0p',
      'Paper sell',
      'Acct exit −0.4p',
    ]);
    const [bt, live, acct, paper, exit] = marks;
    expect(bt).toMatchObject({
      shape: 'square',
      position: 'belowBar',
      color: TIMELINE_COLORS.backtest,
    });
    expect(live).toMatchObject({ shape: 'arrowUp', color: TIMELINE_COLORS.emulator });
    // An account fill 2 pips worse than the session is red; a better exit is not.
    expect(acct.color).toBe(TIMELINE_COLORS.brokerWorse);
    expect(exit).toMatchObject({
      shape: 'circle',
      position: 'aboveBar',
      color: TIMELINE_COLORS.brokerOk,
    });
    expect(paper).toMatchObject({
      shape: 'arrowDown',
      position: 'aboveBar',
      color: TIMELINE_COLORS.paper,
    });
    expect(acct.time).toBe(Date.parse('2026-10-08T10:00:03Z'));
  });

  it('draws nothing for another symbol (a stale reply)', () =>
    expect(timelineMarkers(timeline(), 'GBPUSD')).toEqual([]));

  it('asks from the oldest loaded bar, never more than 366 days back', () => {
    const now = Date.parse('2026-10-09T00:00:00Z');
    expect(timelineWindow(Date.parse('2026-09-01T00:00:00Z'), now)).toEqual({
      fromUtc: '2026-09-01T00:00:00.000Z',
      toUtc: '2026-10-09T00:00:00.000Z',
    });
    const far = timelineWindow(Date.parse('2020-01-01T00:00:00Z'), now);
    expect(now - Date.parse(far.fromUtc)).toBeLessThan(366 * 86_400_000);
    expect(timelineWindow(null, now).fromUtc).toBe(far.fromUtc);
  });

  it('summarises the fills, the pairs and the accounts’ mean slippage', () => {
    expect(timelineSummary(timeline())).toBe('5 fills · 3 compared · mean account slippage +0.8p');
    expect(timelineSummary(timeline({ truncated: true, pairs: [] }))).toBe(
      '5 fills · 0 compared · oldest fills only (5,000 cap)',
    );
  });
});

describe('one trade across sources and its first divergence (C18)', () => {
  const t = timeline();

  it('picks a trade by its recorded ids and follows the pairs, never by time or price', () => {
    const trade = timelineTrade(t, 'EURUSD', { fillId: 'emu:8812' });
    expect(trade.fills.map((f) => f.id)).toEqual(['bt:3:entry', 'emu:8812', 'acct:9001:entry']);
    expect(trade.pairs).toHaveLength(2);
    // An order id on the account fill picks the same trade.
    const withOrder = timeline({
      fills: t.fills.map((f) => (f.id === 'acct:9001:entry' ? { ...f, orderId: 9001 } : f)),
    });
    expect(timelineTrade(withOrder, 'EURUSD', { orderId: 9001 }).fills.map((f) => f.id)).toEqual([
      'bt:3:entry',
      'emu:8812',
      'acct:9001:entry',
    ]);
    // Nothing matches: nothing is guessed.
    expect(timelineTrade(t, 'EURUSD', { orderId: 1 }).fills).toEqual([]);
    expect(timelineTrade(t, 'EURUSD', {}).fills).toEqual([]);
    // A null id on a fill never matches a null in the scope.
    expect(timelineTrade(t, 'EURUSD', { positionId: null }).fills).toEqual([]);
    // Another symbol: a stale reply.
    expect(timelineTrade(t, 'GBPUSD', { fillId: 'emu:8812' }).fills).toEqual([]);
  });

  it('finds the first fill that moved by the tolerance and counts what follows', () => {
    const all = { fills: t.fills, pairs: t.pairs };
    const d = timelineDivergences(all, t.pipSize, 0.5);
    expect(d.first).toMatchObject({ kind: 'price' });
    expect(d.first!.fill.id).toBe('acct:9001:entry');
    expect(d.first!.text).toBe('Acct entry +2.0p against Live');
    expect(d.first!.timeMs).toBe(Date.parse('2026-10-08T10:00:03Z'));
    // The paper fill takes part in no pair, and paper is not a compared source: no claim either way.
    expect(d.all.some((x) => x.fill.id === 'pap:4')).toBe(false);
    // The account exit's partner (emu:8813) is outside the window: the exit is unmatched, after the first.
    expect(d.all.map((x) => [x.fill.id, x.kind])).toEqual([
      ['acct:9001:entry', 'price'],
      ['acct:9001:exit', 'unmatched'],
    ]);
    expect(d.later).toBe(1);
    expect(d.comparedSources).toEqual(['backtest', 'broker', 'emulator']);
  });

  it('navigates to the recorded bar when the engine gives one, else the fill instant', () => {
    const fills = t.fills.map((f) =>
      f.id === 'acct:9001:entry' ? { ...f, barTimeUtc: '2026-10-08T10:00:00Z' } : f,
    );
    const d = timelineDivergences({ fills, pairs: t.pairs }, t.pipSize);
    expect(d.first!.candleMs).toBe(Date.parse('2026-10-08T10:00:00Z'));
    expect(d.first!.timeMs).toBe(Date.parse('2026-10-08T10:00:03Z'));
  });

  it('never reads an unknown slippage as a match or as zero cost', () => {
    const pairs = t.pairs.map((p) => ({ ...p, slippage: NaN, slippagePips: null }));
    const d = timelineDivergences({ fills: t.fills, pairs }, t.pipSize);
    expect(d.all.filter((x) => x.kind === 'price')).toEqual([]);
    // Pips are derived from the price slippage when the engine gave only price units.
    const priceOnly = t.pairs.map((p) => ({ ...p, slippagePips: null }));
    expect(timelineDivergences({ fills: t.fills, pairs: priceOnly }, 0.0001).first!.text).toBe(
      'Acct entry +2.0p against Live',
    );
  });

  it('reads nothing at or after the replay head', () => {
    const cut = Date.parse('2026-10-08T10:00:02Z');
    const d = timelineDivergences({ fills: t.fills, pairs: t.pairs }, t.pipSize, 0.5, cut);
    expect(d.first).toBeNull();
    expect(d.all).toEqual([]);
  });

  it('names sources the way the chart marks them', () => {
    expect(timelineSourceTag('broker')).toBe('Acct');
    expect(timelineSourceTag('venue')).toBe('venue');
  });
});
