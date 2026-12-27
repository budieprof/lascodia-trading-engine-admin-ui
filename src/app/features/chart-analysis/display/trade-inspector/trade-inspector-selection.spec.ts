import { signal } from '@angular/core';
import { expect, it } from 'vitest';
import type { ChartTrade } from '../../scripts/chart-script.model';
import type { InspectorRecord } from '../inspector/inspector-model';
import type { TradeInspectorSubject } from './trade-inspector.types';
import { tradeInspectorSelection } from './trade-inspector-selection';
import { DENSE_PAPER } from '../../overlays/__fixtures__/eurusd-h1-dense';
import { CLOSED_POSITION, TIMELINE } from './trade-inspector.fixtures';

function setup() {
  const row = {
    mark: { id: 'paper:paper:7:entry', recordId: 7, quantity: 0.01, timeMs: 1234, price: 1.12345 },
  } as InspectorRecord;
  const records = new Map([[row.mark.id, row]]);
  const run = { key: 'fixture' };
  const scope = {
    context: 'owner/account/EURUSD/H1/live',
    permissions: ['strategies.read', 'orders.read'],
    records,
    run,
  };
  const read = signal<Omit<typeof scope, 'run'> & { run: typeof run | null }>(scope);
  const { subject, detail } = tradeInspectorSelection(read);
  const trade = { number: 7 } as ChartTrade;
  detail.set({ run, trade });
  const paper: TradeInspectorSubject = {
    source: 'paper',
    symbol: 'EURUSD',
    markId: row.mark.id,
    paperExecutionId: 7,
  };
  subject.set(paper);
  expect(subject()).toBe(paper);
  expect(detail()?.trade).toBe(trade);
  return { scope, read, subject, detail, paper, row };
}

it.each([
  { context: 'other organisation' },
  { context: 'other account' },
  { context: 'replay cut' },
  { permissions: ['orders.read'] },
])('clears both detail views on %j without reopening on return', (patch) => {
  const { scope, read, subject, detail } = setup();
  read.set({ ...scope, ...patch });
  expect(subject()).toBeNull();
  expect(detail()).toBeNull();
  read.set(scope);
  expect(subject()).toBeNull();
  expect(detail()).toBeNull();
});

it('keeps the same dock across an identical poll but drops a correction with the same mark ID', () => {
  const { scope, read, subject, detail, paper, row } = setup();
  const corrected = { ...row, mark: { ...row.mark, quantity: 0.73 } };
  read.set({
    ...scope,
    permissions: [...scope.permissions].reverse(),
    records: new Map([[row.mark.id, structuredClone(row)]]),
  });
  expect(subject()).toBe(paper);
  read.set({ ...scope, records: new Map([[row.mark.id, corrected]]) });
  expect(subject()).toBeNull();
  expect(detail()?.run).toBe(scope.run);
});

it.each(['paper', 'closed', 'timeline'])(
  'expires the dock on a %s correction outside the marker fields',
  (source) => {
    const { scope, row } = setup();
    const paper = { ...DENSE_PAPER[0], stopLoss: 1.112 };
    const timeline = TIMELINE.fills[1];
    const initial = {
      ...scope,
      paper: [paper],
      closed: [CLOSED_POSITION],
      timeline: [timeline],
    };
    const read = signal(initial);
    const selection = tradeInspectorSelection(read);
    const subject: TradeInspectorSubject = {
      source: source === 'paper' ? 'paper' : 'account',
      markId: row.mark.id,
      symbol: 'EURUSD',
      ...(source === 'paper'
        ? { paper, paperExecutionId: paper.id }
        : source === 'closed'
          ? { accountId: 17, positionId: CLOSED_POSITION.id }
          : { timelineFillId: timeline.id, orderId: timeline.orderId }),
    };
    selection.subject.set(subject);
    read.set({
      ...initial,
      paper: [{ ...paper }],
      closed: [{ ...CLOSED_POSITION }],
      timeline: [{ ...timeline }],
    });
    expect(selection.subject()).toBe(subject);
    read.set({
      ...initial,
      paper: source === 'paper' ? [{ ...paper, stopLoss: 1.115 }] : [paper],
      closed: source === 'closed' ? [{ ...CLOSED_POSITION, openOrderId: 34 }] : [CLOSED_POSITION],
      timeline: source === 'timeline' ? [{ ...timeline, orderId: 35 }] : [timeline],
    });
    expect(selection.subject()).toBeNull();
    read.set(initial);
    expect(selection.subject()).toBeNull();
  },
);

it('never restores a withdrawn record on a late return', () => {
  const { scope, read, subject } = setup();
  read.set({ ...scope, records: new Map() });
  expect(subject()).toBeNull();
  read.set(scope);
  expect(subject()).toBeNull();
});

it.each([null, { key: 'fixture' }])(
  'invalidates both Tester details on a suspended or replaced run %j',
  (run) => {
    const { scope, read, subject, detail } = setup();
    subject.set({
      source: 'simulation',
      symbol: 'EURUSD',
      tester: { number: 7 },
    } as TradeInspectorSubject);
    read.set({ ...scope, run });
    expect(detail()).toBeNull();
    expect(subject()).toBeNull();
    read.set(scope);
    expect(detail()).toBeNull();
    expect(subject()).toBeNull();
  },
);
