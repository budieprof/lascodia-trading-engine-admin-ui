import { describe, expect, it } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';

import { NOT_SERVED_MESSAGE, asPanel, piFailure, routeNotServed } from './pi-availability';
import { barsChart, dayChart, overlayChart } from './pi-charts';
import {
  alternativeRows,
  attributionView,
  decisionOf,
  divergenceView,
  firstOf,
  freshnessOf,
  intervalText,
  isTerminal,
  jointGroups,
  listQueryFor,
  memberMatrix,
  overlaySeries,
  parseJson,
  statisticVerdicts,
  uncertaintyFor,
  uncertaintyOf,
  unreconstructableOf,
  whatAddedProblems,
  whatAddedRequest,
} from './pi-compare';
import { piAttribution, piComparison, piDivergence } from '../testing/pi-fixtures';

describe('route not served (PI-2 not in this engine) vs not found', () => {
  it('a plain 404 without the envelope is UNAVAILABLE', () => {
    const e = new HttpErrorResponse({ status: 404, error: null });
    expect(routeNotServed(e)).toBe(true);
    expect(piFailure(e)).toEqual({
      status: 'unavailable',
      data: null,
      message: NOT_SERVED_MESSAGE,
    });
    expect(routeNotServed(new HttpErrorResponse({ status: 404, error: '' }))).toBe(true);
  });
  it('a 404 carrying the engine envelope (-14) is NOT-FOUND', () => {
    const e = new HttpErrorResponse({
      status: 404,
      error: { status: false, responseCode: '-14', message: 'Comparison not found' },
    });
    expect(routeNotServed(e)).toBe(false);
    expect(piFailure(e).status).toBe('notFound');
  });
  it('other failures keep the Studio classes', () => {
    expect(
      piFailure(new HttpErrorResponse({ status: 503, error: { responseCode: '-503' } })).status,
    ).toBe('disabled');
    expect(piFailure(new HttpErrorResponse({ status: 500, error: null })).status).toBe('error');
    expect(asPanel({ status: 'unavailable', data: null, message: 'x' }).status).toBe('idle');
  });
});

describe('parseJson', () => {
  it('never throws', () => {
    expect(parseJson('{"a":1}')).toEqual({ a: 1 });
    expect(parseJson('{bad')).toBeNull();
    expect(parseJson(null)).toBeNull();
    expect(parseJson('  ')).toBeNull();
  });
});

describe('alternatives side by side (FR-P06)', () => {
  const c = piComparison();
  const rows = alternativeRows(c);

  it('orders by ordinal, parses results and measures every difference from Keep', () => {
    expect(rows.map((r) => r.kind)).toEqual([
      'Keep',
      'ReduceLeaveUnused',
      'AddSubstitute',
      'Defer',
    ]);
    const keep = rows[0];
    expect(keep.isKeep).toBe(true);
    expect(keep.vsKeep).toBeNull();
    const fund = rows[2];
    expect(fund.vsKeep).toEqual({
      net: -800,
      drawdownPp: expect.closeTo(-1.4, 5),
      costs: 150,
      missed: 11,
    });
    expect(fund.candidateNet).toBe(4800);
    expect(fund.compliance?.status).toBe('Incomplete');
    expect(rows[1].vsKeep?.net).toBe(-1300);
  });

  it('a Defer without a result keeps nulls and its ruled-out reason', () => {
    const d = rows[3];
    expect(d.result).toBeNull();
    expect(d.vsKeep).toEqual({ net: null, drawdownPp: null, costs: null, missed: null });
    expect(d.ruledOut).toBe('not enough independent episodes');
  });

  it('overlays only paths that were stored', () => {
    const o = overlaySeries(rows);
    expect(o.map((s) => s.label)).toEqual([
      'Keep (current policy)',
      'Reduce and leave unused',
      'Fund C, C first',
    ]);
    expect(o[0].underwater.every(([, v]) => v === null || v <= 0)).toBe(true);
  });

  it('member matrix marks members absent from a path', () => {
    const m = memberMatrix(rows);
    expect(m.members).toContain('C (s3)');
    expect(m.cells['Keep (current policy)']['C (s3)']).toBeUndefined();
    expect(m.cells['Fund C, C first']['C (s3)']).toBe(4800);
  });

  it('reads the decision, uncertainty and refused statistic verdicts', () => {
    expect(decisionOf(c)?.disposition).toBe('Keep');
    const u = uncertaintyOf(c);
    expect(uncertaintyFor(u, 1)?.episodes?.provisional).toBe(true);
    expect(uncertaintyFor(u, 9)).toBeNull();
    const refused = statisticVerdicts(u).filter((v) => v.comparable === false);
    expect(refused[0].refusalReason).toMatch(/^Refused:/);
    expect(unreconstructableOf(c)[0].blocking).toBe(false);
    expect(freshnessOf(c)?.label).toBe('Exploratory');
    expect(intervalText({ low: -12, high: 1.5, method: 'bootstrap' })).toBe(
      '[-12.00, 1.50] (bootstrap)',
    );
    expect(intervalText(null)).toBe('—');
    expect(isTerminal('Running')).toBe(false);
    expect(isTerminal('Stale')).toBe(true);
  });
});

