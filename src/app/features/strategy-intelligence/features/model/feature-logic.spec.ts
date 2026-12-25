import { describe, expect, it } from 'vitest';

import { fcEntry, fcEvaluation, fcRefusedEvaluation, fcStatus } from '../testing/feature-fixtures';
import {
  coverageOf,
  declarationBody,
  declarationProblems,
  declareNotice,
  emptyDeclaration,
  emptyEvaluation,
  equivalenceText,
  evaluationBody,
  evaluationIntent,
  evaluationOutcome,
  evaluationProblems,
  evaluationResultOf,
  isoOf,
  lineageOf,
  lineageOfDraft,
  noveltyOf,
  num,
  searchOf,
  show,
  timingPreview,
  timingReasonsOf,
  trialsText,
  availabilityText,
  brierWindowsChart,
  coverageTotalsOf,
  equivalentsText,
  notScanned,
  backlogAgeText,
  evaluationKeyPrefix,
  evaluationVerdictState,
  labelledFacts,
  parityState,
  pooledDeltaText,
  predictorState,
  studyIdOfKey,
  timingState,
  valueText,
  windowsImprovedText,
} from './feature-logic';

describe('SX-3 feature catalogue model', () => {
  it('coverage per kind: the gap and the missing keys; no build is unknown, never complete', () => {
    const rows = coverageOf(fcStatus())!;
    expect(rows.map((r) => r.kind)).toEqual(['Vector', 'Symbolic', 'Studio']);
    expect(rows[1]).toMatchObject({
      enumerated: 14,
      catalogued: 12,
      gap: 2,
      complete: false,
      missing: ['symbolic:901', 'symbolic:902'],
      missingTruncated: false,
    });
    expect(rows[0].complete).toBe(true);
    expect(coverageOf(fcStatus({ coverage: null }))).toBeNull();
    expect(coverageOf(null)).toBeNull();
    // the engine sends at most 50 missing keys: a larger gap says only the first are shown
    const big = coverageOf(
      fcStatus({
        coverage: { vector: { enumerated: 100, catalogued: 20, missing: ['a'], complete: false } },
      }),
    )!;
    expect(big[0].missingTruncated).toBe(true);
    // a kind the coverage document omits is kept as UNKNOWN — never dropped, never complete
    expect(big.map((r) => [r.kind, r.recorded, r.complete])).toEqual([
      ['Vector', true, false],
      ['Symbolic', false, false],
      ['Studio', false, false],
    ]);
    expect(coverageOf(fcStatus({ coverage: { enumerated: 0 } }))).toBeNull();
  });

  it("the evaluation backlog age reads the engine's seconds, never the console clock", () => {
    expect(backlogAgeText(null)).toBeNull();
    expect(backlogAgeText(undefined)).toBeNull();
    expect(backlogAgeText(42)).toBe('42 s');
    expect(backlogAgeText(5400)).toBe('1 h 30 min');
    expect(backlogAgeText(7200)).toBe('2 h');
    expect(backlogAgeText(90_000)).toBe('1 d 1 h');
  });

  it('the equivalents count follows the engine\'s scan state: "not scanned" is never 0', () => {
    expect(
      equivalentsText({ equivalents: 0, equivalentsState: 'notScanned', equivalentsKnown: null }),
    ).toBe('not scanned');
    expect(
      equivalentsText({ equivalents: 0, equivalentsState: 'scanned', equivalentsKnown: 0 }),
    ).toBe('none found');
    expect(
      equivalentsText({ equivalents: 2, equivalentsState: 'scanned', equivalentsKnown: 2 }),
    ).toBe('2');
    // An older engine without the state cannot tell a 0 apart: it says both, never guesses.
    expect(equivalentsText({ equivalents: 0 })).toBe('none found or not scanned');
    expect(equivalentsText({ equivalents: 3 })).toBe('3');
    expect(equivalentsText({ equivalents: null })).toBe('unknown');
    expect(notScanned({ equivalentsState: 'notScanned' })).toBe(true);
    expect(notScanned({ equivalentsState: 'scanned' })).toBe(false);
  });

  it('one idempotency key per evaluation intent: kept for the same body, new for an edited one', () => {
    let n = 0;
    const key = () => `k${++n}`;
    const d = { ...emptyEvaluation(), revisionId: '3' };
    const a = evaluationIntent(null, evaluationBody(41, d), key);
    expect(a.key).toBe('k1');
    expect(evaluationIntent(a, evaluationBody(41, d), key)).toBe(a);
    // the key already in the body never changes the intent
    expect(evaluationIntent(a, { ...evaluationBody(41, d), idempotencyKey: 'x' }, key)).toBe(a);
    const b = evaluationIntent(a, evaluationBody(41, { ...d, windows: 6 }), key);
    expect(b.key).toBe('k2');
    expect(evaluationIntent(null, evaluationBody(41, d), key).key).toBe('k3');
  });

  it('timing reasons and lineage are read defensively', () => {
    expect(timingReasonsOf(fcEntry().timingReasons)).toHaveLength(2);
    expect(timingReasonsOf({ x: 1 })).toEqual([]);
    const l = lineageOf(fcEntry().lineage)!;
    expect(l.inputs).toHaveLength(2);
    expect(l.inputs[0]).toMatchObject({
      source: 'candle',
      field: 'high',
      anchor: 'barClose',
      lookbackBars: 20,
      publicationDelayMinutes: null,
    });
    expect(l.transforms).toEqual(['range(20)', 'zscore fitted on authorised training rows']);
    expect(l.versions).toEqual([{ key: 'pineRuntime', value: 'v6' }]);
    expect(lineageOf('garbled')).toBeNull();
  });

  it('timing preview MIRRORS the engine classifier (timing-v1)', () => {
    const pre = (anchor: string, offsetMinutes = 0, extra = {}) => ({
      inputs: [{ source: 'candle', field: 'close', anchor, offsetMinutes, ...extra }],
    });
    expect(timingPreview(pre('barClose')).timingClass).toBe('Predictor');
    expect(timingPreview(pre('barClose', -60)).reasons[0]).toBe(
      'candle.close: known 60 min before the decision (barClose)',
    );
    expect(timingPreview(pre('fill')).timingClass).toBe('Diagnostic');
    expect(timingPreview(pre('fill')).reasons[0]).toContain('after the decision time');
    expect(timingPreview(pre('somewhere')).reasons[0]).toContain("anchor 'somewhere' is unknown");
    expect(timingPreview(pre('release', 0, { revision: 'latest' })).timingClass).toBe('Diagnostic');
    expect(timingPreview(pre('release', 30)).reasons[0]).toContain('no availability time');
    // a released fact with a known delay after the decision is diagnostic; the SCHEDULE is known in advance
    expect(timingPreview(pre('release', 0, { publicationDelayMinutes: 5 })).timingClass).toBe(
      'Diagnostic',
    );
    expect(timingPreview(pre('scheduled', 120)).timingClass).toBe('Predictor');
    expect(timingPreview({ inputs: [] }).timingClass).toBe('Diagnostic');
  });

  it('novelty: not scanned, novel, or the equivalents — reported, never merged', () => {
    expect(noveltyOf({}).scanned).toBe(false);
    expect(noveltyOf({ equivalents: 0, items: [], novel: true, merged: false })).toMatchObject({
      scanned: true,
      novel: true,
    });
    const n = noveltyOf(fcEntry().novelty);
    expect(n.items[0]).toMatchObject({
      featureKey: 'symbolic:88',
      renamed: true,
      statistic: 0.97,
      equivalenceId: 71,
    });
    expect(equivalenceText('Definition', null, false)).toContain('identical definition');
    expect(equivalenceText('RankCorrelation', -0.96, true)).toBe(
      'mirror image — Spearman ρ -0.960',
    );
    expect(equivalenceText('RankCorrelation', 0.97, false).toLowerCase()).not.toContain('merge');
  });

  it('search accounting: unknown is unknown (with its reason), never 0; a lower bound says so', () => {
    expect(searchOf(fcEntry().search)).toMatchObject({
      trials: 18,
      trialFamily: 'study:7',
      lowerBound: false,
    });
    expect(trialsText(null)).toBe('unknown');
    expect(trialsText(null, false, 'the search predates the ledger')).toBe(
      'unknown — the search predates the ledger',
    );
    expect(trialsText(400, true)).toBe('400 (at least — a lower bound)');
    expect(trialsText(0)).toBe('0');
    expect(searchOf(null)).toBeNull();
  });

  it('evaluation result: every window, NaN as "—", the decision comparison and forecast only', () => {
    const r = evaluationResultOf(fcEvaluation())!;
    expect(r.verdict).toBe('ForecastOnly');
    expect(r.tradingClaim).toBe('unresolved');
    expect(r.decisionsChanged).toBe(0);
    expect(r.delta).toMatchObject({ folds: 5, foldsImproved: 4, pooledDelta: -0.0045 });
    expect(r.windows).toHaveLength(3);
    expect(r.windows[0].improved).toBe(true);
    expect(r.windows[0].brierDelta).toBeCloseTo(-0.005, 6);
    expect(r.windows[2]).toMatchObject({ brierWith: null, brierDelta: null, improved: null });
    expect(show(null)).toBe('—');
    expect(num('NaN')).toBeNull();
    const refused = evaluationResultOf(fcRefusedEvaluation())!;
    expect(refused.refusal).toContain('DIAGNOSTIC');
    expect(refused.windows).toEqual([]);
    expect(evaluationResultOf(fcEvaluation({ result: null }))).toBeNull();
  });

  it('declaration: mirrors the engine validator; a declared search needs symbol, timeframe and a window', () => {
    const d = emptyDeclaration();
    expect(declarationProblems(d)).toEqual([
      'Name is required.',
      'Meaning is required (the mechanism that motivates the feature).',
    ]);
    d.name = 'compression';
    d.meaning = 'Compressed ranges precede expansion.';
    expect(declarationProblems(d)).toEqual([]);
    d.searchTrials = 40;
    expect(declarationProblems(d)).toContain(
      'A declared search needs symbol, timeframe and search from < search to.',
    );
    d.symbol = 'eurusd';
    d.timeframe = 'H1';
    d.searchFromUtc = '2026-01-01T00:00';
    d.searchToUtc = '2026-06-01T00:00';
    expect(declarationProblems(d)).toEqual([]);
    d.searchTrials = 1.5;
    expect(declarationProblems(d)).toContain('Search trials: a whole number from 0 to 10,000,000.');
    d.searchTrials = 40;
    d.inputs = [];
    expect(declarationProblems(d)).toContain('1–100 lineage inputs.');
  });

  it('declaration body: trimmed, symbol upper case, the window only with a search, lineage-v1', () => {
    const d = {
      ...emptyDeclaration(),
      name: ' c ',
      meaning: ' m ',
      symbol: 'eurusd',
      timeframe: 'H1',
      transforms: 'range(20)\n\n tanh ',
    };
    const b = declarationBody(d);
    expect(b).toMatchObject({
      name: 'c',
      meaning: 'm',
      symbol: 'EURUSD',
      searchTrials: 0,
      searchFromUtc: null,
      key: null,
    });
    expect(b.lineage).toMatchObject({
      version: 'lineage-v1',
      transforms: ['range(20)', 'tanh'],
      sourceLoss: 'unknown',
    });
    expect(lineageOfDraft(d).inputs[0]).toMatchObject({
      source: 'candle',
      field: 'close',
      anchor: 'barClose',
    });
    expect(isoOf('2026-01-01T00:00')).toBe('2026-01-01T00:00:00.000Z');
    expect(isoOf('nope')).toBeNull();
  });

  it('evaluation request: mirrors the validator; the body carries only what was given', () => {
    const d = emptyEvaluation();
    expect(evaluationProblems(41, d)).toEqual(['Pick the Studio revision to evaluate on.']);
    d.revisionId = '3';
    d.windows = 1;
    expect(evaluationProblems(41, d)).toContain('Windows: 2 to 20 (or empty: the default 5).');
    d.windows = 5;
    d.baseline = 'rsi_14, atr_ratio';
    expect(evaluationProblems(41, d)).toEqual([]);
    expect(evaluationProblems(0, d)).toContain('Pick a catalogued feature.');
    expect(evaluationBody(41, d)).toEqual({
      candidateEntryId: 41,
      researchStudyRevisionId: 3,
      baseline: ['rsi_14', 'atr_ratio'],
      symbol: null,
      windows: 5,
      idempotencyKey: null,
    });
  });

  it('the evaluation answer: queued is ok; a typed refusal (-11, data = the stored id) is a REFUSAL, not a warning', () => {
    expect(
      evaluationOutcome({
        status: true,
        responseCode: '00',
        message: 'Evaluation Queued',
        data: 81,
      }),
    ).toEqual({
      tone: 'ok',
      text: 'Evaluation Queued (evaluation #81)',
      refusal: null,
      evaluationId: 81,
    });
    const refused = evaluationOutcome({
      status: false,
      responseCode: '-11',
      data: 82,
      message:
        'features.diagnosticCandidate: the candidate depends on observations after the decision',
    });
    expect(refused).toMatchObject({
      tone: 'info',
      refusal: 'features.diagnosticCandidate',
      evaluationId: 82,
    });
    expect(refused.text).toBe(
      'Refused (features.diagnosticCandidate): the candidate depends on observations after the decision — recorded as evaluation #82',
    );
    // other -11 / -14 carry data 0: a plain refusal, nothing stored
    expect(
      evaluationOutcome({
        status: false,
        responseCode: '-14',
        data: 0,
        message: 'Revision not found',
      }),
    ).toEqual({
      tone: 'bad',
      text: 'Revision not found',
      refusal: null,
      evaluationId: null,
    });
    expect(
      evaluationOutcome({
        status: false,
        responseCode: '-202-approval',
        message: 'Sent for approval',
      }).tone,
    ).toBe('warn');
    expect(declareNotice('Declared declared:x v1: Diagnostic (never a predictor)', 44).tone).toBe(
      'warn',
    );
    expect(declareNotice('Declared declared:x v1: Predictor', 45).tone).toBe('ok');
  });

  it('a coverage kind the build did not report is "unknown", never dropped; totals when sent', () => {
    const rows = coverageOf(
      fcStatus({
        coverage: { vector: { enumerated: 3, catalogued: 3, missing: [], complete: true } },
      }),
    )!;
    expect(rows.map((r) => [r.kind, r.known])).toEqual([
      ['Vector', true],
      ['Symbolic', false],
      ['Studio', false],
    ]);
    expect(rows[1]).toMatchObject({
      enumerated: null,
      catalogued: null,
      gap: null,
      complete: false,
    });
    expect(coverageTotalsOf(fcStatus())).toEqual({
      enumerated: 164,
      catalogued: 162,
      complete: false,
    });
    expect(coverageTotalsOf(fcStatus({ coverage: { vector: {} } }))).toBeNull();
  });

  it('unknown words: equivalents, availability, trials', () => {
    expect(availabilityText(null)).toBe('unknown');
    expect(availabilityText(0)).toBe('at the decision (0 min)');
    expect(availabilityText(-15)).toBe('15 min before the decision');
    expect(availabilityText(5)).toBe('5 min after the decision');
  });

  it('kit states: refusals are problems, verdicts are results (never red), muted is neutral', () => {
    expect(timingState('Predictor').tone).toBe('ok');
    expect(timingState('Diagnostic').tone).toBe('warn');
    expect(parityState('Disagreed').tone).toBe('bad');
    expect(parityState('NotServed').tone).toBe('neutral');
    expect(predictorState('Failed').tone).toBe('info');
    expect(evaluationVerdictState('ForecastOnly')).toMatchObject({
      tone: 'info',
      label: 'Forecast only',
    });
    expect(evaluationVerdictState('Inconclusive').tone).toBe('warn');
    expect(evaluationVerdictState('NoIncrementalValue').tone).toBe('neutral');
    expect(evaluationVerdictState('None').label).toBe('No verdict');
  });

  it('documents in words, never raw JSON; result figures with signs and denominators', () => {
    expect(valueText({ releases: [{ id: 12, status: 'Active' }] })).toBe(
      'releases #12 · status Active',
    );
    expect(labelledFacts({ releaseParityChecks: 1 })).toEqual([
      { label: 'Release parity checks', value: '1' },
    ]);
    const r = evaluationResultOf(fcEvaluation())!;
    expect(pooledDeltaText(r.delta)).toBe('−0.004500 [−0.008000, −0.001000]');
    expect(windowsImprovedText(r.delta)).toBe('4 of 5');
    expect(r.windows[0]).toMatchObject({ logLossWithout: 0.69, aucWith: 0.55 });
    expect(r.delta!.meanFoldDelta).toBe(-0.004);
    const chart = brierWindowsChart(r.windows) as unknown as {
      series: { data: (number | string)[] }[];
    };
    expect(chart.series[1].data[2]).toBe('-');
    expect(studyIdOfKey('studio:7:range_compression')).toBe(7);
    expect(studyIdOfKey('symbolic:88')).toBeNull();
    expect(evaluationKeyPrefix(41)).toBe('console:feature-eval:e41');
  });
});
