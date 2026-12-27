import { describe, expect, it } from 'vitest';

import { instrumentFacts } from '../datafeed/instrument-facts';
import {
  PREVIEW_MAX_AGE_MS,
  editProblems,
  editSpec,
  entryMoveRisk,
  onTick,
  orderLevelRisk,
  pnlPriceNote,
  positionRisk,
  closeOutcomeFromAck,
  unknownFailure,
  definiteRefusal,
  demoOnlyProblem,
  allowedEditAccounts,
  allowedRealAccounts,
  isRealAccount,
  snapToTick,
  staleReason,
  visibleRecords,
  CONFIRMED_VISIBLE_MS,
  commandVerdict,
  holdReleased,
  newlyTimedOut,
  resolveEditAccount,
  type EditBasis,
  type EditSpec,
} from './live-order-edit';
import type { OrderEntryMovePreview, PositionChangePreview } from './manual-trading.types';

const EURUSD_PAIR = {
  id: 1,
  symbol: 'EURUSD',
  baseCurrency: 'EUR',
  quoteCurrency: 'USD',
  decimalPlaces: 5,
  contractSize: 100_000,
  minLotSize: 0.01,
  maxLotSize: 100,
  lotStep: 0.01,
  isActive: true,
  assetClass: 'FxMajor',
};
const FACTS = instrumentFacts('EURUSD', { pair: EURUSD_PAIR });
const SPEC = editSpec(FACTS) as EditSpec;
const QUOTE = { bid: 1.1, ask: 1.1001 };

describe('live order editing: specification (P1-E)', () => {
  it('reads the tick and decimals from a broker row', () => {
    expect(SPEC).toEqual({ symbol: 'EURUSD', tickSize: 0.00001, decimals: 5 });
  });

  it('refuses a missing, resolving or guessed specification', () => {
    expect(editSpec(null)).toMatch(/not loaded/);
    expect(editSpec({ ...FACTS, resolving: true })).toMatch(/still being resolved/);
    expect(editSpec(instrumentFacts('ZZZTEST'))).toMatch(/only guessed/);
    expect(editSpec({ ...FACTS, tickSize: 0 })).toMatch(/no valid tick/);
  });

  it('snaps to the tick, including a coarse one', () => {
    expect(snapToTick(1.0975049, SPEC)).toBe(1.0975);
    expect(snapToTick(1.097506, SPEC)).toBe(1.09751);
    const quarter: EditSpec = { symbol: 'ES', tickSize: 0.25, decimals: 2 };
    expect(snapToTick(5012.37, quarter)).toBe(5012.25);
    expect(snapToTick(5012.38, quarter)).toBe(5012.5);
    expect(onTick(5012.5, quarter)).toBe(true);
    expect(onTick(5012.3, quarter)).toBe(false);
  });
});

