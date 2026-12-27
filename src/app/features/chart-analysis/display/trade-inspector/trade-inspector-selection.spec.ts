import { signal } from '@angular/core';
import { expect, it } from 'vitest';
import type { ChartTrade } from '../../scripts/chart-script.model';
import type { InspectorRecord } from '../inspector/inspector-model';
import type { TradeInspectorSubject } from './trade-inspector.types';
import { tradeInspectorSelection } from './trade-inspector-selection';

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
