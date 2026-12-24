import { describe, expect, it } from 'vitest';

import {
  allocationChart,
  costsChart,
  equityChart,
  lineData,
  marginChart,
  reconciliationMonthsChart,
  reconciliationMonthsTable,
  refusalsChart,
  underwaterChart,
} from './pi-charts';
import { allocationGapText, dayAllocation, timelinePoints } from './pi-logic';
import { piDay, piTimeline } from '../testing/pi-fixtures';

const seriesOf = (o: unknown): any[] => (o as any).series;
const yAxisOf = (o: unknown): any => (o as any).yAxis;
const values = (data: unknown[]): unknown[] =>
  data.map((d) => (d !== null && typeof d === 'object' && 'value' in d ? (d as any).value : d));
const drawable = (s: any): boolean =>
  s.type === 'bar'
    ? s.data.some((v: unknown) => v !== null)
    : s.data.some((p: any) => p.value !== null && p.symbol === 'circle') ||
      s.data.some((p: any, i: number) => p.value !== null && i > 0 && s.data[i - 1].value !== null);

describe('timeline chart series (FR-P02)', () => {
  // The fixture: day 1 observed, day 2 balances / risk FeedUnavailable (equity, balance, margin null), day 3 observed.
  const pts = timelinePoints(piTimeline().days);

  it('an isolated value between gaps carries its own marker; joined values none', () => {
    expect(lineData([1, null, 3])).toEqual([
      { value: 1, symbol: 'circle' },
      { value: null, symbol: 'none' },
      { value: 3, symbol: 'circle' },
    ]);
    expect(lineData([1, 2, null, 4, 5]).map((p) => p.symbol)).toEqual([
      'none',
      'none',
      'none',
      'none',
      'none',
    ]);
    expect(lineData([5])).toEqual([{ value: 5, symbol: 'circle' }]);
  });

  it('equity / balance, underwater and margin draw with the fixture (gaps stay null)', () => {
    const eq = seriesOf(equityChart(pts, 'USD'));
    expect(eq.map((s) => s.name)).toEqual(['Equity', 'Balance']);
    expect(values(eq[0].data)).toEqual([10_100, null, 9_595]);
    expect(eq[0].data[0].symbol).toBe('circle');
    expect(eq[0].data[2].symbol).toBe('circle');
    expect(eq[0].showSymbol).toBe(true);
    expect(eq[0].connectNulls).toBe(false);

    const uw = seriesOf(underwaterChart(pts));
    expect(values(uw[0].data)[1]).toBeNull();
    expect(yAxisOf(underwaterChart(pts)).scale).toBe(false);

    const mg = seriesOf(marginChart(pts, 'USD'));
    expect(values(mg[0].data)).toEqual([400, null, 400]);
    expect(yAxisOf(marginChart(pts, 'USD')).scale).toBe(false);

    for (const o of [
      equityChart(pts, 'USD'),
      underwaterChart(pts),
      marginChart(pts, 'USD'),
      costsChart(pts, 'USD'),
      allocationChart(pts),
      refusalsChart(pts),
    ])
      for (const s of seriesOf(o)) expect(drawable(s), s.name).toBe(true);
  });

  it('bars start at zero: costs, allocation and refusals never use a scaled baseline', () => {
    for (const o of [costsChart(pts, 'USD'), allocationChart(pts), refusalsChart(pts)]) {
      expect(yAxisOf(o).scale).toBe(false);
      expect(seriesOf(o).every((s) => s.type === 'bar')).toBe(true);
    }
    // Equity keeps a scaled axis (a balance near 10 000 is not drawn from 0).
    expect(yAxisOf(equityChart(pts, 'USD')).scale).toBe(true);
  });

  it('rejected and blocked are side by side (a stack hid Rejected under Blocked)', () => {
    const rf = seriesOf(refusalsChart(pts));
    expect(rf.map((s) => s.name)).toEqual(['Rejected', 'Blocked']);
    expect(rf.every((s) => s.stack === undefined)).toBe(true);
    expect(rf[0].data).toEqual([1, 1, 1]);
    expect(rf[1].data).toEqual([2, 2, 2]);
  });

  it('a missing allocation day is a gap, never 0 lots', () => {
    const days = [
      piDay({ day: '2026-12-14T00:00:00Z' }),
      piDay({
        day: '2026-12-15T00:00:00Z',
        availability: {
          balances: 'Observed',
          riskSnapshots: 'Observed',
          opportunities: 'FeedUnavailable',
          members: {},
        },
      }),
      piDay({
        day: '2026-12-16T00:00:00Z',
        opportunities: { eligible: 0, rejected: 0, blocked: 0, submitted: 0, filled: 0 },
        allocation: { intendedLots: 0, permittedLots: 0, realisedLots: 0 },
      }),
    ];
    const p = timelinePoints(days);
    const al = seriesOf(allocationChart(p));
    expect(al.map((s) => s.name)).toEqual(['Intended lots', 'Permitted lots', 'Realised lots']);
    expect(al[0].data).toEqual([1, null, null]);
    expect(al[1].data).toEqual([0.6, null, null]);
    expect(al[2].data).toEqual([0.5, null, null]);
    // Unknown opportunities → unknown counts, not zero.
    expect(seriesOf(refusalsChart(p))[0].data).toEqual([1, null, 0]);
    // A day the engine counted from attempt rows (before capture) is evidence.
    expect(
      dayAllocation(
        piDay({
          availability: {
            balances: 'Observed',
            riskSnapshots: 'Observed',
            opportunities: 'BeforeCapture',
            members: {},
          },
        }),
      ).intended,
    ).toBe(1);
  });

  it("the engine's allocation state decides (contract §14); unknown falls back to the derivation", () => {
    const base = { intendedLots: 0, permittedLots: 0, realisedLots: 0 };
    // noAttempts: the 0 lots are a gap (nothing was offered), even with known opportunities.
    expect(
      dayAllocation(
        piDay({ allocation: { ...base, attempts: 0, allocatedAttempts: 0, state: 'noAttempts' } }),
      ),
    ).toEqual({
      intended: null,
      permitted: null,
      realised: null,
    });
    expect(
      dayAllocation(
        piDay({
          allocation: {
            ...base,
            intendedLots: 2,
            attempts: 3,
            allocatedAttempts: 0,
            state: 'attemptsWithoutAllocation',
          },
        }),
      ).intended,
    ).toBeNull();
    expect(
      allocationGapText(
        piDay({
          allocation: {
            ...base,
            attempts: 3,
            allocatedAttempts: 0,
            state: 'attemptsWithoutAllocation',
          },
        }),
      ),
    ).toContain('3 attempt(s) carried no allocation decision');
    // allocated: the lots are the record, even where the opportunity counts are unknown (feed unavailable that day).
    const allocated = piDay({
      allocation: {
        intendedLots: 1,
        permittedLots: 0.6,
        realisedLots: 0.5,
        attempts: 2,
        allocatedAttempts: 2,
        state: 'allocated',
      },
      availability: {
        balances: 'Observed',
        riskSnapshots: 'Observed',
        opportunities: 'FeedUnavailable',
        members: {},
      },
    });
    expect(dayAllocation(allocated)).toEqual({ intended: 1, permitted: 0.6, realised: 0.5 });
    expect(allocationGapText(allocated)).toBeNull();
    // unknown (built before the counts existed): the old derivation — a known day with signals keeps its lots.
    expect(
      dayAllocation(
        piDay({ allocation: { ...piDay().allocation, state: 'unknown', attempts: null } }),
      ).intended,
    ).toBe(piDay().allocation.intendedLots);
  });

  it('costs stack commission and swap from zero (negative bars hang below it)', () => {
    const c = seriesOf(costsChart(pts, 'USD'));
    expect(c.map((s) => s.data)).toEqual([
      [-7, -7, -7],
      [-1.2, -1.2, -1.2],
    ]);
    expect(c.every((s) => s.stack === 'cost')).toBe(true);
  });
});

