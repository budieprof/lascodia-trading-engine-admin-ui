import { describe, expect, it } from 'vitest';

import {
  canCompareStatistics,
  clockLabel,
  concernsAccount,
  costMismatchCount,
  costMismatchLabel,
  dateInputToIso,
  exposureCurrencies,
  exposureSeries,
  filterOpportunities,
  isVersionConflict,
  maxUnderwater,
  memberMismatch,
  pauseHeadline,
  pauseSwitch,
  money,
  objectiveDiff,
  objectiveProblems,
  pageOf,
  positiveId,
  reasonText,
  reconciliationTone,
  refusalTotals,
  stageCounts,
  statisticAvailability,
  timelinePoints,
  timelineTotals,
  tradeLabels,
  typedBlocked,
  typedMatches,
  typedWordProblems,
  utc,
  utcDate,
  viewsOf,
  EMPTY_FILTER,
  ALL_PI_VIEWS,
} from './pi-logic';
import {
  piCostModel,
  piDay,
  piObjectiveDocument,
  piOpportunities,
  piReconciliation,
  piStatistic,
  piStatus,
  piTimeline,
} from '../testing/pi-fixtures';

describe('UTC wording', () => {
  it('labels every instant UTC and never invents one', () => {
    expect(utc('2026-12-17T14:05:33Z')).toBe('2026-12-17 14:05 UTC');
    expect(utc(null)).toBe('—');
    expect(utc('not a date')).toBe('—');
    expect(utcDate('2026-12-17T23:59:00Z')).toBe('2026-12-17');
  });
  it('turns a date input into a UTC instant (start or end of day)', () => {
    expect(dateInputToIso('2026-12-01')).toBe('2026-12-01T00:00:00Z');
    expect(dateInputToIso('2026-12-01', true)).toBe('2026-12-01T23:59:59Z');
    expect(dateInputToIso('12/01/2026')).toBeNull();
    expect(dateInputToIso('')).toBeNull();
  });
  it('money keeps missing values missing', () => {
    expect(money(null)).toBe('—');
    expect(money(1234.5, 'USD')).toBe('1,234.50 USD');
  });
});

describe('clocks (FR-P03)', () => {
  it('prefers the engine description, else the console copy of Describe', () => {
    expect(clockLabel('NewYork1700', 'engine words')).toBe('engine words');
    expect(clockLabel('UtcDay')).toBe('UTC calendar day (00:00 UTC roll)');
    expect(clockLabel('Weird')).toBe('Weird');
  });
});

describe('timeline (FR-P02)', () => {
  const tl = piTimeline();

  it('a day without equity is a gap, not zero, and does not move the peak', () => {
    const pts = timelinePoints(tl.days);
    expect(pts.map((p) => p.equity)).toEqual([10_100, null, 9_595]);
    expect(pts[1].underwaterPct).toBeNull();
    expect(pts[0].underwaterPct).toBe(0);
    expect(pts[2].underwaterPct).toBeCloseTo(-5, 5);
    expect(maxUnderwater(pts)).toBeCloseTo(-5, 5);
    expect(pts[1].gaps).toEqual(['balances: feed unavailable', 'risk snapshots: feed unavailable']);
  });

  it('no equity at all → no underwater figure', () => {
    expect(maxUnderwater(timelinePoints([piDay({ equity: null })]))).toBeNull();
  });

  it('sums refusals by reason, largest first', () => {
    expect(refusalTotals(tl.days)).toEqual([
      { reason: 'capacity.max_open', count: 6 },
      { reason: 'tier1.spread', count: 3 },
    ]);
  });

  it('exposure per currency: a missing row is null, not zero', () => {
    const days = [piDay(), piDay({ exposure: [{ currency: 'JPY', net: 10 }] })];
    expect(exposureCurrencies(days)).toEqual(['EUR', 'JPY', 'USD']);
    expect(exposureSeries(days, 'JPY')).toEqual([null, 10]);
  });

  it('totals count days with missing data', () => {
    const t = timelineTotals(tl.days);
    expect(t.daysWithGaps).toBe(1);
    expect(t.rejected).toBe(3);
    expect(t.blocked).toBe(6);
    expect(t.net).toBe(150);
  });
});

