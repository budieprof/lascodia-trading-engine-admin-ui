import { describe, expect, it } from 'vitest';

import {
  correctionNotices,
  coverageSpan,
  filterSources,
  readCoverage,
  sessionCompleteness,
  snapshotCoverage,
  snapshotIdentity,
  snapshotInputs,
  sourcesPage,
  storedHistory,
} from './data-coverage';
import { isDataCorrected, scenarioPayload, scenarioRows, scenarioText } from './cost-scenarios';
import {
  compact,
  correlationText,
  correlationVerdict,
  histogramBars,
  missingShare,
  parseHorizons,
  sortRedundancy,
  stability,
} from './feature-diagnostics';
import {
  applyInsertions,
  contextSeriesSentences,
  copiedSentence,
  copyRefusalText,
  insertionSteps,
  copyIntoStudyBlocker,
  verifiesRoundTrip,
} from './feature-copy';
import type {
  CostScenarioReplay,
  DatasetSnapshot,
  FeatureDiagnostic,
  FeedCoverage,
  StudyDataSource,
} from '../types/data.types';

const COV: FeedCoverage = {
  feed: 'mt5:ea',
  symbol: 'EURUSD',
  timeframe: 'H1',
  calendar: 'FX',
  warmupBars: 250,
  present: 1000,
  closedSlots: 300,
  missingSlots: 20,
  staleBars: 5,
  presentWhileClosed: 2,
  recordedSpreadBars: 900,
  sessions: [{ session: 'London', expected: 400, present: 390, missing: 10, stale: 1 }],
  longestMissing: [],
  publication: 'bar close',
};

function snap(over: Partial<DatasetSnapshot> = {}): DatasetSnapshot {
  return {
    id: 1,
    symbol: 'EURUSD',
    timeframe: 'H1',
    source: 'mt5:ea',
    priceBasis: 'bid',
    feed: null,
    assetClass: null,
    settlementCurrency: null,
    calendar: 'FX',
    timeZone: 'UTC',
    calendarDigest: null,
    firstBarUtc: null,
    lastBarUtc: null,
    developmentCutoffUtc: '2024-01-01T00:00:00Z',
    warmupBars: 250,
    decisionBars: 1000,
    gaps: 3,
    weekendGaps: 1,
    contentHash: 'abc',
    sourceHash: null,
    inputsDigest: null,
    identity: null,
    coverage: null,
    costs: null,
    corrections: null,
    instrumentEvents: null,
    loadedAtUtc: '2024-02-01T00:00:00Z',
    ...over,
  };
}

