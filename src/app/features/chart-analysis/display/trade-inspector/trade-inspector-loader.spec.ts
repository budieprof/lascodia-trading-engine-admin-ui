import { TestBed } from '@angular/core/testing';
import { Subject, of, type Observable } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ensureTestBed } from '@core/testing/zoneless-test-bed';

import { TradeInspectorLoader } from './trade-inspector-loader';
import { TradeInspectorReads } from './trade-inspector-reads.service';
import {
  CHAIN,
  CLOSED_POSITION,
  DOSSIER,
  LIFECYCLE,
  MODEL,
  ORDER,
  REGIME,
  REJECTIONS,
  SIGNAL,
  STORY,
  TIMELINE,
} from './trade-inspector.fixtures';
import { ok, unavailable, type ReadState } from './trade-inspector.types';

ensureTestBed();

type Reads = Record<keyof TradeInspectorReads, ReturnType<typeof vi.fn>>;

function fakeReads(
  over: Partial<
    Record<keyof TradeInspectorReads, (...a: never[]) => Observable<ReadState<unknown>>>
  > = {},
): Reads {
  const base: Record<string, (...a: never[]) => Observable<ReadState<unknown>>> = {
    position: () => of(ok(CLOSED_POSITION)),
    lifecycle: () => of(ok(LIFECYCLE)),
    order: () => of(ok(ORDER)),
    orderTiming: () => of(ok({ orderId: 9001 })),
    signal: () => of(ok(SIGNAL)),
    story: () => of(ok(STORY)),
    rejections: () => of(ok(REJECTIONS)),
    regime: () => of(ok([REGIME])),
    model: () => of(ok(MODEL)),
    dossier: () => of(ok(DOSSIER)),
    chain: () => of(ok({ chain: CHAIN, revisions: [] })),
    timeline: () => of(ok(TIMELINE)),
    decisionRecord: () => of(unavailable('engine-gap', 'gap')),
    competitors: () => of(unavailable('engine-gap', 'gap')),
    ...over,
  };
  return Object.fromEntries(
    Object.entries(base).map(([k, f]) => [k, vi.fn(f)]),
  ) as unknown as Reads;
}

function setup(reads: Reads) {
  TestBed.configureTestingModule({
    providers: [TradeInspectorLoader, { provide: TradeInspectorReads, useValue: reads }],
  });
  return TestBed.inject(TradeInspectorLoader);
}

afterEach(() => TestBed.resetTestingModule());

const NOW = Date.parse('2026-12-25T00:00:00Z');

