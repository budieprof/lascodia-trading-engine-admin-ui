import { describe, expect, it } from 'vitest';

import { piFailureBehaviours } from '../testing/pi-observe-fixtures';
import {
  GOVERN_NOT_SERVED,
  applicationKindText,
  applicationState,
  barProgress,
  claimOfCapacity,
  claimShare,
  criterionState,
  docFacts,
  failureGroups,
  failureKindText,
  levelHistoryOption,
  levelLadder,
  multiplierBar,
  tightenDisabledReason,
  tightenOptions,
  unitText,
  withUnavailableText,
} from './pi-govern-view';

describe('PI-6 Govern view helpers', () => {
  it('an applied change reads as the live state; a refusal never as a failure of the page', () => {
    expect(applicationState('Applied')).toMatchObject({ tone: 'bad', label: 'Applied' });
    expect(applicationState('Refused').tone).toBe('warn');
    expect(applicationState('Proposed').tone).toBe('info');
  });

  it('a revert names what it reverts', () => {
    expect(applicationKindText({ kind: 'Revert', revertsApplicationId: 81 })).toBe('Revert ↺ #81');
    expect(applicationKindText({ kind: 'Revert', revertsApplicationId: null })).toBe('Revert ↺');
    expect(applicationKindText({ kind: 'Apply', revertsApplicationId: null })).toBe('Apply');
    expect(failureKindText('None')).toBe('none');
    expect(failureKindText('ConcurrentCapacityClaim')).toBe('Concurrent capacity claim');
  });

  it('a claim carries its capacity and share; unknown is unknown, never 0', () => {
    expect(claimOfCapacity(0.8667, 1)).toBe('0.8667 of 1.0000 capacity (86.7 %)');
    expect(claimOfCapacity(null, 1)).toBe('unknown');
    expect(claimShare(0.5, 0)).toBeNull();
    expect(claimShare(1.2, 1)).toBe(1.2);
  });

  it('a multiplier sits on a FIXED 0–1 scale: out of range is flagged, the bar width is bounded but the value is not clamped', () => {
    expect(multiplierBar(0.6)).toEqual({ width: 60, outOfRange: false });
    expect(multiplierBar(1.2)).toEqual({ width: 100, outOfRange: true });
    expect(multiplierBar(-0.1)).toEqual({ width: 0, outOfRange: true });
    expect(multiplierBar(null)).toBeNull();
  });

  it('the ladder marks earned, the ceiling in force and the platform maximum; levels above the ceiling are blocked', () => {
    const l = levelLadder('P1', 'P2', 'P3');
    expect(l.map((r) => r.level)).toEqual(['P0', 'P1', 'P2', 'P3']);
    expect(l[1].earned).toBe(true);
    expect(l[2].inForce).toBe(true);
    expect(l[3]).toMatchObject({ platformMax: true, blocked: true });
    expect(levelLadder('P1', null, 'P3').some((r) => r.blocked)).toBe(false);
  });

  it('tighten offers only levels strictly below the ceiling in force, nothing when it is unreadable', () => {
    expect(tightenOptions('P2')).toEqual(['P0', 'P1']);
    expect(tightenOptions('P0')).toEqual([]);
    expect(tightenOptions(null)).toEqual([]);
    expect(tightenDisabledReason(null)).toContain('could not be read');
    expect(tightenDisabledReason('P0')).toContain('no lower level');
    expect(tightenDisabledReason('P3')).toBeNull();
  });

  it('bars: progress only for ≥ / > requirements; units in words, account currency named when known', () => {
    const b = {
      name: 'd',
      current: 42,
      required: 60,
      comparator: '>=',
      unit: 'tradingDays',
      met: false,
    };
    expect(barProgress(b)).toBeCloseTo(0.7);
    expect(barProgress({ ...b, comparator: '<=' })).toBeNull();
    expect(barProgress({ ...b, current: null })).toBeNull();
    expect(unitText('tradingDays')).toBe('trading days');
    expect(unitText('accountCurrency', 'USD')).toBe('USD');
    expect(unitText('accountCurrency')).toBe('account currency');
    expect(criterionState(true, true)).toMatchObject({ tone: 'bad', label: 'Triggered' });
    expect(criterionState(false)).toMatchObject({ tone: 'warn', label: 'Not met' });
  });

  it('the catalogue grouped by outcome in the engine’s order', () => {
    const g = failureGroups(piFailureBehaviours());
    expect(g.map((x) => x.outcome)).toEqual(['Expired', 'Superseded', 'Reverted']);
    expect(g[2].rows[0].kind).toBe('OutOfBounds');
  });

  it('a stored document: scalars become labelled facts, nested parts stay raw — never a JSON cell', () => {
    const d = docFacts({
      openPositions: 1,
      note: 'keeps its exits',
      closed: true,
      missing: null,
      legs: [{ a: 1 }],
    });
    expect(d.facts).toEqual([
      { key: 'openPositions', label: 'Open positions', value: '1' },
      { key: 'note', label: 'Note', value: 'keeps its exits' },
      { key: 'closed', label: 'Closed', value: 'yes' },
      { key: 'missing', label: 'Missing', value: 'not recorded' },
    ]);
    expect(d.nested[0].key).toBe('legs');
    expect(docFacts('x')).toEqual({ facts: [], nested: [] });
  });

  it('the earned level over evaluations is drawn oldest first', () => {
    const o = levelHistoryOption([
      { at: '2026-12-20T00:00:00Z', level: 'P2' },
      { at: '2026-12-10T00:00:00Z', level: 'P1' },
    ]) as { series: { data: unknown[] }[] };
    expect(o.series[0].data).toEqual(['P1', 'P2']);
  });

  it('"not available yet" says which part of PI the engine does not serve', () => {
    const s = withUnavailableText({ status: 'unavailable', data: null, message: 'PI-2' });
    expect(s.message).toBe(GOVERN_NOT_SERVED);
    const r = { status: 'ready', data: 1, message: null };
    expect(withUnavailableText(r)).toBe(r);
  });
});