describe('opportunity explorer', () => {
  const recs = piOpportunities().records;

  it('filters by symbol, strategy, reason, origin and site', () => {
    expect(filterOpportunities(recs, { ...EMPTY_FILTER, symbol: 'gbp' }).map((r) => r.id)).toEqual([
      102,
    ]);
    expect(
      filterOpportunities(recs, { ...EMPTY_FILTER, strategyId: '1208' }).map((r) => r.id),
    ).toEqual([101, 103]);
    expect(
      filterOpportunities(recs, { ...EMPTY_FILTER, reason: 'max open' }).map((r) => r.id),
    ).toEqual([101]);
    expect(
      filterOpportunities(recs, { ...EMPTY_FILTER, reason: 'tier1' }).map((r) => r.id),
    ).toEqual([102]);
    expect(
      filterOpportunities(recs, { ...EMPTY_FILTER, site: 'ExecutionReport' }).map((r) => r.id),
    ).toEqual([103]);
    expect(filterOpportunities(recs, { ...EMPTY_FILTER, origin: 'Derived' })).toEqual([]);
  });

  it('counts stages and words reasons', () => {
    expect(stageCounts(recs)).toEqual({
      Eligible: 0,
      Rejected: 1,
      Blocked: 1,
      Submitted: 0,
      Filled: 1,
    });
    expect(reasonText({ reason: null, reasonKey: 'k' })).toBe('k');
    expect(reasonText({ reason: 'Words', reasonKey: 'k' })).toBe('Words');
  });

  it('pages and clamps', () => {
    const list = Array.from({ length: 120 }, (_, i) => i);
    expect(pageOf(list, 1, 50)).toMatchObject({ page: 1, pages: 3, from: 1, to: 50, total: 120 });
    expect(pageOf(list, 9, 50)).toMatchObject({ page: 3, from: 101, to: 120 });
    expect(pageOf([], 1, 50)).toMatchObject({ page: 1, pages: 1, from: 0, to: 0 });
  });
});

describe('objective (MIRRORS AccountObjectiveService.Validate)', () => {
  it('a derived default is valid', () => {
    expect(objectiveProblems(piObjectiveDocument())).toEqual([]);
  });

  it('names every problem in the engine’s words', () => {
    const d = piObjectiveDocument({ purpose: ' ' });
    d.evaluation = {
      ...d.evaluation,
      horizonTradingDays: 0,
      minimumWorthwhileChangePctOfEquity: 101,
      acceptableUncertainty: 2,
      primaryMeasure: '',
    };
    d.changeAllowance = {
      ...d.changeAllowance,
      maxChangesPerHorizon: -1,
      maxTurnoverPctPerChange: 200,
      maxLevel: 'P9',
      eligibleActions: ['trade'],
    };
    expect(objectiveProblems(d)).toEqual([
      'purpose is required',
      'evaluation.horizonTradingDays must be in [1, 2520]',
      'evaluation.minimumWorthwhileChangePctOfEquity must be in [0, 100]',
      'evaluation.acceptableUncertainty must be in [0, 1]',
      'evaluation.primaryMeasure is required',
      'changeAllowance.maxChangesPerHorizon must be in [0, 1000]',
      'changeAllowance.maxTurnoverPctPerChange must be in [0, 100]',
      'changeAllowance.maxLevel must be P0, P1, P2 or P3',
      "changeAllowance.eligibleActions: 'trade' is not simulate, shadow or apply",
    ]);
    expect(objectiveProblems(piObjectiveDocument({ purpose: 'x'.repeat(501) }))).toEqual([
      'purpose is at most 500 characters',
    ]);
    expect(objectiveProblems(null)).toEqual(['document is required']);
  });

  it('diffs leaves only', () => {
    const a = piObjectiveDocument();
    const b = piObjectiveDocument({ purpose: 'diversify losses' });
    b.changeAllowance = { ...b.changeAllowance, eligibleActions: ['simulate'] };
    expect(objectiveDiff(a, b)).toEqual([
      { path: 'changeAllowance.eligibleActions', before: 'simulate, shadow', after: 'simulate' },
      { path: 'purpose', before: 'preserve drawdown buffer', after: 'diversify losses' },
    ]);
    expect(objectiveDiff(a, piObjectiveDocument())).toEqual([]);
  });

  it('typed confirmation is exact; -409 is a version conflict', () => {
    expect(typedMatches(' CHANGE ', 'CHANGE')).toBe(true);
    expect(typedMatches('change', 'CHANGE')).toBe(false);
    // The typed-word line appears only once something WRONG is typed; the dialog stays blocked meanwhile.
    expect(typedWordProblems('', 'HALT')).toEqual([]);
    expect(typedWordProblems('  ', 'HALT')).toEqual([]);
    expect(typedWordProblems('HAL', 'HALT')).toEqual(['Type HALT to confirm.']);
    expect(typedWordProblems('HALT', 'HALT')).toEqual([]);
    expect(typedBlocked('', 'HALT')).toBe(true);
    expect(typedBlocked('HALT', 'HALT')).toBe(false);
    expect(isVersionConflict('-409')).toBe(true);
    expect(isVersionConflict('-11')).toBe(false);
  });
});

