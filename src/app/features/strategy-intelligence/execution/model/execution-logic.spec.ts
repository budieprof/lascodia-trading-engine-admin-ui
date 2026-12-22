import { describe, expect, it } from 'vitest';

import {
  EI_BARS,
  eiAnalysis,
  eiChain,
  eiDivergence,
  eiRejectedChain,
} from '../testing/execution-fixtures';
import {
  analysisReconciliation,
  chainCostRows,
  chainSumCheck,
  componentText,
  decimalEquals,
  decimalSum,
  decimalText,
  delayRows,
  delayText,
  divergenceDocument,
  evidenceOf,
  executionViewsOf,
  hypotheticalOf,
  isExecutionKind,
  barSourceText,
  routeAbsence,
  barsOf,
  materialityRows,
  materialityVerdict,
  rateRows,
  reconcile,
  replayBody,
  replayProblems,
  sideCost,
  stageRows,
} from './execution-logic';

describe('exact decimal arithmetic', () => {
  it('adds the engine’s decimals exactly where floating point would not', () => {
    expect(0.1 + 0.2 === 0.3).toBe(false);
    expect(decimalEquals(decimalSum([0.1, 0.2]), 0.3)).toBe(true);
    expect(decimalText(decimalSum([0.00003, 0.00001, 0.00002, 0.00004]))).toBe('0.0001');
    expect(decimalText(decimalSum([-0.05, -0.07]))).toBe('-0.12');
    expect(decimalEquals(decimalSum([1e-7, 2e-7]), 3e-7)).toBe(true);
    expect(decimalEquals(decimalSum([0.1, 0.2]), 0.30000000000000004)).toBe(false);
  });
});

describe('the chain', () => {
  it('every stage carries its clock; an unknown stage is labelled unknown, never zero', () => {
    const rows = stageRows(eiChain());
    expect(rows.map((r) => r.stage)).toEqual([
      'decision',
      'quote',
      'claim',
      'submission',
      'acknowledgement',
      'fill',
    ]);
    expect(rows[0].clock).toBe('engine');
    expect(rows[1].clock).toBe('broker tick time, received by the engine');
    expect(rows[1].source).toBe('stored tick');
    expect(rows[3]).toMatchObject({
      clock: 'EA',
      source: 'EA at send',
      quote: 'bid 1.1 / ask 1.10004',
    });
    expect(rows[4]).toMatchObject({ known: false, clock: 'unknown' });
    expect(rows[5].clock).toBe('broker (deal time, converted by the EA)');
  });

  it('a missing delay is unknown, not 0 ms', () => {
    expect(delayText(null)).toBe('unknown');
    expect(delayText(0)).toBe('0 ms');
    expect(delayText(2400)).toBe('2.40 s');
    const ack = delayRows(eiChain()).find((d) => d.label === 'Submission → acknowledgement')!;
    expect(ack).toEqual({ label: 'Submission → acknowledgement', text: 'unknown', known: false });
  });

  it('components: value, not applicable or unknown; the realised total re-adds exactly', () => {
    expect(
      componentText(
        {
          spread: null,
          delay: null,
          slippage: 0.1,
          commission: 0.2,
          notApplicable: ['Spread', 'Delay'],
        },
        'spread',
      ),
    ).toBe('not applicable');
    expect(
      componentText({ spread: null, delay: 0, slippage: 0.1, commission: 0.2 }, 'spread'),
    ).toBe('unknown');
    expect(componentText(null, 'spread')).toBe('no fill');
    expect(chainCostRows(eiChain()).map((r) => r.realised)).toEqual([
      '0.00005',
      '0.00002',
      '0.00003',
      '0.00007',
    ]);
    expect(chainSumCheck(eiChain().realised)).toEqual({
      checkable: true,
      exact: true,
      sum: '0.00017',
      total: '0.00017',
    });
    expect(chainSumCheck({ spread: 1, delay: 1, slippage: 1, commission: 1, total: 5 }).exact).toBe(
      false,
    );
    // one unknown part: the total is unknown — never a partial sum
    expect(
      chainSumCheck({ spread: 1, delay: null, slippage: 1, commission: 1, total: null }),
    ).toMatchObject({ checkable: false, total: 'unknown' });
  });

  it('a rejection has no fill and no cost: its lots are hypothetical', () => {
    const c = eiRejectedChain();
    expect(chainSumCheck(c.realised).total).toBe('no fill');
    expect(hypotheticalOf(c)).toMatchObject({ intendedLots: 1, intendedPrice: 1.1 });
    expect(hypotheticalOf(eiChain())).toBeNull();
  });
});