describe('reconciliationMonthsChart / reconciliationMonthsTable (FR-P04 months)', () => {
  const months = [
    {
      monthStartUtc: '2026-11-01T00:00:00Z',
      openingBalance: 10_000,
      closingBalance: 10_200,
      actualChange: 200,
      expectedChange: 200,
      tradingNetResult: 200,
      cashFlows: 0,
      difference: 0,
      tolerance: 1,
      withinTolerance: true,
      note: null,
    },
    {
      monthStartUtc: '2026-12-01T00:00:00Z',
      openingBalance: null,
      closingBalance: 9_700,
      actualChange: null,
      expectedChange: -450,
      tradingNetResult: -450,
      cashFlows: 0,
      difference: null,
      tolerance: 2.25,
      withinTolerance: false,
      note: 'missing balance',
    },
  ];

  it('pairs actual and expected bars with the difference line on ONE money axis; unavailable is a gap', () => {
    const o = reconciliationMonthsChart(months, 'USD') as any;
    expect(Array.isArray(o.yAxis)).toBe(false);
    expect(o.xAxis.data).toEqual(['2026-11', '2026-12']);
    const [actual, expected, diff] = o.series;
    expect(actual.type).toBe('bar');
    expect(actual.data).toEqual([200, null]);
    expect(expected.data).toEqual([200, -450]);
    expect(diff.type).toBe('line');
    expect(diff.connectNulls).toBe(false);
    expect(diff.data.map((d: any) => d.value)).toEqual([0, null]);
    expect(diff.data[1].name).toBe('outside tolerance');
    expect(diff.data[1].symbolSize).toBeGreaterThan(diff.data[0].symbolSize);
  });

  it('the table lists the same numbers and words what is unavailable', () => {
    const t = reconciliationMonthsTable(months, 'USD', (v) => String(v));
    expect(t.columns[0]).toBe('Month (UTC)');
    expect(t.columns).toContain('Difference (USD)');
    expect(t.rows[0]).toEqual(['2026-11', '200', '200', '0', '1', 'within']);
    expect(t.rows[1]).toEqual(['2026-12', 'unavailable', '-450', 'unavailable', '2.25', 'outside']);
  });
});