describe('cost model (MIRRORS AccountCostModelService.Label)', () => {
  it('labels a mismatch in the engine’s words', () => {
    expect(costMismatchLabel('k1', 'k1')).toBeNull();
    expect(costMismatchLabel('k1', null)).toBe(
      'replay cost model unknown (no key): cannot back a P3 decision',
    );
    expect(costMismatchLabel('k1', 'k2')).toBe(
      "replayed on cost model 'k2', not the account's 'k1': labelled, cannot back a P3 decision",
    );
  });
  it('per member', () => {
    const cm = piCostModel();
    expect(memberMismatch(cm.members[0])).toBeNull();
    expect(memberMismatch(cm.members[1])).toContain("not the account's");
    expect(memberMismatch({ ...cm.members[1], evidenceKey: null })).toContain(
      'no backtest evidence',
    );
    expect(costMismatchCount(cm)).toBe(1);
    expect(costMismatchCount(null)).toBe(0);
  });
});

describe('reconciliation (FR-P04)', () => {
  it('tones and groups labelled trades', () => {
    expect(reconciliationTone('Reconciled')).toBe('ok');
    expect(reconciliationTone('Incomplete')).toBe('warn');
    expect(reconciliationTone('Unreconciled')).toBe('bad');
    expect(tradeLabels(piReconciliation().report)).toEqual([
      { label: 'external position: opened at the broker, no engine order', count: 1, net: 0 },
    ]);
  });
});

describe('statistics (FR-P03, MIRRORS StatisticProvenance.CanCompare)', () => {
  it('reads the stored availability', () => {
    const a = statisticAvailability(piStatistic());
    expect(a.counts).toMatchObject({ observed: 20, genuineZero: 2, missing: 2, total: 22 });
    expect(a.refusal).toBeNull();
    expect(
      statisticAvailability({
        availability: { availability: null, refusal: 'refused: before capture' },
      }),
    ).toEqual({
      counts: null,
      refusal: 'refused: before capture',
    });
    expect(statisticAvailability({ availability: null })).toEqual({ counts: null, refusal: null });
  });

  it('allows identical declarations', () => {
    expect(
      canCompareStatistics(piStatistic(), piStatistic({ id: 302, name: 'other' })).allowed,
    ).toBe(true);
  });

  it('refuses a clock mismatch and names every mismatch', () => {
    const v = canCompareStatistics(
      piStatistic(),
      piStatistic({
        id: 302,
        name: 'optimizer daily R',
        clock: 'UtcDay',
        units: 'R',
        missingTreatment: 'ZeroFilled',
      }),
    );
    expect(v.allowed).toBe(false);
    expect(v.mismatches.map((m) => m.split(':')[0])).toEqual(['clock', 'units', 'missing data']);
    expect(v.refusalReason).toMatch(
      /^Refused: account daily net result and optimizer daily R cannot be compared — clock:/,
    );
  });

  it('refuses different windows', () => {
    const v = canCompareStatistics(
      piStatistic(),
      piStatistic({ windowToUtc: '2026-12-02T00:00:00Z' }),
    );
    expect(v.mismatches[0]).toMatch(/^window:/);
  });
});

