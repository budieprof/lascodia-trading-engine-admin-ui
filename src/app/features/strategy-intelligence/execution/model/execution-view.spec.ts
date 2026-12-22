import { describe, expect, it } from 'vitest';

import { EI_BARS, eiAnalysis, eiChain, eiDivergence, eiStatus } from '../testing/execution-fixtures';
import {
  classState,
  componentInUnit,
  divergencePerFill,
  eiStatus as panelStatus,
  flagState,
  inUnit,
  keepOnQuietFailure,
  offSwitches,
  outcomeState,
  perFillInUnit,
  physicsSorted,
  routeStateOf,
  timelinePoints,
  unitNumber,
  unitText,
  venueOf,
  venueParam,
  verdictChecks,
} from './execution-view';

describe('units', () => {
  it('pips and R from the chain’s own pip size and risk per unit; price when not sent (said so)', () => {
    expect(unitText(inUnit(0.00017, 'pips', 0.0001, 0.002))).toBe('1.70 pips');
    expect(unitText(inUnit(0.00017, 'R', 0.0001, 0.002))).toBe('0.085 R');
    expect(unitText(inUnit(0.00017, 'price', 0.0001, 0.002))).toBe('0.00017 price units');
    const fell = inUnit(0.00017, 'R', 0.0001, null);
    expect(fell).toEqual({ value: 0.00017, unit: 'price', fellBack: true });
    expect(unitText(inUnit(null, 'pips', 0.0001, null))).toBe('unknown');
    expect(unitNumber(-0.5, 'pips', { signed: true })).toBe('−0.50');
    expect(unitNumber(0.5, 'pips', { signed: true })).toBe('+0.50');
  });

  it('analysis components: engine pips / R; excess = realised − assumed; totals = Σ components', () => {
    const [spread] = eiAnalysis().components;
    expect(componentInUnit(spread, 'realised', 'pips').value).toBe(0.8);
    expect(componentInUnit(spread, 'excess', 'pips').value).toBeCloseTo(0.3, 10);
    expect(componentInUnit({ ...spread, assumedMeanR: null }, 'excess', 'R')).toMatchObject({
      unit: 'price',
      fellBack: true,
      value: 0.00003,
    });
    const a = eiAnalysis();
    expect(perFillInUnit(a.components, 'realised', a.realisedCostPerFill, 'pips').value).toBeCloseTo(2.5, 10);
    expect(perFillInUnit([], 'realised', 0.00025, 'pips')).toMatchObject({ unit: 'price', fellBack: true });
    expect(divergencePerFill(eiDivergence(), 'assumed', 'pips').value).toBeCloseTo(1.5, 10);
  });

  it('every chart and table in the engine’s physics order', () => {
    expect(physicsSorted(eiAnalysis().components).map((c) => c.component)).toEqual([
      'Delay',
      'Spread',
      'Slippage',
      'Commission',
    ]);
  });
});

describe('venue', () => {
  it('one control: paper | live | both → venue= (omitted for both)', () => {
    expect(venueOf('paper')).toBe('paper');
    expect(venueOf(null)).toBe('both');
    expect(venueOf(null, false)).toBe('live');
    expect(venueParam('both')).toBeNull();
    expect(venueParam('live')).toBe('live');
  });
});

describe('kit tones', () => {
  it('insufficient evidence warn, economic change info, defects bad; routes pending warn / routed info / stopped neutral', () => {
    expect(classState('InsufficientEvidence').tone).toBe('warn');
    expect(classState('EconomicChange').tone).toBe('info');
    expect(classState('FeedDefect').tone).toBe('bad');
    expect(classState('WithinAssumption').tone).toBe('ok');
    expect(routeStateOf('Pending').tone).toBe('warn');
    expect(routeStateOf('Routed').tone).toBe('info');
    expect(routeStateOf('Stopped').tone).toBe('neutral');
    expect(outcomeState('PartiallyFilled').label).toBe('Partially filled');
  });

  it('flags read as words with the key kept; never red', () => {
    expect(flagState('feed:stale-decision-quote')).toMatchObject({
      tone: 'warn',
      label: 'Feed: stale decision quote',
      key: 'feed:stale-decision-quote',
    });
    expect(flagState('execution:rejected').tone).toBe('info');
  });
});

describe('the verdict reconciled with its bars', () => {
  it('material decided by the excess bar; persistent not explained by the organisation’s 40-fill bar, only by the engine floor', () => {
    const [m, p] = verdictChecks(
      { material: true, persistent: true, excessRatio: 0.6667, comparableFills: 34, sessions: 9 },
      EI_BARS,
    );
    expect(m.consistent).toBe(true);
    expect(m.decided).toContain('Decided by the excess bar');
    expect(p.consistent).toBe(false);
    expect(p.decided).toContain('34 fills < 40 (your organisation)');
    expect(p.decided).toContain('engine floor');
  });

  it('agreeing bars name the bar that decided; missing bars assume nothing', () => {
    const [, p] = verdictChecks(
      { material: false, persistent: false, excessRatio: 0.1, comparableFills: 20, sessions: 9 },
      EI_BARS,
    );
    expect(p.consistent).toBe(true);
    expect(p.decided).toContain('the fills bar: 20 < 40');
    const none = verdictChecks(
      { material: true, persistent: true, excessRatio: 0.6, comparableFills: 34, sessions: 9 },
      null,
    );
    expect(none.every((c) => c.consistent === null)).toBe(true);
    expect(none[0].decided).toContain('nothing is assumed');
  });
});

describe('states', () => {
  it('-14 reads hidden; a failed quiet refresh keeps the rows', () => {
    expect(panelStatus({ status: 'notFound' })).toBe('hidden');
    expect(panelStatus({ status: 'ready' })).toBeNull();
    const prev = { status: 'ready' as const, data: [1], message: null };
    const next = { status: 'error' as const, data: null, message: 'busy' };
    expect(keepOnQuietFailure(prev, next, true)).toEqual({ state: prev, stale: 'busy' });
    expect(keepOnQuietFailure(prev, next, false).state).toBe(next);
  });

  it('names the switch that turned the module off', () => {
    expect(offSwitches(eiStatus())).toBeNull();
    expect(offSwitches(eiStatus({ enabled: false }))).toEqual(['organisation']);
    expect(offSwitches(eiStatus({ platformEnabled: false, enabled: false }))).toEqual([
      'platform',
      'organisation',
    ]);
  });
});

describe('the stage timeline', () => {
  it('ms since the decision on each clock; an unknown stage has no position (never 0)', () => {
    const pts = timelinePoints(eiChain());
    expect(pts.find((p) => p.stage === 'decision')!.ms).toBe(0);
    expect(pts.find((p) => p.stage === 'quote')!.ms).toBe(-1000);
    expect(pts.find((p) => p.stage === 'fill')!.ms).toBe(2400);
    const ack = pts.find((p) => p.stage === 'acknowledgement')!;
    expect(ack.ms).toBeNull();
    expect(ack.lane).toBe('Unknown');
    expect(pts.find((p) => p.stage === 'submission')!.lane).toBe('EA');
  });
});