describe('first divergence (FR-P07)', () => {
  it('parses competing orders, capacity in both paths, the chain and the paths', () => {
    const v = divergenceView(piDivergence());
    expect(v.competing.map((c) => c.memberKey)).toEqual(['s3', 's1']);
    expect(v.capacity?.alternative?.openPositions).toBe(5);
    expect(v.capacity?.holders).toEqual(['bt:m3:t4:L']);
    expect(v.chain[0].kind).toBe('Admitted');
    expect(v.paths?.endDifference).toBe(-800);
    expect(v.kindLabel).toBe('Displaced (lost the capacity)');
  });
  it('malformed payloads are empty, never guessed', () => {
    const v = divergenceView(
      piDivergence({
        competingOrdersJson: '{',
        availableCapacity: null,
        displacedChainJson: null,
        pathsJson: 'x',
      }),
    );
    expect(v.competing).toEqual([]);
    expect(v.capacity).toBeNull();
    expect(v.chain).toEqual([]);
    expect(v.paths).toBeNull();
  });
  it('first and first-collision per alternative', () => {
    const rows = [
      piDivergence({ id: 1, isFirst: true, isFirstCollision: false }),
      piDivergence({ id: 2, isFirst: false, isFirstCollision: true }),
      piDivergence({ id: 3, alternativeId: 999 }),
    ];
    const f = firstOf(rows, 403);
    expect(f.first?.id).toBe(1);
    expect(f.collision?.id).toBe(2);
    expect(firstOf([piDivergence()], 403).collision).toBeNull();
  });
});

describe('attribution (FR-P08)', () => {
  it('keeps the effects separate with their uncertainty and notes', () => {
    const v = attributionView(piAttribution());
    expect(v.dto.recordedContribution).toBe(4800);
    expect(v.dto.removalEffect).toBe(-800);
    expect(v.dto.replacementEffect).toBe(500);
    expect(v.halfWidth).toBe(650);
    expect(v.scope).toBe('candidate');
    expect(v.notes[0][0]).toBe('recorded');
    expect(
      attributionView(piAttribution({ uncertainty: null, uncertaintyJson: null })).halfWidth,
    ).toBeNull();
  });
  it('lists joint groups once', () => {
    expect(
      jointGroups([
        piAttribution({ jointGroupKey: 'g1' }),
        piAttribution({ id: 2, jointGroupKey: 'g1' }),
        piAttribution({ id: 3 }),
      ]),
    ).toEqual(['g1']);
  });
});