describe('realtime tickles', () => {
  it('maps kinds to views', () => {
    expect(viewsOf({ kind: 'comparison.completed' })).toEqual(['comparisons']);
    // PI-5 Observe / PI-6 Govern
    expect(viewsOf({ kind: 'decision.scored' })).toEqual(['decisions', 'scorecard']);
    expect(viewsOf({ kind: 'decision.halted' })).toContain('decisions');
    expect(viewsOf({ kind: 'authority.evaluated' })).toEqual(['authority']);
    expect(viewsOf({ kind: 'application.applied' })).toEqual([
      'applications',
      'allocation',
      'decisions',
    ]);
    expect(viewsOf({ kind: 'application.reverted' })).toContain('allocation');
    expect(viewsOf({ kind: 'authority.accountEvaluated' })).toEqual(['p3']);
    expect(viewsOf({ kind: 'objective.versioned' })).toEqual(['objective']);
    expect(viewsOf({ kind: 'reconciliation.completed' })).toEqual(['reconciliation']);
    // The engine never emits `costModel.changed` (ri-pi-api-recheck §7): an unknown kind re-reads everything.
    expect(viewsOf({ kind: 'costModel.changed' })).toContain('objective');
    expect(viewsOf({ kind: 'member.changed' })).toContain('costModel');
    expect(viewsOf({ kind: 'admin.paused' })).toEqual(['admin']);
    expect(viewsOf({ kind: 'admin.resumed' })).toEqual(['admin']);
    expect(viewsOf({ kind: 'stream.captureStarted' })).toEqual([
      'opportunities',
      'reconciliation',
      'admin',
    ]);
    // PI-2 comparisons share the channel (engine PortfolioComparisonActivity: `comparison.<status>`).
    expect(viewsOf({ kind: 'comparison.queued' })).toEqual(['comparisons']);
    // an unknown kind refreshes EVERY view (safe) — the whole set, whatever its size
    expect(viewsOf({ kind: 'something.new' })).toEqual(ALL_PI_VIEWS);
  });
  it('an event concerns its own account (or every account when it names none)', () => {
    expect(concernsAccount({ kind: 'x', tradingAccountId: 7 }, 7)).toBe(true);
    expect(concernsAccount({ kind: 'x', tradingAccountId: 8 }, 7)).toBe(false);
    expect(concernsAccount({ kind: 'x', tradingAccountId: null }, 7)).toBe(true);
  });
  it('positive ids only', () => {
    expect(positiveId('7')).toBe(7);
    expect(positiveId('0')).toBeNull();
    expect(positiveId('-1')).toBeNull();
    expect(positiveId('abc')).toBeNull();
    expect(positiveId('99999999999999999999')).toBeNull();
  });
});

describe('kill switch (engine pause / resume, feat/ri 18c6f1aa8)', () => {
  const running = {
    available: true,
    paused: false,
    scope: null,
    tenantPaused: false,
    globalPaused: false,
  };

  it('available only when the engine reports a paused state (an older engine: "not available yet")', () => {
    expect(pauseSwitch(piStatus())).toEqual({ ...running, available: false });
    expect(pauseSwitch(null).available).toBe(false);
    expect(pauseSwitch(piStatus({ paused: false }))).toEqual(running);
  });

  it('`paused` is the organisation’s own switch; the EFFECTIVE state is paused OR globalPaused, global wins the scope', () => {
    expect(pauseSwitch(piStatus({ paused: true, globalPaused: false }))).toEqual({
      ...running,
      paused: true,
      scope: 'tenant',
      tenantPaused: true,
    });
    // a platform-wide pause stops this organisation even though its own switch is off — never "running"
    const global = pauseSwitch(
      piStatus({ paused: false, globalPaused: true, globalPausedReason: 'drill' }),
    );
    expect(global).toEqual({ ...running, paused: true, scope: 'global', globalPaused: true });
    expect(pauseHeadline(global)).toMatch(/PAUSED platform-wide/);
    expect(pauseSwitch(piStatus({ paused: true, globalPaused: true })).scope).toBe('global');
    expect(pauseHeadline(running)).toBe('Running');
  });

  it('`pause` (the engine’s effective state) is authoritative when sent', () => {
    const pause = {
      paused: true,
      scope: 'global' as const,
      tenantPaused: false,
      tenantReason: null,
      tenantPausedBy: null,
      tenantPausedAtUtc: null,
      globalPaused: true,
      globalReason: 'platform drill',
      globalChangedBy: 'person:1',
      globalChangedAtUtc: '2026-12-22T09:00:00Z',
    };
    expect(pauseSwitch(piStatus({ paused: false, globalPaused: false, pause }))).toEqual({
      ...running,
      paused: true,
      scope: 'global',
      globalPaused: true,
    });
  });
});
