import { describe, expect, it } from 'vitest';
import type { ReportTrade } from '@features/scripting/report/strategy-report.model';
import type { InspectorRecord } from '../display/inspector/inspector-model';
import { markReplay, reportReplays } from './replay-selection';

const pair: InspectorRecord = {
  mark: {
    id: 'closed:broker:7:exit',
    recordId: 7,
    source: 'closed',
    sourceClass: 'broker',
    kind: 'exit',
    symbol: 'EURUSD',
    timeMs: 2456,
    price: 1.2,
    side: 'buy',
    barSide: 'above',
    open: false,
    color: '',
    label: 'Target hit',
    compact: '+12',
  },
  entry: { timeMs: 1123, price: 1.1 },
  exit: { timeMs: 2456, price: 1.2 },
  pnl: 12,
};
const selection = { label: 'Trade #7', openedAt: 1123, closedAt: 2456 };

describe('C23 recorded trade selections', () => {
  it('takes the paired entry even on an exit and never copies the outcome', () => {
    expect(markReplay(pair)).toEqual(selection);
    expect(
      markReplay({
        ...pair,
        mark: { ...pair.mark, source: 'timeline' },
        tester: { scriptKey: 'k', tradeIndex: 7 },
      }),
    ).toEqual(selection);
    expect(
      markReplay({
        ...pair,
        mark: { ...pair.mark, kind: 'entry', source: 'paper', open: true },
        exit: undefined,
      }),
    ).toEqual({ ...selection, closedAt: null });
  });

  it('never infers the missing side of a standalone fill', () => {
    const mark = { ...pair.mark, source: 'timeline' as const };
    expect(markReplay({ mark })).toBeNull();
    expect(markReplay({ mark: { ...mark, kind: 'entry' } })).toEqual({
      ...selection,
      openedAt: 2456,
      closedAt: null,
    });
  });

  it('rejects annotations, exposure, replay paper, missing or reversed legs', () => {
    expect(markReplay(null)).toBeNull();
    for (const source of ['events', 'external', 'account', 'replay'] as const)
      expect(markReplay({ ...pair, mark: { ...pair.mark, source } })).toBeNull();
    expect(markReplay({ ...pair, entry: undefined })).toBeNull();
    expect(markReplay({ ...pair, exit: undefined })).toBeNull();
    expect(markReplay({ ...pair, exit: { timeMs: 800, price: 1.2 } })).toBeNull();
  });

  it('uses the exact report instants by number and rejects invalid times', () => {
    const report = [
      { number: 7, entryTime: 1123, exitTime: 2456, isOpen: false },
      { number: 2, entryTime: 0, exitTime: null, isOpen: true },
      { number: 3, entryTime: 1123, exitTime: null, isOpen: false },
      { number: 4, entryTime: NaN, exitTime: null, isOpen: true },
    ] as ReportTrade[];
    expect([...reportReplays(report)]).toEqual([
      [7, selection],
      [2, { label: 'Trade #2', openedAt: 0, closedAt: null }],
    ]);
  });
});