describe('"What did this strategy add?" (FR-P05)', () => {
  it('builds the request per entry point, idempotent by key', () => {
    expect(
      whatAddedRequest(
        { kind: 'strategy', strategyId: 3 },
        { accountId: 7, subjectStrategyIds: [3] },
        'n1',
      ),
    ).toEqual({
      kind: 'WhatDidThisAdd',
      entryPoint: 'Strategy',
      tradingAccountId: 7,
      portfolioBacktestRunId: null,
      subjectStrategyIds: [3],
      fromUtc: null,
      toUtc: null,
      purpose: 'Exploratory',
      idempotencyKey: 'console:what-added:acct7:s3:n1',
    });
    const pb = whatAddedRequest(
      { kind: 'portfolioBacktest', runId: 12 },
      { accountId: null, subjectStrategyIds: [5, 2, 5] },
      'n',
    );
    expect(pb).toMatchObject({
      entryPoint: 'PortfolioBacktest',
      tradingAccountId: null,
      portfolioBacktestRunId: 12,
      subjectStrategyIds: [2, 5],
    });
    expect(pb.idempotencyKey).toBe('console:what-added:pbt12:s2-5:n');
  });
  it('problems mirror the engine validator', () => {
    expect(
      whatAddedProblems(
        { kind: 'strategy', strategyId: 3 },
        { accountId: null, subjectStrategyIds: [3] },
      ),
    ).toEqual(['Choose the account to replay.']);
    expect(
      whatAddedProblems(
        { kind: 'account', accountId: 7 },
        { accountId: 7, subjectStrategyIds: [] },
      )[0],
    ).toMatch(/at least one/);
    expect(
      whatAddedProblems(
        { kind: 'portfolioBacktest', runId: 1 },
        { accountId: null, subjectStrategyIds: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
      ),
    ).toEqual(['At most 8 subject strategies.']);
    expect(
      whatAddedProblems(
        { kind: 'account', accountId: 7 },
        { accountId: 7, subjectStrategyIds: [1], fromUtc: '2026-02-01', toUtc: '2026-01-01' },
      ),
    ).toEqual(['fromUtc must be before toUtc.']);
  });
  it('list queries per entry point', () => {
    expect(listQueryFor({ kind: 'strategy', strategyId: 3 })).toEqual({ strategyId: 3 });
    expect(listQueryFor({ kind: 'account', accountId: 7 })).toEqual({ accountId: 7 });
    expect(listQueryFor({ kind: 'portfolioBacktest', runId: 1 })).toEqual({});
  });
});

describe('chart options', () => {
  it('gaps stay null and every series is on the declared axis', () => {
    const o = dayChart(['d1', 'd2'], [{ name: 'Equity', data: [1, null] }], 'USD') as {
      xAxis: { data: string[] };
      series: { data: unknown[]; connectNulls: boolean }[];
    };
    expect(o.xAxis.data).toEqual(['d1', 'd2']);
    // an isolated point carries its own marker (lineData), a gap stays null
    expect(o.series[0].data).toEqual([
      { value: 1, symbol: 'circle' },
      { value: null, symbol: 'none' },
    ]);
    expect(o.series[0].connectNulls).toBe(false);
    const ov = overlayChart(
      [{ label: 'Keep', equity: [['t', 1]], underwater: [], margin: [] }],
      'equity',
      'e',
    ) as {
      series: { name: string }[];
    };
    expect(ov.series[0].name).toBe('Keep');
    const b = barsChart(['a'], [null], 'x') as { series: { data: unknown[] }[] };
    expect(b.series[0].data).toEqual([null]);
  });
});

describe('research kit page helpers (verdict first, Δ vs Keep)', () => {
  it('titles the comparison by what it asks', async () => {
    const { comparisonTitle, subjectIdsOf } = await import('./pi-compare');
    expect(comparisonTitle(piComparison())).toBe('What did Strategy #3 add?');
    expect(
      comparisonTitle(
        piComparison({ subjectStrategyId: null, requestJson: '{"subjectStrategyIds":[3,5]}' }),
      ),
    ).toBe('What did Strategies #3, #5 add?');
    expect(comparisonTitle(piComparison({ kind: 'ExplicitAlternatives' }))).toBe(
      'Explicit alternatives',
    );
    expect(
      subjectIdsOf(piComparison({ subjectStrategyId: null, requestJson: 'not json' })),
    ).toEqual([]);
  });

  it('the best alternative vs Keep, Keep pinned first, sub-labels never repeat the label', async () => {
    const { bestVsKeep, keepFirst, alternativeSubLabel } = await import('./pi-compare');
    const rows = alternativeRows(piComparison());
    // Reduce −1,300, Fund C −800, Defer no net → Fund C
    expect(bestVsKeep(rows)?.label).toBe('Fund C, C first');
    expect(bestVsKeep(rows.filter((r) => r.isKeep))).toBeNull();
    const reordered = keepFirst([...rows].reverse());
    expect(reordered[0].isKeep).toBe(true);
    expect(reordered.slice(1).map((r) => r.dto.ordinal)).toEqual([1, 2, 3]);
    const keep = rows.find((r) => r.isKeep)!;
    expect(alternativeSubLabel({ ...keep, label: 'Keep (current policy)' })).not.toContain('Keep');
    expect(alternativeSubLabel(rows.find((r) => r.kind === 'AddSubstitute')!)).toContain(
      'Add / substitute',
    );
  });

  it('the cumulative difference from Keep uses only instants both stored curves share (never interpolated)', async () => {
    const { deltaVsKeepSeries } = await import('./pi-compare');
    const rows = alternativeRows(piComparison());
    const d = deltaVsKeepSeries(rows);
    expect(d.map((s) => s.label)).toEqual(['Reduce and leave unused', 'Fund C, C first']);
    // Keep +3000, Reduce +2500 on the first instant → −500
    expect(d[0].points[0][1]).toBe(-500);
    // no Keep curve → nothing derived
    expect(deltaVsKeepSeries(rows.filter((r) => !r.isKeep))).toEqual([]);
  });

  it('the Δ chart has Keep as a zero reference line, one colour per series', async () => {
    const { deltaChart } = await import('./pi-charts');
    const o = deltaChart([{ label: 'A', points: [['t', 1]] }], 'USD', ['#257de0']) as {
      series: { markLine?: { data: { yAxis: number }[] }; lineStyle?: { color: string } }[];
      yAxis: { name: string };
    };
    expect(o.series[0].markLine!.data[0].yAxis).toBe(0);
    expect(o.series[0].lineStyle!.color).toBe('#257de0');
    expect(o.yAxis.name).toBe('USD');
  });
});