describe('W3 data readings', () => {
  it('keeps closed, missing, stale and present-while-closed apart', () => {
    const r = readCoverage(COV);
    expect(r.expectedOpen).toBe(1018);
    expect(r.completeness).toBeCloseTo(998 / 1018);
    expect(r.notes).toHaveLength(4);
    expect(r.notes.join(' ')).toContain('present-while-closed');
    expect(sessionCompleteness(COV.sessions[0])).toBeCloseTo(0.975);
    expect(
      sessionCompleteness({ session: 'x', expected: 0, present: 0, missing: 0, stale: 0 }),
    ).toBeNull();
  });

  it('reads stored snapshot JSON defensively (object or string), else null', () => {
    expect(snapshotCoverage(snap({ coverage: COV }))?.missingSlots).toBe(20);
    expect(snapshotCoverage(snap({ coverage: JSON.stringify(COV) }))?.present).toBe(1000);
    expect(snapshotCoverage(snap({ coverage: { foo: 1 } }))).toBeNull();
    expect(
      snapshotIdentity(snap({ identity: { symbol: 'EURUSD', pipSize: 0.0001 } }))?.symbol,
    ).toBe('EURUSD');
    expect(snapshotIdentity(snap())).toBeNull();
  });

  it('lists correction notices in any stored shape, verbatim', () => {
    expect(correctionNotices(snap())).toEqual([]);
    expect(correctionNotices(snap({ corrections: ['2023-04 re-hashed'] }))).toEqual([
      { segment: null, detail: '2023-04 re-hashed' },
    ]);
    expect(
      correctionNotices(
        snap({ corrections: [{ month: '2023-05', message: 'bar 12:00 corrected' }] }),
      ),
    ).toEqual([{ segment: '2023-05', detail: 'bar 12:00 corrected' }]);
    expect(correctionNotices(snap({ corrections: { changed: ['2023-06'] } }))[0].segment).toBe(
      '2023-06',
    );
    expect(correctionNotices(snap({ corrections: {} }))).toEqual([]);
  });

  it('orders coverage spans by timeframe and filters sources', () => {
    const s: StudyDataSource = {
      symbol: 'EURUSD',
      assetClass: 'FxMajor',
      priceBasis: 'bid',
      source: 'mt5:ea',
      settlementCurrency: 'USD',
      calendar: 'FX',
      timeZone: 'UTC',
      pipSize: 0.0001,
      status: null,
      coverage: { D1: { firstUtc: 'a', lastUtc: 'b' }, M5: { firstUtc: 'c', lastUtc: 'd' } },
    };
    expect(coverageSpan(s).map((x) => x.timeframe)).toEqual(['M5', 'D1']);
    // Re-review B5: a row's stored history comes from its own coverage; "none" only when the engine says so.
    expect(storedHistory(s)).toEqual({
      kind: 'spans',
      spans: [
        { timeframe: 'M5', first: 'c', last: 'd' },
        { timeframe: 'D1', first: 'a', last: 'b' },
      ],
    });
    expect(
      storedHistory({
        ...s,
        coverage: {
          M1: { firstUtc: null, lastUtc: null },
          H1: { firstUtc: '2017-01-02T00:00:00Z', lastUtc: '2026-12-16T09:00:00Z' },
        },
      }),
    ).toEqual({
      kind: 'spans',
      spans: [{ timeframe: 'H1', first: '2017-01-02T00:00:00Z', last: '2026-12-16T09:00:00Z' }],
    });
    expect(
      storedHistory({
        ...s,
        coverage: { M1: { firstUtc: null, lastUtc: null }, H1: { firstUtc: null, lastUtc: null } },
      }),
    ).toEqual({ kind: 'none' });
    expect(storedHistory({ ...s, coverage: {} })).toEqual({ kind: 'none' });
    expect(storedHistory({ ...s, coverage: null })).toEqual({ kind: 'notReported' });
    expect(filterSources([s], 'fxmaj')).toHaveLength(1);
    expect(filterSources([s], 'crypto')).toHaveLength(0);
  });
});