describe('divergence', () => {
  it('reads the stored documents and reconciles exactly', () => {
    const d = eiDivergence();
    const doc = divergenceDocument(d);
    expect(doc.components).toHaveLength(4);
    expect(doc.exactlyReconciled).toBe(true);
    const r = reconcile(
      doc.components,
      d.realisedCostPerFill,
      d.assumedCostPerFill,
      doc.exactlyReconciled,
    );
    expect(r).toEqual({ exact: true, sum: '0.0001', difference: '0.0001', engineSays: true });
    expect(reconcile(doc.components, 0.0003, 0.00015).exact).toBe(false);
    expect(analysisReconciliation(eiAnalysis()).exact).toBe(true);
    expect(divergenceDocument(eiDivergence({ components: 'garbled' })).components).toEqual([]);
  });

  it('the headline materiality comes from the table rows (#42: material flag vs a missed fills bar)', () => {
    const a = eiAnalysis();
    const rows = materialityRows(a, a.bars ?? null);
    const v = materialityVerdict(rows, a.material);
    expect(v.material).toBe(false);
    expect(v.fromTable).toBe(true);
    expect(v.missed.map((r) => r.key)).toEqual(['fills']);
    expect(v.disagrees).toBe(true);
    const met = materialityRows({ ...a, comparableFills: 40 }, a.bars ?? null);
    expect(materialityVerdict(met, true)).toMatchObject({ material: true, disagrees: false });
    expect(materialityVerdict(met, false)).toMatchObject({ material: true, disagrees: true });
    // no bars recorded: the table cannot judge; the engine's flag is shown as the engine's
    const none = materialityRows(a, null);
    expect(materialityVerdict(none, true)).toMatchObject({ material: true, fromTable: false });
  });

  it('materiality: excess, comparable fills and sessions against the bars THAT analysis used, with their source', () => {
    const rows = materialityRows(
      {
        excessRatio: 0.6667,
        comparableFills: 34,
        sessions: 9,
        excessRatioLower: 0.41,
        excessRatioUpper: 0.92,
      },
      EI_BARS,
    );
    // the organisation raised the fills bar to 40: 34 fills do not meet it
    expect(rows.map((r) => [r.key, r.met])).toEqual([
      ['excess', true],
      ['fills', false],
      ['sessions', true],
    ]);
    expect(rows[0].value).toContain('95 %');
    expect(rows[0].bar).toBe('> 25 % (plan default)');
    expect(rows[1].bar).toBe('≥ 40 (your organisation)');
    expect(rows[2].bar).toBe('≥ 5 (platform setting)');
    const thin = materialityRows({ excessRatio: 0.2, comparableFills: 29, sessions: 4 }, EI_BARS);
    expect(thin.map((r) => r.met)).toEqual([false, false, false]);
    expect(
      materialityRows({ excessRatio: null, comparableFills: 0, sessions: 0 }, EI_BARS)[0].met,
    ).toBeNull();
    // a row written before the field: nothing judged, never the defaults assumed
    const old = materialityRows({ excessRatio: 0.6667, comparableFills: 34, sessions: 9 }, null);
    expect(old.map((r) => r.met)).toEqual([null, null, null]);
    expect(old[0].bar).toBe('not recorded for this analysis');
  });

  it('bars are read defensively', () => {
    expect(barsOf(EI_BARS)).toEqual(EI_BARS);
    expect(barsOf(null)).toBeNull();
    expect(barsOf({ excess: EI_BARS.excess, fills: EI_BARS.fills })).toBeNull();
    expect(barsOf('plan §13: > 25%')).toBeNull();
    expect(barSourceText('organisation')).toBe('your organisation');
  });

  it('rejection and partial-fill rates are separate rates', () => {
    expect(rateRows(divergenceDocument(eiDivergence()).rates)).toEqual([
      {
        component: 'Rejection',
        label: 'Rejection rate',
        text: '2 of 40 (5.0 %)',
        assumed: '0.0 %',
      },
      {
        component: 'PartialFill',
        label: 'Partial-fill rate',
        text: '1 of 40 (2.5 %)',
        assumed: '0.0 %',
      },
    ]);
  });

  it('evidence', () => {
    expect(evidenceOf(eiDivergence())).toMatchObject({
      chainIds: [501, 503],
      chainOrderIds: [9001, 9003],
      comparableFills: 34,
      medianDecisionToSubmitMs: 1800,
      thresholds: EI_BARS,
    });
    const bare = evidenceOf(
      eiDivergence({ evidence: null, thresholds: null, chainOrderIds: null }),
    );
    expect(bare.chainIds).toEqual([]);
    expect(bare.chainOrderIds).toEqual([]);
    expect(bare.thresholds).toBeNull();
    // the top-level field wins; the evidence copy is the fallback
    expect(evidenceOf(eiDivergence({ chainOrderIds: null })).chainOrderIds).toEqual([9001, 9003]);
  });
});

