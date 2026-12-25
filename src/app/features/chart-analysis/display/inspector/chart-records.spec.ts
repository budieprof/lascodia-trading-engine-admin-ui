import { describe, expect, it } from 'vitest';
import { DENSE_PAPER, DENSE_SHARED_IDS } from '../../overlays/__fixtures__/eurusd-h1-dense';
import type { ChartPosition } from '../../overlays/trade-layer';
import type { ScriptParityTimeline } from '@features/scripting/api/scripting-api.types';
import { chartRecords } from './chart-records';
import { includesMark } from '../strategy-filter/strategy-filter';

const rows: Parameters<typeof chartRecords>[0] = {
  symbol: 'EURUSD',
  paper: DENSE_PAPER,
  closed: [],
  replay: null,
  timeline: null,
  units: { distanceUnit: 0.0001, distanceLabel: 'pips', quantityDecimals: 2 },
  inScope: (id) => id === 71,
  currencyOf: () => 'USD',
};

describe('chart record adapter', () => {
  it('keeps both original legs of every trade and never snaps the fourteen shared entries', () => {
    const records = chartRecords(rows);
    expect(records.size).toBe(120);
    const shared = DENSE_SHARED_IDS.map((id) => records.get('paper:paper:' + id + ':entry')!);
    expect(new Set(shared.map((r) => r.mark.timeMs)).size).toBe(14);
    DENSE_PAPER.forEach((r) => {
      const item = records.get('paper:paper:' + r.id + ':entry')!;
      expect(item.mark).toMatchObject({
        recordId: r.id,
        timeMs: Date.parse(r.entryAt),
        price: r.entryPrice,
        quantity: r.lotSize,
        strategyId: r.strategyId,
      });
      expect(item.exit).toEqual({ timeMs: Date.parse(r.closedAt!), price: r.exitPrice });
      expect(records.get('paper:paper:' + r.id + ':exit')!.mark.price).toBe(r.exitPrice);
    });
    expect([...records.values()].filter((r) => includesMark({ ids: [1208] }, r.mark))).toHaveLength(
      20,
    );
    expect([...records.values()].filter((r) => includesMark({ ids: [9999] }, r.mark))).toEqual([]);
  });

  it('accepts only browser trades during replay, including an empty replay book', () => {
    expect(chartRecords({ ...rows, replay: [] }).size).toBe(0);
    const result = chartRecords({
      ...rows,
      replay: [
        {
          id: 1,
          side: 'sell',
          entry: 1.12,
          entrySpread: 0,
          lots: 0.25,
          openedAt: 456,
          stop: null,
          target: null,
        },
      ],
    });
    expect([...result.values()].map((r) => r.mark.sourceClass)).toEqual(['replay']);
  });

  it('retains broker and simulated classes, quantities and unanswered outcomes', () => {
    const closed = {
      id: 2,
      symbol: 'EURUSD',
      tradingAccountId: 71,
      direction: 'Long',
      openedAt: '2026-01-01T00:01:00Z',
      closedAt: '2026-01-01T02:00:00Z',
      averageEntryPrice: 1.2,
      closePrice: 1.21,
      tradedLots: 0.5,
      openLots: 0,
      pnlUnreconciledAt: '2026-01-05',
      realizedPnL: 0,
    } as ChartPosition;
    const records = chartRecords({
      ...rows,
      paper: [],
      closed: [closed, { ...closed, tradingAccountId: 75, id: 6 }, { ...closed, isPaper: true }],
    });
    expect(records.size).toBe(4);
    expect(records.get('closed:broker:2:exit')?.mark.quantity).toBe(0.5);
    expect(records.get('closed:paper:2:exit')?.pnl).toBeUndefined();
  });

  it('matches unsorted timeline fills to their own time and colour and excludes other accounts', () => {
    const fill = {
      source: 'broker',
      timeUtc: '2026-01-02T12:00:00Z',
      kind: 'entry',
      price: 1.3,
      side: 'Buy',
      lots: 0.2,
    };
    const timeline = {
      symbol: 'EURUSD',
      strategyId: 4,
      pairs: [],
      fills: [
        { ...fill, id: 'a', accountId: 71 },
        { ...fill, id: 'other', accountId: 9 },
        { ...fill, id: 'b', source: 'emulator', price: 0.3, timeUtc: '2026-01-01T12:00:00Z' },
      ],
    } as unknown as ScriptParityTimeline;
    const records = chartRecords({ ...rows, paper: [], timeline });
    expect(records.size).toBe(2);
    expect(records.get('timeline:broker:a:entry')?.mark).toMatchObject({
      price: 1.3,
      timeMs: Date.parse(fill.timeUtc),
    });
    expect(records.get('timeline:script:b:entry')?.mark.label).toContain('Live');
    expect(timeline.fills[0].id).toBe('a');
  });
});

it('retains console annotations separately, including duplicate rungs and the original rollover instant', () => {
  const base = {
    time: 3000,
    color: 'blue',
    shape: 'square' as const,
    position: 'aboveBar' as const,
    text: 'R2',
  };
  const options = {
    ...rows,
    paper: [],
    annotations: {
      Rung: [
        { ...base, recordId: 88 },
        { ...base, recordId: 88 },
      ],
      Signal: [{ ...base, recordId: 123, text: '#123', shape: 'arrowUp' as const }],
      Analysis: [{ ...base, text: 'W24 fired', price: 1.5 }],
      Rollover: [{ ...base, text: 'Roll A→B', sourceTime: 3045 }],
    },
  };
  const records = chartRecords(options);
  expect(records.size).toBe(5);
  expect([...records.values()].map((r) => r.mark.recordId)).toEqual([
    123,
    88,
    88,
    '24',
    expect.any(String),
  ]);
  expect([...records.values()][4].mark.timeMs).toBe(3045);
  expect([...records.values()][0].mark.annotation).toEqual({ type: 'Signal', glyph: '▲' });
  expect([...records.values()][3].mark.price).toBe(1.5);
  expect(
    [...records.values()].every(({ mark }) => mark.kind === 'event' && mark.sourceClass === null),
  ).toBe(true);
  expect(chartRecords({ ...options, replay: [] }).size).toBe(0);
});