describe('live order editing: checks (P1-E)', () => {
  const stop = (to: number, over: object = {}) =>
    editProblems(
      { kind: 'positionStop', long: true, from: 1.097, to, quote: QUOTE, ...over },
      SPEC,
    );

  it('passes a legal stop move', () => {
    expect(stop(1.0975)).toEqual([]);
  });

  it('M4: names an off-step price, the nearest one on the step, and that the broker may need a coarser tick', () => {
    const quarter: EditSpec = { symbol: 'ES', tickSize: 0.25, decimals: 2 };
    expect(
      editProblems(
        {
          kind: 'positionStop',
          long: true,
          from: 5000,
          to: 5001.1,
          quote: { bid: 5010, ask: 5010.25 },
        },
        quarter,
      ),
    ).toEqual([expect.stringContaining('nearest price on the step is 5001.00')]);
    expect(
      editProblems(
        {
          kind: 'positionStop',
          long: true,
          from: 5000,
          to: 5001.1,
          quote: { bid: 5010, ask: 5010.25 },
        },
        quarter,
      )[0],
    ).toContain('price step of 0.25 (the broker may require a coarser tick)');
  });

  it('refuses an unchanged level and an invalid price', () => {
    expect(stop(1.097)).toEqual(['The new price is the same as the old one.']);
    expect(stop(Number.NaN)).toEqual(['The new price is not a valid price.']);
    expect(stop(-1)).toEqual(['The new price is not a valid price.']);
  });

  it("keeps a long's stop at least one tick under the bid and a short's above the ask", () => {
    expect(stop(1.09999)).toEqual([]);
    expect(stop(1.1)).toEqual([expect.stringContaining('below the bid 1.10000')]);
    expect(
      editProblems(
        { kind: 'positionStop', long: false, from: 1.103, to: 1.1001, quote: QUOTE },
        SPEC,
      ),
    ).toEqual([expect.stringContaining('above the ask 1.10010')]);
    expect(
      editProblems(
        { kind: 'positionTarget', long: true, from: 1.106, to: 1.0999, quote: QUOTE },
        SPEC,
      ),
    ).toEqual([expect.stringContaining('target must stay above')]);
  });

  it('refuses a position edit without a live quote', () => {
    expect(stop(1.0975, { quote: null })).toEqual([expect.stringContaining('no live quote')]);
  });

  it("checks an order's stop and target against its entry", () => {
    const order = (kind: 'orderStop' | 'orderTarget', to: number, long = true) =>
      editProblems({ kind, long, from: 1.092, to, quote: QUOTE, orderEntry: 1.095 }, SPEC);
    expect(order('orderStop', 1.093)).toEqual([]);
    expect(order('orderStop', 1.096)).toEqual([expect.stringContaining('below its entry')]);
    expect(order('orderTarget', 1.094)).toEqual([expect.stringContaining('above its entry')]);
    expect(order('orderStop', 1.096, false)).toEqual([]);
  });

  it("keeps a pending order's entry on its side of the market for its type", () => {
    const entry = (executionType: string, long: boolean, to: number, levels?: object) =>
      editProblems(
        {
          kind: 'orderPrice',
          long,
          from: 1.095,
          to,
          quote: QUOTE,
          executionType,
          levels: levels as never,
        },
        SPEC,
      );
    expect(entry('Limit', true, 1.0999)).toEqual([]);
    expect(entry('Limit', true, 1.1001)).toEqual([
      'A buy limit must stay below the ask 1.10010: there it would fill at once.',
    ]);
    expect(entry('Limit', false, 1.0999)).toEqual([
      'A sell limit must stay above the bid 1.10000: there it would fill at once.',
    ]);
    expect(entry('Stop', true, 1.1)).toEqual([expect.stringContaining('buy stop must stay above')]);
    expect(entry('StopLimit', false, 1.1)).toEqual([
      expect.stringContaining('sell stop must stay below'),
    ]);
    expect(entry('Market', true, 1.09)).toEqual([expect.stringContaining('"Market"')]);
    expect(entry('Limit', true, 1.09, { stopLoss: 1.091, takeProfit: 1.1 })).toEqual([
      expect.stringContaining('stop 1.09100 would be on the wrong side'),
    ]);
    expect(entry('Limit', true, 1.09, { stopLoss: 1.087, takeProfit: 1.096 })).toEqual([]);
  });

  it('M1: refuses a stale or timeless quote when the time is given', () => {
    const now = 100_000;
    expect(stop(1.0975, { quote: { ...QUOTE, at: now - 4_000 }, now })).toEqual([]);
    expect(stop(1.0975, { quote: { ...QUOTE, at: now - 6_000 }, now })).toEqual([
      expect.stringContaining('6 s old'),
    ]);
    expect(stop(1.0975, { quote: QUOTE, now })).toEqual([
      expect.stringContaining('carries no usable time'),
    ]);
    // A future-dated quote never ages: more than 2 s ahead it counts as having no time.
    expect(stop(1.0975, { quote: { ...QUOTE, at: now + 1_500 }, now })).toEqual([]);
    expect(stop(1.0975, { quote: { ...QUOTE, at: now + 2_500 }, now })).toEqual([
      expect.stringContaining('ahead of our clock'),
    ]);
    expect(stop(1.0975, { quote: { ...QUOTE, ahead: true }, now })).toEqual([
      expect.stringContaining('ahead of our clock'),
    ]);
  });

  it('M2: never uses the bid for an unknown ask', () => {
    const noAsk = { bid: 1.1, ask: null };
    // A long's stop only needs the bid.
    expect(stop(1.0975, { quote: noAsk })).toEqual([]);
    // A short's stop and a buy entry need the ask.
    expect(
      editProblems(
        { kind: 'positionStop', long: false, from: 1.103, to: 1.1025, quote: noAsk },
        SPEC,
      ),
    ).toEqual([expect.stringContaining('ask is not known')]);
    expect(
      editProblems(
        {
          kind: 'orderPrice',
          long: true,
          from: 1.095,
          to: 1.096,
          quote: noAsk,
          executionType: 'Limit',
        },
        SPEC,
      ),
    ).toEqual([expect.stringContaining('ask is not known')]);
  });

  it('passes the spec problem through as the only problem', () => {
    expect(
      editProblems({ kind: 'positionStop', long: true, from: 1, to: 2, quote: QUOTE }, 'off'),
    ).toEqual(['off']);
  });
});

