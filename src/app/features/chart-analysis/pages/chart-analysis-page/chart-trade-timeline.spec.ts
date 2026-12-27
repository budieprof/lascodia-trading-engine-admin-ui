import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { TIMELINE } from '../../display/trade-inspector/trade-inspector.fixtures';
import { subjectFromRecord } from '../../display/trade-inspector/trade-inspector-subject';
import { chartRecords } from '../../display/inspector/chart-records';
import { strategyCandidates } from '../../display/strategy-filter/strategy-filter';
import { ChartTradeTimeline } from './chart-trade-timeline';

ensureTestBed();
afterEach(() => TestBed.resetTestingModule());

function setup(readable = true) {
  const identity = signal('org1/user1');
  const strategies = signal(true);
  const orders = signal(true);
  const accountIds = signal([17]);
  const accountIdsKey = computed(() => accountIds().join(','));
  const pending: Subject<unknown>[] = [];
  const getParityTimeline = vi.fn(() => {
    const request = new Subject<unknown>();
    pending.push(request);
    return request;
  });
  const options = {
    strategyId: () => 77,
    symbol: () => 'EURUSD',
    bars: () => [],
    scriptStrategies: { getParityTimeline } as never,
    readability: readable ? { identity, accountIdsKey, accountIds, strategies, orders } : undefined,
  };
  const chart = TestBed.runInInjectionContext(() => new ChartTradeTimeline(options));
  chart.show.set(true);
  TestBed.tick();
  return { chart, pending, identity, strategies, orders, accountIds };
}

const first = TIMELINE.fills[0];
const actual = TIMELINE.fills[1];
const correction = { ...actual, orderId: 9008, lots: 0.12 };
const partial = { ...actual, id: 'partial', lots: 0.05 };
const other = { ...actual, accountId: 18, orderId: 1001 };
const data = {
  ...TIMELINE,
  fills: [first, other, actual, partial, { ...partial }, correction, { ...other, id: 'outside' }],
  pairs: [
    TIMELINE.pairs[0],
    { ...TIMELINE.pairs[0] },
    { ...TIMELINE.pairs[0], toFillId: 'outside' },
  ],
  notes: ['private note about account 18'],
};
const reply = { status: true, data };

describe('readability trade timeline', () => {
  it('shares distinct scoped fills across the picker, chart, summary and linked trade', () => {
    const { chart, pending } = setup();
    const original = structuredClone(data);
    pending[0].next(reply);
    const timeline = chart.data()!;
    expect(strategyCandidates('EURUSD', [], timeline)[0].timelineFills).toBe(3);
    expect(timeline.fills).toEqual([first, correction, partial]);
    expect(timeline.pairs).toEqual([TIMELINE.pairs[0]]);
    expect(chart.info()).toContain('3 fills');
    expect(chart.info()).not.toContain('private note');
    expect(chart.markers()).toHaveLength(3);
    const records = chartRecords({
      symbol: 'EURUSD',
      paper: [],
      closed: [],
      replay: null,
      timeline,
      inScope: (id) => id === 17,
      currencyOf: () => 'USD',
      units: { distanceUnit: 0.0001, distanceLabel: 'pips', quantityDecimals: 2 },
    });
    expect(records.size).toBe(3);
    const selected = records.get('timeline:broker:acct:9001:entry:entry')!;
    expect(selected.mark.quantity).toBe(0.12);
    expect(subjectFromRecord(selected, { timeline })).toMatchObject({
      orderId: 9008,
      accountId: 17,
    });
    expect(data).toEqual(original);
  });

  it.each(['account', 'organisation', 'strategies', 'orders'])(
    'retires loaded and pending timeline evidence immediately on %s changes',
    (change) => {
      const { chart, pending, identity, strategies, orders, accountIds } = setup();
      pending[0].next(reply);
      expect(chart.data()).not.toBeNull();
      if (change === 'account') accountIds.set([18]);
      if (change === 'organisation') identity.set('org2/user1');
      if (change === 'strategies') strategies.set(false);
      if (change === 'orders') orders.set(false);
      expect(chart.data()).toBeNull();
      expect(chart.markers()).toEqual([]);
      expect(chart.info()).not.toContain('fills');
      TestBed.tick();
      expect(pending[0].observed).toBe(false);
      pending[0].next(reply);
      expect(chart.data()).toBeNull();
      if (change === 'strategies') {
        expect(chart.info()).toContain('strategies.read');
        expect(pending).toHaveLength(1);
        strategies.set(true);
        TestBed.tick();
        expect(chart.data()).toBeNull();
      }
      expect(pending).toHaveLength(2);
      pending[1].next(reply);
      const broker = chart.data()!.fills.filter((f) => f.source === 'broker');
      if (change === 'orders') expect(broker).toEqual([]);
      else
        expect(broker.map((f) => f.accountId)).toEqual(change === 'account' ? [18, 18] : [17, 17]);
      accountIds.set([...accountIds()]);
      TestBed.tick();
      expect(pending).toHaveLength(2);
    },
  );

  it('keeps a reused fill number distinct across classes, legs and accounts without guessing pairs', () => {
    const { chart, pending, accountIds } = setup();
    accountIds.set([17, 18]);
    TestBed.tick();
    const fills = [
      { ...first, id: actual.id },
      actual,
      { ...actual, kind: 'exit', orderId: 9050 },
      { ...other, lots: 0.25 },
      partial,
    ];
    pending.at(-1)!.next({
      status: true,
      data: { ...TIMELINE, fills, pairs: [{ ...TIMELINE.pairs[0], fromFillId: partial.id }] },
    });
    const timeline = chart.data()!;
    expect(timeline.fills).toEqual(fills);
    expect(timeline.pairs).toEqual([]);
    expect(chart.info()).toContain('ambiguous');
    const records = chartRecords({
      symbol: 'EURUSD',
      paper: [],
      closed: [],
      timeline,
      replay: null,
      inScope: () => true,
      currencyOf: () => 'USD',
      units: { distanceUnit: 0.0001, distanceLabel: 'pips', quantityDecimals: 2 },
    });
    expect(records.size).toBe(5);
    const subjects = [...records.values()].map((row) => subjectFromRecord(row, { timeline }));
    expect(subjects.map((s) => [s?.source, s?.accountId, s?.orderId])).toEqual([
      ['simulation', undefined, undefined],
      ['account', 17, 9001],
      ['account', 17, 9050],
      ['account', 18, 1001],
      ['account', 17, 9001],
    ]);
  });

  it('keeps the original timeline and markers on the legacy path', () => {
    const { chart, pending, strategies, accountIds } = setup(false);
    pending[0].next(reply);
    strategies.set(false);
    accountIds.set([18]);
    TestBed.tick();
    expect(chart.data()).toBe(data);
    expect(chart.markers()).toHaveLength(7);
    expect(chart.info()).toContain('private note');
    expect(pending).toHaveLength(1);
  });
});