describe('withheld routes (engine F-4)', () => {
  it('a routable class without a route is hidden or missing; other classes were never routed; a route shows nothing', () => {
    expect(routeAbsence({ classification: 'EconomicChange', routeId: null })!.kind).toBe('hidden');
    expect(routeAbsence({ classification: 'FeedDefect', routeId: null })!.text).toContain(
      'hidden from you or does not exist',
    );
    expect(routeAbsence({ classification: 'WithinAssumption', routeId: null })!.kind).toBe(
      'notRouted',
    );
    expect(routeAbsence({ classification: 'InsufficientEvidence', routeId: null })!.kind).toBe(
      'notRouted',
    );
    expect(routeAbsence({ classification: 'EconomicChange', routeId: 11 })).toBeNull();
    // engine 5381633de: the route's state decides when sent — withheld is "hidden from you", none is "none yet"
    expect(
      routeAbsence({ classification: 'EconomicChange', routeId: null, routeState: 'withheld' }),
    ).toEqual({
      kind: 'hidden',
      text: 'Its research route is hidden from you (it names sealed or private research).',
    });
    expect(
      routeAbsence({ classification: 'EconomicChange', routeId: null, routeState: 'none' })!.text,
    ).toContain('No research route written yet');
    expect(
      routeAbsence({ classification: 'WithinAssumption', routeId: null, routeState: 'none' })!.kind,
    ).toBe('notRouted');
    expect(
      routeAbsence({ classification: 'EconomicChange', routeId: null, routeState: 'routed' }),
    ).toBeNull();
  });
});

describe('replay', () => {
  const ok = {
    strategyId: '42',
    symbol: 'eurusd',
    from: '2026-10-22T00:00',
    to: '2026-12-21T00:00',
    earlier: '',
    updated: '',
    asOf: '',
  };
  it('mirrors the engine’s validation', () => {
    expect(replayProblems(ok)).toEqual([]);
    expect(replayProblems({ ...ok, symbol: ' ' })).toContain('symbol is required.');
    expect(replayProblems({ ...ok, from: '2026-12-22T00:00' })).toContain('from must precede to.');
    expect(replayProblems({ ...ok, strategyId: '0' })[0]).toContain('positive whole number');
    expect(replayProblems({ ...ok, earlier: 'x' })[0]).toContain('Earlier backtest');
  });

  it('the body: upper-case symbol, ISO times, null sources mean the chain assumption / realised costs', () => {
    expect(replayBody(ok)).toEqual({
      strategyId: 42,
      symbol: 'EURUSD',
      from: '2026-10-22T00:00:00.000Z',
      to: '2026-12-21T00:00:00.000Z',
      earlierBacktestRunId: null,
      updatedBacktestRunId: null,
      asOf: null,
    });
    expect(replayBody({ ...ok, earlier: '880' }).earlierBacktestRunId).toBe(880);
    expect(sideCost({ Spread: 4 }, 'spread')).toBe(4);
    expect(sideCost({}, 'Spread')).toBeNull();
  });
});

describe('realtime', () => {
  it('execution.* kinds and the views they concern', () => {
    expect(isExecutionKind('execution.routed')).toBe(true);
    expect(isExecutionKind('discovery.admitted')).toBe(false);
    expect(executionViewsOf('execution.chainsRecorded')).toEqual(['status', 'chains']);
    expect(executionViewsOf('execution.stopped')).toContain('routes');
    expect(executionViewsOf('execution.unknownKind')).toHaveLength(4);
  });
});
