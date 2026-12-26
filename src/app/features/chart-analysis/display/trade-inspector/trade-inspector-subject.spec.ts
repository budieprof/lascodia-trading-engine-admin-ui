import { describe, expect, it } from 'vitest';

import type { DisplayMark } from '../mark-model';
import type { InspectorRecord } from '../inspector/inspector-model';
import { TIMELINE } from './trade-inspector.fixtures';
import { subjectFromRecord } from './trade-inspector-subject';

const mark = (over: Partial<DisplayMark>): DisplayMark => ({
  id: 'm',
  recordId: 1,
  source: 'closed',
  sourceClass: 'broker',
  kind: 'entry',
  symbol: 'EURUSD',
  timeMs: 0,
  price: 1.1,
  side: 'buy',
  barSide: 'below',
  open: false,
  color: '',
  compact: '',
  label: '',
  ...over,
});
const record = (
  over: Partial<DisplayMark>,
  extra: Partial<InspectorRecord> = {},
): InspectorRecord => ({
  mark: mark(over),
  ...extra,
});

describe('trade inspector subject from a P0 record', () => {
  it('opens an engine position by its id, with the currency the chart recorded', () => {
    expect(
      subjectFromRecord(
        record(
          { source: 'closed', recordId: 501, id: 'closed:broker:501:entry' },
          { currency: 'USD' },
        ),
        { pipSize: 0.0001 },
      ),
    ).toMatchObject({
      source: 'account',
      positionId: 501,
      accountCurrency: 'USD',
      markId: 'closed:broker:501:entry',
      pipSize: 0.0001,
    });
  });

  it('carries a broker timeline fill’s order, position, signal and account ids exactly', () => {
    const s = subjectFromRecord(record({ source: 'timeline', recordId: 'acct:9001:entry' }), {
      timeline: TIMELINE,
      currencyOf: (id) => (id === 17 ? 'EUR' : null),
    });
    expect(s).toMatchObject({
      source: 'account',
      orderId: 9001,
      positionId: 501,
      signalId: 4401,
      accountId: 17,
      strategyId: 77,
      timelineFillId: 'acct:9001:entry',
      accountCurrency: 'EUR',
      pipSize: 0.0001,
    });
  });

  it('treats a backtest fill as a simulation and finds nothing for an unknown fill', () => {
    expect(
      subjectFromRecord(record({ source: 'timeline', recordId: 'bt:1:entry' }), {
        timeline: TIMELINE,
      }),
    ).toMatchObject({ source: 'simulation', timelineFillId: 'bt:1:entry' });
    expect(
      subjectFromRecord(record({ source: 'timeline', recordId: 'nope' }), { timeline: TIMELINE }),
    ).toBeNull();
  });

  it('opens a Strategy Tester trade from the facts the page supplies, else nothing', () => {
    const tester = { number: 3 } as never;
    const r = record(
      { source: 'timeline', sourceClass: 'backtest' },
      { tester: { scriptKey: 'K', tradeIndex: 3 } },
    );
    expect(
      subjectFromRecord(r, { tester: (k, n) => (k === 'K' && n === 3 ? tester : null) }),
    ).toMatchObject({ source: 'simulation', tester });
    expect(subjectFromRecord(r, {})).toBeNull();
  });

  it('opens a paper row by its id and leaves external positions and annotations to the P0 popover', () => {
    const paper = { id: 88, strategyId: 77, strategyName: 'S', pipSize: 0.0001 } as never;
    expect(
      subjectFromRecord(record({ source: 'paper', recordId: 88 }), { paper: [paper] }),
    ).toMatchObject({ source: 'paper', paperExecutionId: 88, strategyId: 77 });
    expect(
      subjectFromRecord(record({ source: 'paper', recordId: 89 }), { paper: [paper] }),
    ).toBeNull();
    expect(subjectFromRecord(record({ source: 'external', recordId: 5 }))).toBeNull();
    expect(subjectFromRecord(record({ source: 'events', recordId: 'x' }))).toBeNull();
    expect(subjectFromRecord(record({ source: 'closed', recordId: 'abc' }))).toBeNull();
  });
});