describe('live order editing: staleness (P1-E)', () => {
  it('an open P&L says when its price is over 10 s old or has no usable time', () => {
    const now = 1_000_000;
    const note = (at?: number) => pnlPriceNote({ bid: 1.1, ask: 1.1001, at }, now);
    expect(note(now)).toBeNull();
    expect(note(now - 10_000)).toBeNull();
    expect(note(now - 10_001)).toBe('price over 10 s old');
    expect(note()).toBe('price time unknown');
    expect(note(now + 2_001)).toBe('price time ahead of our clock');
    expect(pnlPriceNote(null, now)).toBeNull();
  });

  const basis: EditBasis = { target: 'p', scope: '17', price: 1.1, at: 1_000 };
  const at = (over: Partial<EditBasis>) =>
    staleReason(basis, { ...basis, ...over }, SPEC, 'position');

  it('holds while nothing changed', () => {
    expect(at({ at: 1_000 + PREVIEW_MAX_AGE_MS })).toBeNull();
    expect(at({ price: 1.1002 })).toBeNull();
  });

  it('goes stale on a changed or gone target, scope, age, price move or lost quote', () => {
    expect(at({ target: null })).toMatch(/no longer open/);
    expect(at({ target: 'q' })).toMatch(/changed since the check/);
    expect(at({ scope: '17,18' })).toMatch(/account scope/);
    expect(at({ at: 1_001 + PREVIEW_MAX_AGE_MS })).toMatch(/30 s old/);
    expect(at({ price: 1.10021 })).toMatch(/moved 21 ticks/);
    expect(at({ price: null })).toMatch(/quote was lost/);
  });
});

describe('live order editing: risk (P1-E)', () => {
  const pv = {
    isLong: true,
    entry: 1.1,
    openLots: 0.5,
    pipSize: 0.0001,
    pipValuePerLot: 10,
    currentStop: 1.097,
    currentTarget: 1.106,
    pnlAtNewStop: -125,
    pnlAtNewTarget: null,
    currency: 'USD',
  } as PositionChangePreview;

  it("shows a position's result at the old and the new stop", () => {
    const r = positionRisk(pv, 'stop', 1.097, 1.0975);
    expect(r.before).toBeCloseTo(-150, 6);
    expect(r.after).toBe(-125);
    expect(r.currency).toBe('USD');
    const t = positionRisk(pv, 'target', 1.106, 1.108);
    expect(t.before).toBeCloseTo(300, 6);
    expect(t.after).toBeCloseTo(400, 6);
  });

  it("shows an entry move's risk and reward before and after", () => {
    const e = {
      currentPrice: 1.095,
      currentStop: 1.092,
      currentTarget: 1.101,
      newPrice: 1.096,
      newStop: 1.093,
      newTarget: 1.102,
      pipSize: 0.0001,
      pipValuePerLot: 10,
      lots: 0.2,
      riskAtStop: 60,
      rewardAtTarget: null,
      currency: 'USD',
    } as OrderEntryMovePreview;
    const [risk, reward] = entryMoveRisk(e);
    expect(risk.before).toBeCloseTo(-60, 6);
    expect(risk.after).toBe(-60);
    expect(reward.before).toBeCloseTo(120, 6);
    expect(reward.after).toBeCloseTo(120, 6);
  });

  it("estimates an order's stop move from the specification, and says nothing without money facts", () => {
    const o = { price: 1.095, quantity: 0.2, orderType: 'Buy' as const };
    const r = orderLevelRisk(o, 'orderStop', 1.092, 1.093, FACTS)!;
    expect(r.before).toBeCloseTo(-60, 6);
    expect(r.after).toBeCloseTo(-40, 6);
    expect(r.estimate).toBe(true);
    expect(
      orderLevelRisk(o, 'orderStop', 1.092, 1.093, { ...FACTS, valuePerPrice: null }),
    ).toBeNull();
  });
});