describe('trade inspector loader', () => {
  it('follows position → order → signal and reads each linked record by its id', () => {
    const reads = fakeReads();
    const loader = setup(reads);
    loader.open({ source: 'account', symbol: 'EURUSD', positionId: 501 }, NOW);
    expect(reads.position).toHaveBeenCalledWith(501);
    expect(reads.lifecycle).toHaveBeenCalledWith(501);
    expect(reads.order).toHaveBeenCalledWith(9001);
    expect(reads.chain).toHaveBeenCalledWith(9001);
    expect(reads.orderTiming).toHaveBeenCalledWith(9001);
    expect(reads.signal).toHaveBeenCalledWith(4401);
    expect(reads.story).toHaveBeenCalledWith(4401);
    expect(reads.rejections).toHaveBeenCalledWith(4401);
    expect(reads.model).toHaveBeenCalledWith(31);
    const decided = Date.parse(SIGNAL.generatedAt);
    expect(reads.regime).toHaveBeenCalledWith(4401, decided);
    // The dossier as of the decision — never "now".
    expect(reads.dossier).toHaveBeenCalledWith(77, decided);
    const [sid, from, to] = reads.timeline.mock.calls[0] as number[];
    expect(sid).toBe(77);
    expect(from).toBe(Date.parse('2026-10-06T10:00:03Z'));
    expect(to).toBe(Date.parse('2026-10-10T14:00:00Z'));
    const ev = loader.evidence();
    expect(Object.values(ev).filter((r) => r.state === 'loading')).toEqual([]);
    expect(ev.signal).toEqual(ok(SIGNAL));
    expect(ev.decisionRecord).toMatchObject({ reason: 'engine-gap' });
  });

  it.each([{ tradingAccountId: 18 }, { id: 77 }, { symbol: 'GBPUSD' }])(
    'does not follow a position answer outside the selected trade %j',
    (patch) => {
      const reads = fakeReads({ position: () => of(ok({ ...CLOSED_POSITION, ...patch })) });
      const loader = setup(reads);
      loader.open({ source: 'account', symbol: 'EURUSD', positionId: 501, accountId: 17 }, NOW);
      expect(loader.evidence().position).toMatchObject({ state: 'unavailable', reason: 'hidden' });
      expect(reads.lifecycle).not.toHaveBeenCalled();
      expect(reads.order).not.toHaveBeenCalled();
      expect(reads.chain).not.toHaveBeenCalled();
      expect(reads.signal).not.toHaveBeenCalled();
    },
  );

  it('rejects mismatched order and investigation answers without following their signal', () => {
    const reads = fakeReads({
      order: () => of(ok({ ...ORDER, tradingAccountId: 99 })),
      orderTiming: () => of(ok({ orderId: 72 })),
      chain: () => of(ok({ chain: { ...CHAIN, tradingAccountId: 99 }, revisions: [] })),
    });
    const loader = setup(reads);
    loader.open({ source: 'account', symbol: 'EURUSD', positionId: 501, accountId: 17 }, NOW);
    const { position, order, orderTiming, chain } = loader.evidence();
    expect(position).toEqual(ok(CLOSED_POSITION));
    for (const read of [order, orderTiming, chain])
      expect(read).toMatchObject({ state: 'unavailable', reason: 'hidden' });
    expect(reads.signal).not.toHaveBeenCalled();
    expect(reads.dossier).not.toHaveBeenCalled();
  });

  it('words every link that is not recorded instead of guessing one', () => {
    const reads = fakeReads({ position: () => of(ok({ ...CLOSED_POSITION, openOrderId: null })) });
    const loader = setup(reads);
    loader.open({ source: 'account', symbol: 'EURUSD', positionId: 501 }, NOW);
    const ev = loader.evidence();
    expect(ev.order).toMatchObject({ reason: 'not-linked', text: 'no opening order is linked' });
    expect(ev.chain).toMatchObject({ reason: 'not-linked' });
    expect(ev.signal).toMatchObject({
      reason: 'not-linked',
      text: 'no signal is linked to this trade',
    });
    expect(ev.dossier).toMatchObject({
      reason: 'not-linked',
      text: 'no strategy is recorded for this trade',
    });
    expect(reads.order).not.toHaveBeenCalled();
    expect(reads.signal).not.toHaveBeenCalled();
  });

  it('keeps reading what it can when a link’s record is unreadable', () => {
    const reads = fakeReads({ order: () => of(unavailable('not-entitled', 'Needs orders.read')) });
    const loader = setup(reads);
    loader.open(
      { source: 'account', symbol: 'EURUSD', positionId: 501, signalId: 4401, strategyId: 77 },
      NOW,
    );
    expect(reads.signal).toHaveBeenCalledWith(4401);
    expect(loader.evidence().order).toMatchObject({ reason: 'not-entitled' });
    expect(loader.evidence().signal.state).toBe('ok');
  });

  it('keeps a separate inspector timeline read in the same scope and counts each partial fill once', () => {
    const [intended, actual] = TIMELINE.fills;
    const outside = { ...actual, id: 'other', accountId: 18 };
    const partial = { ...actual, id: 'partial', lots: 0.1 };
    const rows = {
      ...TIMELINE,
      fills: [intended, actual, outside, partial, { ...partial }],
      pairs: [TIMELINE.pairs[0], { ...TIMELINE.pairs[0], toFillId: 'other' }],
    };
    const reads = fakeReads({ timeline: () => of(ok(rows)) });
    const loader = setup(reads);
    const subject = {
      source: 'account' as const,
      symbol: 'EURUSD',
      positionId: 501,
      accountId: 17,
    };
    loader.open(subject, NOW);
    expect(loader.evidence().timeline).toMatchObject({
      state: 'ok',
      data: { fills: [intended, actual, partial], pairs: [TIMELINE.pairs[0]] },
    });
    loader.open(
      { source: 'paper', symbol: 'EURUSD', strategyId: 77, signalId: 4401, timelineAccounts: [] },
      NOW,
    );
    expect(loader.evidence().timeline).toMatchObject({
      state: 'ok',
      data: { fills: [intended], pairs: [] },
    });
  });

  it.each([{ symbol: 'GBPUSD' }, { strategyId: 91 }])(
    'rejects a mismatched trade timeline %j',
    (patch) => {
      const reads = fakeReads({ timeline: () => of(ok({ ...TIMELINE, ...patch })) });
      const loader = setup(reads);
      loader.open({ source: 'account', symbol: 'EURUSD', positionId: 501, accountId: 17 }, NOW);
      expect(loader.evidence().timeline).toMatchObject({ state: 'unavailable', reason: 'hidden' });
    },
  );

  it('does not guess a historical comparison when the same fill ID belongs to multiple sources', () => {
    const [first, actual] = TIMELINE.fills;
    const timeline = { ...TIMELINE, fills: [{ ...first, id: actual.id }, actual] };
    const reads = fakeReads({ timeline: () => of(ok(timeline)) });
    const loader = setup(reads);
    loader.open({ source: 'account', symbol: 'EURUSD', positionId: 501, accountId: 17 }, NOW);
    expect(loader.evidence().timeline).toMatchObject({
      state: 'unavailable',
      text: expect.stringContaining('ambiguous'),
    });
    expect(loader.evidence().position).toEqual(ok(CLOSED_POSITION));
  });

  it('asks the engine nothing for a Strategy Tester or replay trade', () => {
    const reads = fakeReads();
    const loader = setup(reads);
    loader.open({ source: 'replay', symbol: 'EURUSD' }, NOW);
    for (const f of Object.values(reads)) expect(f).not.toHaveBeenCalled();
    expect(loader.evidence().position).toMatchObject({ reason: 'not-applicable' });
    expect(loader.evidence().timeline).toMatchObject({ reason: 'not-applicable' });
  });

  it('reads a paper execution’s signal and strategy, and no broker records', () => {
    const reads = fakeReads();
    const loader = setup(reads);
    loader.open(
      { source: 'paper', symbol: 'EURUSD', signalId: 4401, strategyId: 77, paperExecutionId: 88 },
      NOW,
    );
    expect(reads.position).not.toHaveBeenCalled();
    expect(reads.order).not.toHaveBeenCalled();
    expect(reads.signal).toHaveBeenCalledWith(4401);
    expect(loader.evidence().chain).toMatchObject({ reason: 'not-applicable' });
  });

  it('discards answers still in flight for the previous trade', () => {
    const slow = new Subject<ReadState<unknown>>();
    const reads = fakeReads({
      position: (id: never) =>
        (id as number) === 1 ? slow : of(ok({ ...CLOSED_POSITION, id: 2, openOrderId: null })),
    });
    const loader = setup(reads);
    loader.open({ source: 'account', symbol: 'EURUSD', positionId: 1 }, NOW);
    loader.open({ source: 'account', symbol: 'EURUSD', positionId: 2 }, NOW);
    slow.next(ok({ ...CLOSED_POSITION, id: 1 }));
    expect(slow.observed).toBe(false);
    expect((loader.evidence().position as { data: { id: number } }).data.id).toBe(2);
  });
});