describe('W3 cost-scenario replays', () => {
  const replay: CostScenarioReplay = {
    id: 7,
    runId: 41,
    scenarioId: 'wide',
    scenario: { id: 'wide', spreadPips: 3 },
    result: {
      scenario: { id: 'wide', spreadPips: 3 },
      costs: [],
      trials: [
        {
          trialKey: 'tk',
          key: 'candidate/linear',
          rows: 100,
          repriced: 90,
          dropped: 2,
          baseNetR: 10,
          scenarioNetR: 6,
          replay: { model: { trades: 40, netRPerTrade: 0.15 } } as never,
        },
      ],
      note: 'no refit',
    },
    dataHash: 'h',
    createdBy: 'ana',
    createdAtUtc: '2024-01-01T00:00:00Z',
  };

  it('flattens replays per trial with the net R change', () => {
    const r = scenarioRows([replay]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({
      scenarioId: 'wide',
      key: 'candidate/linear',
      deltaNetR: -4,
      trades: 40,
      dropped: 2,
    });
    expect(scenarioText({ id: 'x', spreadPips: 2, financingMultiplier: 1.5 })).toBe(
      'spread 2 pips · financing ×1.5',
    );
    expect(scenarioText({ id: 'x' })).toBe('no change');
  });

  it('recognises the data.corrected refusal and sends only what was set', () => {
    expect(isDataCorrected(null, 'data.corrected: the EURUSD data changed since run 4')).toBe(true);
    expect(isDataCorrected('-11', 'other')).toBe(false);
    expect(scenarioPayload([{ id: 'a', spreadPips: 2, slippagePips: null }])).toEqual([
      { id: 'a', spreadPips: 2 },
    ]);
  });
});

describe('W4 feature diagnostics readings', () => {
  it('calls a correlation evidence only when its interval excludes zero', () => {
    expect(correlationVerdict({ n: 10, rho: 0.2, ciLow: 0.05, ciHigh: 0.3, method: 's' })).toBe(
      'positive',
    );
    expect(correlationVerdict({ n: 10, rho: -0.2, ciLow: -0.3, ciHigh: -0.1, method: 's' })).toBe(
      'negative',
    );
    expect(correlationVerdict({ n: 10, rho: 0.2, ciLow: -0.05, ciHigh: 0.3, method: 's' })).toBe(
      'noEvidence',
    );
    expect(correlationVerdict({ n: 3, rho: null, ciLow: null, ciHigh: null, method: 's' })).toBe(
      'unavailable',
    );
    expect(correlationText({ n: 50, rho: 0.0841, ciLow: 0.03, ciHigh: 0.137, method: 's' })).toBe(
      'ρ 0.084 [0.030, 0.137] · n 50',
    );
    expect(correlationText({ n: 3, rho: null, ciLow: null, ciHigh: null, method: 's' })).toBe(
      'not computable (n 3)',
    );
  });

  it('draws histogram bars relative to the tallest bin', () => {
    const b = histogramBars([
      { lower: 0, upper: 1, count: 5 },
      { lower: 1, upper: 2, count: 10 },
    ]);
    expect(b.map((x) => x.height)).toEqual([0.5, 1]);
    expect(b[1].label).toBe('1 – 2: 10');
    expect(compact(0.00001234)).toBe('1.23e-5');
  });

  it('summarises stability and sorts redundancy', () => {
    const est = (rho: number, lo: number, hi: number) => ({
      n: 10,
      rho,
      ciLow: lo,
      ciHigh: hi,
      method: 's',
    });
    const s = stability(
      [
        { group: '2019', fromUtc: null, toUtc: null, estimate: est(0.1, 0.02, 0.2) },
        { group: '2020', fromUtc: null, toUtc: null, estimate: est(-0.1, -0.2, 0.05) },
      ],
      est(0.05, 0.01, 0.1),
    );
    expect(s).toMatchObject({ groups: 2, sameSign: 1, significant: 1 });
    const r = sortRedundancy([
      { a: 'a', b: 'b', n: 1, spearman: 0.2, pearson: 0.2, redundant: false },
      { a: 'c', b: 'd', n: 1, spearman: 0.1, pearson: 0.9, redundant: true },
    ]);
    expect(r[0].a).toBe('c');
    expect(missingShare({ decisionRows: 100, missing: 5 } as FeatureDiagnostic)).toBe(0.05);
  });

  it('parses horizons', () => {
    expect(parseHorizons('24, 1 6 6')).toEqual([1, 6, 24]);
    expect(parseHorizons('')).toEqual([]);
    expect(parseHorizons('0')).toBeNull();
    expect(parseHorizons('a')).toBeNull();
  });
});

describe('W4 mined-feature copy', () => {
  it('review fix: replays any number of steps — metadata, native element and one step per context series', () => {
    const before = '{\n  // keep\n  "dataset": { "contextSeries": [] },\n  "features": {},\n}';
    // step 1 metadata, 2 native, 3 and 4 one context series each — offsets in the text BEFORE each step
    const s1 = { step: 1, offset: before.indexOf('{},') + 1, text: '"metadata": {}' };
    const t1 = applyInsertions(before, [s1])!;
    const s2 = { step: 2, offset: t1.indexOf('"metadata"'), text: '"native": [], ' };
    const t2 = applyInsertions(t1, [s2])!;
    const s3 = {
      step: 3,
      offset: t2.indexOf('[]') + 1,
      text: '{ "id": "usdchf", "symbol": "USDCHF", "timeframe": "H1" }',
    };
    const t3 = applyInsertions(t2, [s3])!;
    const s4 = {
      step: 4,
      offset: t3.indexOf('} ]') + 1,
      text: ', { "id": "gbpusd", "symbol": "GBPUSD", "timeframe": "H1" }',
    };
    const after = applyInsertions(t3, [s4])!;
    const insertions = [s4, s2, s3, s1]; // order on the wire must not matter
    expect(applyInsertions(before, insertions)).toBe(after);
    expect(insertionSteps(insertions)).toBe(4);
    const copied = {
      studyId: 3,
      draftVersion: 7,
      outputName: 'x',
      translation: 'native',
      reason: 'cross-asset leaves',
      verifiedBars: 0,
      maxRelativeError: null,
      provenance: {} as never,
      draftStudyJson: after,
      draftFeatureSource: '',
      textPreserving: true,
      insertions,
      contextSeriesAdded: [
        { id: 'usdchf', symbol: 'USDCHF', timeframe: 'H1' },
        { id: 'gbpusd', symbol: 'GBPUSD', timeframe: 'H1' },
      ],
      contextSeriesAlreadyDeclared: ['EURGBP H1'],
    };
    expect(verifiesRoundTrip(before, copied)).toBe(true);
    const sentence = copiedSentence({ id: 732, name: 'xa' }, copied);
    expect(sentence).toContain('4 insertion(s) in 4 step(s)');
    expect(sentence).toContain(
      'Added context series USDCHF H1 (id “usdchf”), GBPUSD H1 (id “gbpusd”)',
    );
    expect(sentence).toContain('Already declared, nothing added: EURGBP H1.');
    expect(contextSeriesSentences({})).toEqual([]); // old answers
  });

  it('review fix: a refused copy says nothing changed (once)', () => {
    expect(copyRefusalText('Feature already copied.', 'x')).toBe(
      'Feature already copied. Nothing was changed.',
    );
    expect(copyRefusalText('Cannot copy. Nothing was changed.', 'x')).toBe(
      'Cannot copy. Nothing was changed.',
    );
    expect(copyRefusalText('', 'Not copied.')).toBe('Not copied. Nothing was changed.');
  });

  it('copies into this study only with nothing unsaved — comments and trailing commas are fine (text-preserving)', () => {
    const ok = { readOnly: false, dirty: false, studyJson: '{"a":1}', studyId: 3 };
    expect(copyIntoStudyBlocker(ok)).toBeNull();
    expect(copyIntoStudyBlocker({ ...ok, dirty: true })).toContain('unsaved');
    expect(copyIntoStudyBlocker({ ...ok, readOnly: true })).toContain('cannot write');
    expect(copyIntoStudyBlocker({ ...ok, studyJson: '{ // c\n "a": 1, }' })).toBeNull();
  });

  it('replays the engine insertions step by step and proves the round trip', () => {
    const before = '{\n  // keep me\n  "features": { "sets": {} },\n}';
    const at = before.indexOf('} },') + 2; // inside the features object, after its sets
    const insertions = [
      { step: 1, offset: at, text: ', "metadata": { "m": {} } ' },
      { step: 2, offset: 1, text: ' ' },
    ];
    const after = applyInsertions(before, insertions)!;
    expect(after).toContain('// keep me');
    expect(after.indexOf('"metadata"')).toBeGreaterThan(0);
    const copied = {
      studyId: 3,
      draftVersion: 6,
      outputName: 'm',
      translation: 'pine',
      reason: null,
      verifiedBars: 1,
      maxRelativeError: null,
      provenance: {} as never,
      draftStudyJson: after,
      draftFeatureSource: '',
      textPreserving: true,
      insertions,
    };
    expect(verifiesRoundTrip(before, copied)).toBe(true);
    expect(verifiesRoundTrip(before + ' ', copied)).toBe(false);
    expect(verifiesRoundTrip(before, { ...copied, textPreserving: false })).toBe(false);
    expect(applyInsertions('ab', [{ step: 1, offset: 9, text: 'x' }])).toBeNull();
    expect(copiedSentence({ id: 1, name: 'f' }, copied)).toContain('2 insertion(s)');
  });

  it('describes a verified Pine copy and a native fallback', () => {
    const base = {
      studyId: 3,
      draftVersion: 5,
      outputName: 'mined_12',
      reason: null,
      verifiedBars: 500,
      maxRelativeError: 1.2e-12,
      provenance: {} as never,
      draftStudyJson: '{}',
      draftFeatureSource: '',
      textPreserving: false,
      insertions: [],
    };
    expect(copiedSentence({ id: 12, name: 'f' }, { ...base, translation: 'pine' })).toContain(
      'verified on 500 bar(s)',
    );
    expect(
      copiedSentence(
        { id: 12, name: 'f' },
        { ...base, translation: 'native', reason: 'cross-asset leaf' },
      ),
    ).toContain('frozen native feature (cross-asset leaf)');
  });
});

describe('usability review 2026-12-16: data sources page and what a run read', () => {
  const src = (symbol: string): StudyDataSource => ({
    symbol,
    assetClass: 'FxMajor',
    priceBasis: 'bid',
    source: 'mt5:ea',
    settlementCurrency: 'USD',
    calendar: 'fx',
    timeZone: 'UTC',
    pipSize: 0.0001,
    status: null,
    coverage: null,
  });
  const base = { sideInputKinds: [], economicCountries: [], externalDependencies: [] };

  it('shows the engine’s page as sent: its total, its page, from–to', () => {
    const p = sourcesPage(
      {
        ...base,
        instruments: [src('EURUSD'), src('EURGBP')],
        pager: { currentPage: 3, itemCountPerPage: 50, totalItemCount: 1234 },
      },
      ' eur ',
      3,
      50,
    );
    expect(p).toMatchObject({
      page: 3,
      pages: 25,
      total: 1234,
      from: 101,
      to: 102,
      search: 'eur',
      server: true,
    });
    expect(p.rows.map((r) => r.symbol)).toEqual(['EURUSD', 'EURGBP']);
  });

  it('re-review B5: keeps the engine’s order (exact matches first) — no client re-sort', () => {
    const order = ['EURUSD', 'AUDEURUSD', 'EURUSD.x', 'BEURUSD'];
    const p = sourcesPage(
      {
        ...base,
        instruments: order.map(src),
        pager: { currentPage: 1, itemCountPerPage: 50, totalItemCount: 4 },
      },
      'EURUSD',
      1,
      50,
    );
    expect(p.rows.map((r) => r.symbol)).toEqual(order);
  });

  it('an empty search answer has no rows and no range', () => {
    const p = sourcesPage(
      {
        ...base,
        instruments: [],
        pager: { currentPage: 1, itemCountPerPage: 50, totalItemCount: 0 },
      },
      'zzz',
      1,
      50,
    );
    expect(p).toMatchObject({ total: 0, from: 0, to: 0, pages: 0 });
  });

  it('filters and pages an older engine’s whole list locally', () => {
    const list = Array.from({ length: 30 }, (_, i) => src(`SYM${String(i).padStart(2, '0')}`));
    const p = sourcesPage({ ...base, instruments: [...list, src('EURUSD')] }, 'sym', 2, 25);
    expect(p).toMatchObject({ server: false, total: 30, pages: 2, page: 2, from: 26, to: 30 });
  });

  it('reads the FEED coverage from `coverage` and also from an older wrapper', () => {
    expect(snapshotCoverage(snap({ coverage: COV }))?.sessions).toHaveLength(1);
    // Before 2026-12-16 the API sent the stored wrapper as `coverage`: fresh runs looked "pre per-session".
    const wrapped = snap({ coverage: { coverage: COV, sideInputs: [], contextExcludedRows: 2 } });
    expect(snapshotCoverage(wrapped)?.sessions[0].session).toBe('London');
    expect(snapshotInputs(wrapped)?.contextExcludedRows).toBe(2);
  });

  it('reads `inputsCoverage`: context coverage per series and the row counts', () => {
    const s = snap({
      coverage: COV,
      inputsCoverage: {
        sideInputs: [],
        context: [],
        contextCoverage: [{ ...COV, symbol: 'USDCHF' }, { nonsense: true }],
        featureValues: [],
        contextExcludedRows: 0,
        costUnavailableRows: 7,
        providerReads: 1,
      },
    });
    const inp = snapshotInputs(s)!;
    expect(inp.contextCoverage.map((c) => c.symbol)).toEqual(['USDCHF']);
    expect(inp.costUnavailableRows).toBe(7);
    expect(snapshotInputs(snap({ coverage: COV }))).toBeNull();
    expect(snapshotInputs(snap({ coverage: COV, inputsCoverage: { sideInputs: [] } }))).toBeNull();
  });
});