describe('live order editing: acknowledgement (P1-E)', () => {
  it('lets a confirmed change fade and keeps every other final state', () => {
    const rec = (state: 'confirmed' | 'refused', at: number) => ({
      correlationId: state,
      text: '',
      state,
      detail: null,
      at,
    });
    const list = [rec('confirmed', 0), rec('refused', 0)];
    expect(visibleRecords(list, CONFIRMED_VISIBLE_MS - 1)).toHaveLength(2);
    expect(visibleRecords(list, CONFIRMED_VISIBLE_MS).map((r) => r.state)).toEqual(['refused']);
  });
});

describe('live order editing: partial exits (P1-E / C21, H1)', () => {
  const judge = (result: string | null, before = 0.5, lots = 0.2) =>
    closeOutcomeFromAck(result, before, lots, 0.01);

  it('judges a confirmed close from the broker volume in the EA acknowledgement', () => {
    expect(judge('close: position reduced to 0.3000 lots')).toEqual({
      kind: 'asAsked',
      brokerRemaining: 0.3,
    });
    expect(judge('close: position reduced to 0.4000 lots')).toEqual({
      kind: 'partial',
      brokerRemaining: 0.4,
    });
    expect(judge('close: position reduced to 0.1000 lots').kind).toBe('unexpected');
    expect(judge('close: broker confirmed (partial fill)')).toEqual({
      kind: 'partial',
      brokerRemaining: null,
    });
  });

  it('never calls a partial close "closed" when the broker reports the position gone', () => {
    const r = judge('close: position closed');
    expect(r.kind).toBe('unexpected');
    expect(r.kind === 'unexpected' && r.detail).toContain('only 0.2 of 0.5');
    expect(judge('close: position closed', 0.5, 0.5)).toEqual({
      kind: 'asAsked',
      brokerRemaining: 0,
    });
  });

  it('has nothing to check a volume-less confirmation against', () => {
    expect(judge('close: broker confirmed')).toEqual({ kind: 'unreported' });
    expect(judge(null)).toEqual({ kind: 'unreported' });
  });
});

describe('live order editing: account gate (review 2 M2)', () => {
  it('needs the allow-list and a Demo row; an empty list allows nothing', () => {
    const demo = { id: 17, name: 'Demo 17', type: 'Demo' };
    expect(demoOnlyProblem(demo, new Set([17]))).toBeNull();
    expect(demoOnlyProblem(demo, new Set())).toContain('lists no accounts');
    expect(demoOnlyProblem(demo, new Set([18]))).toContain('not enabled');
    expect(demoOnlyProblem({ ...demo, type: null }, new Set([17]))).toContain('account list');
    expect(demoOnlyProblem({ ...demo, type: 'Real' }, new Set([17]))).toContain('limited to Demo');
    expect([...allowedEditAccounts({ enabled: true, accounts: [17, 'x', -1, 2.5] })]).toEqual([17]);
    expect(allowedEditAccounts({ enabled: true }).size).toBe(0);
    expect(allowedEditAccounts(true).size).toBe(0);
  });
});

describe('live order editing: unknown EA failures (review 2 H2, verification item 1)', () => {
  it('treats timeouts, restarts, a bare Execution failed and an empty reason as unknown', () => {
    expect(unknownFailure('SL/TP modify: no broker confirmation within 30000 ms')).toBe(true);
    expect(
      unknownFailure(
        'EA restarted before the broker confirmed the trade request - check positions/orders for the actual outcome',
      ),
    ).toBe(true);
    expect(unknownFailure('Execution failed')).toBe(true);
    expect(unknownFailure('close: Execution failed')).toBe(true);
    expect(unknownFailure('order modify: ')).toBe(true);
    expect(unknownFailure('order modify:')).toBe(true);
    expect(unknownFailure('order modify: broker rejected')).toBe(false);
    expect(unknownFailure('Invalid stops')).toBe(false);
  });
});

describe('live order editing: real accounts (owner decision 2026-12-26)', () => {
  it('parses realAccounts as strictly as accounts; missing or malformed means none', () => {
    expect([
      ...allowedRealAccounts({ enabled: true, realAccounts: [27, '27', -1, 2.5, null] }),
    ]).toEqual([27]);
    expect(allowedRealAccounts({ enabled: true, accounts: [27] }).size).toBe(0);
    expect(allowedRealAccounts({ enabled: true, realAccounts: '27' }).size).toBe(0);
    expect(allowedRealAccounts({ enabled: true, realAccounts: { 0: 27 } }).size).toBe(0);
    expect(allowedRealAccounts([27]).size).toBe(0);
    expect(allowedRealAccounts(true).size).toBe(0);
    expect(allowedRealAccounts(null).size).toBe(0);
  });

  it('admits a real-listed account only when the list says Real; demo-listed only when Demo', () => {
    const real = new Set([27]);
    const demo = new Set([17]);
    const acct = (id: number, type: string | null) => ({ id, name: null, type });
    expect(demoOnlyProblem(acct(27, 'Real'), demo, real)).toBeNull();
    expect(demoOnlyProblem(acct(27, 'Demo'), demo, real)).toContain('mismatch');
    expect(demoOnlyProblem(acct(27, null), demo, real)).toContain('account list');
    expect(demoOnlyProblem(acct(17, 'Real'), demo, real)).toContain('limited to Demo');
    expect(demoOnlyProblem(acct(18, 'Real'), demo, real)).toContain('not enabled');
    expect(demoOnlyProblem(acct(27, 'Real'), demo)).toContain('not enabled');
    expect(demoOnlyProblem(acct(27, 'Real'), new Set(), new Set())).toContain('lists no accounts');
    expect(isRealAccount(acct(27, 'Real'))).toBe(true);
    expect(isRealAccount(acct(27, 'real'))).toBe(true);
    expect(isRealAccount(acct(17, 'Demo'))).toBe(false);
    expect(isRealAccount(null)).toBe(false);
  });
});

describe('shared by the chart and the ladder', () => {
  const at = { id: 1, accountName: 'Desk', accountType: 'Real' };
  const status = (acknowledged: boolean, succeeded: boolean | null, result: string | null) =>
    ({
      status: true,
      responseCode: '00',
      message: '',
      data: { acknowledged, succeeded, result },
    }) as never;
  const none = { status: false, responseCode: '-14', message: '', data: null } as never;

  it('resolveEditAccount: the list decides the type; a disagreeing preview takes it away', () => {
    expect(resolveEditAccount([at], 1, null)?.type).toBe('Real');
    expect(resolveEditAccount([at], 1, 'real')?.type).toBe('Real');
    expect(resolveEditAccount([at], 1, 'Demo')?.type).toBeNull();
    expect(resolveEditAccount([], 1, 'Demo')).toEqual({ id: 1, name: null, type: null });
    expect(resolveEditAccount([at], null, 'Demo')).toBeNull();
  });

  it('commandVerdict: only an acknowledgement settles; no command counts after the grace', () => {
    expect(commandVerdict(status(false, null, null), 0, 1e6).kind).toBe('waiting');
    expect(commandVerdict(status(true, true, 'x'), 0, 1)).toEqual({ kind: 'applied', result: 'x' });
    expect(commandVerdict(status(true, null, 'x'), 0, 1).kind).toBe('failed');
    expect(commandVerdict(none, 0, 5_000).kind).toBe('waiting');
    expect(commandVerdict(none, 0, 5_001).kind).toBe('engineOnly');
    expect(commandVerdict(null, 0, 1e6).kind).toBe('waiting');
  });

  it('holdReleased: after two more reads; newlyTimedOut: once, never a held change', () => {
    const p = {
      correlationId: 'c',
      kind: 'orderEntry' as const,
      refId: 1,
      price: 1,
      label: '',
      startedAt: 0,
    };
    const held = { ...p, held: { list: 'orders' as const, atRead: 3 } };
    expect([4, 5].map((n) => holdReleased(held, n))).toEqual([false, true]);
    expect(holdReleased(p, 99)).toBe(false);
    expect(newlyTimedOut([p, held, { ...p, timedOut: true }], 120_000)).toEqual([p]);
    expect(newlyTimedOut([p], 119_999)).toEqual([]);
  });
});

describe('definiteRefusal', () => {
  it("is the engine's words for a 4xx, and null whenever the request may have been carried out", () => {
    expect(definiteRefusal({ status: 409, error: { message: ' Already filled. ' } })).toBe(
      'Already filled.',
    );
    expect(definiteRefusal({ status: 403, error: null })).toContain('permission');
    expect(definiteRefusal({ status: 400, error: {} })).toBeTruthy();
    for (const status of [0, 200, 408, 499, 500, 502, 504, 524])
      expect(definiteRefusal({ status, error: { message: 'x' } })).toBeNull();
    for (const e of [null, undefined, new Error('x')]) expect(definiteRefusal(e)).toBeNull();
  });
});
