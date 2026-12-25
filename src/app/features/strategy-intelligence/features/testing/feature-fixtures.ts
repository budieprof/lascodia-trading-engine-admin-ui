/**
 * SX-3 feature catalogue fixtures — EXACT engine shapes (feat/sx3 48805af81). No Angular imports: the E2E loads this in Node.
 */
import type {
  FeatureEvaluableRevision,
  FeatureCatalogEntry,
  FeatureCatalogEntrySummary,
  FeatureCatalogueStatus,
  FeatureEquivalence,
  FeatureEvaluation,
  FeatureEvaluationTotals,
  FeatureOperationalRecord,
} from '../types/feature.types';

export const FC_URL = 'http://test/api/v1/lascodia-trading-engine/strategy-intelligence/features';
const T0 = '2026-12-21T09:00:00Z';

export function fcStatus(p: Partial<FeatureCatalogueStatus> = {}): FeatureCatalogueStatus {
  return {
    platformEnabled: true,
    enabled: true,
    source: 'organisation',
    lastBuildAtUtc: T0,
    lastScanAtUtc: T0,
    rebuildRequestedAtUtc: null,
    lastError: null,
    coverage: {
      vector: { enumerated: 120, catalogued: 120, missing: [], complete: true },
      symbolic: {
        enumerated: 14,
        catalogued: 12,
        missing: ['symbolic:901', 'symbolic:902'],
        complete: false,
      },
      studio: { enumerated: 30, catalogued: 30, missing: [], complete: true },
      enumerated: 164,
      catalogued: 162,
      complete: false,
    },
    currentByKind: { Vector: 120, Symbolic: 12, Studio: 30, Declared: 2 },
    currentByTiming: { Predictor: 160, Diagnostic: 4 },
    equivalences: 9,
    renamedEquivalences: 2,
    evaluationsQueued: 1,
    evaluationsOldestQueuedAtUtc: '2026-12-21T07:30:00Z',
    evaluationsBacklogAgeSeconds: 5400,
    atUtc: T0,
    dataLimits: [
      'Vector slots are hand-authored: the search that chose them predates the exposure ledger (search trials unknown).',
      'Symbolic search trials are population × generations as configured unless the ledger row is visible (House).',
    ],
    ...p,
  };
}

export function fcSummary(p: Partial<FeatureCatalogEntrySummary> = {}): FeatureCatalogEntrySummary {
  return {
    id: 41,
    featureKey: 'studio:7:range_compression',
    kind: 'Studio',
    version: 2,
    isCurrent: true,
    name: 'range_compression',
    displayName: 'Range compression',
    timingClass: 'Predictor',
    predictorStatus: 'Passed',
    servingParity: 'Agreed',
    symbol: 'EURUSD',
    timeframe: 'H1',
    equivalents: 1,
    equivalentsState: 'scanned',
    equivalentsKnown: 1,
    searchTrials: 18,
    trialFamily: 'study:7',
    knownAtUtc: T0,
    ...p,
  };
}

export function fcDiagnosticSummary(
  p: Partial<FeatureCatalogEntrySummary> = {},
): FeatureCatalogEntrySummary {
  return fcSummary({
    id: 44,
    featureKey: 'declared:fill-slippage',
    kind: 'Declared',
    version: 1,
    name: 'fill slippage',
    displayName: 'fill slippage',
    timingClass: 'Diagnostic',
    predictorStatus: 'NotApplicable',
    servingParity: 'NotServed',
    equivalents: 0,
    equivalentsState: 'notScanned',
    equivalentsKnown: null,
    searchTrials: 0,
    trialFamily: null,
    ...p,
  });
}

export function fcVectorSummary(): FeatureCatalogEntrySummary {
  return fcSummary({
    id: 42,
    featureKey: 'vector:V4',
    kind: 'Vector',
    version: 1,
    name: 'V4',
    displayName: 'V4 — ATR-normalised return',
    predictorStatus: 'Untested',
    servingParity: 'Unverified',
    symbol: null,
    timeframe: null,
    equivalents: 0,
    equivalentsState: 'scanned',
    equivalentsKnown: 0,
    searchTrials: null,
    trialFamily: null,
  });
}

export function fcOperational(p: Partial<FeatureOperationalRecord> = {}): FeatureOperationalRecord {
  return {
    id: 501,
    featureKey: 'studio:7:range_compression',
    entryId: 41,
    usage: { releases: [{ id: 12, status: 'Active' }] },
    servingParity: 'Agreed',
    parity: { releaseParityChecks: 1, releaseParityFailures: 0 },
    sourceLossBehaviour:
      'A missing value is na and the row is excluded (counted); a retired input refuses release scoring.',
    observedAtUtc: T0,
    knownAtUtc: T0,
    ...p,
  };
}

export function fcEquivalence(p: Partial<FeatureEquivalence> = {}): FeatureEquivalence {
  return {
    id: 71,
    featureKeyA: 'studio:7:range_compression',
    featureKeyB: 'symbolic:88',
    entryIdA: 41,
    entryIdB: 43,
    method: 'RankCorrelation',
    statistic: 0.97,
    inverse: false,
    renamed: true,
    symbol: 'EURUSD',
    timeframe: 'H1',
    populationFromUtc: '2025-01-01T00:00:00Z',
    populationToUtc: '2026-06-30T00:00:00Z',
    rows: 4200,
    detail: { commonRows: 4200 },
    knownAtUtc: T0,
    ...p,
  };
}

const win = (index: number, without: number, withF: number, changed: number) => ({
  index,
  fitFromUtc: '2025-01-01T00:00:00Z',
  fitToUtc: `2025-0${index + 2}-01T00:00:00Z`,
  testFromUtc: `2025-0${index + 2}-02T00:00:00Z`,
  testToUtc: `2025-0${index + 3}-01T00:00:00Z`,
  fitRows: 1000 + index * 200,
  testRows: 200,
  brierWithout: without,
  brierWith: withF,
  logLossWithout: 0.69,
  logLossWith: 0.68,
  aucWithout: 0.52,
  aucWith: 0.55,
  decisionsChanged: changed,
  tradesWithout: 40,
  tradesWith: 40 + changed,
  meanNetRWithout: 0.02,
  meanNetRWith: changed ? 0.04 : 0.02,
});

export function fcEvaluation(p: Partial<FeatureEvaluation> = {}): FeatureEvaluation {
  return {
    id: 81,
    candidateFeatureKey: 'studio:7:range_compression',
    candidateEntryId: 41,
    researchStudyId: 7,
    researchStudyRevisionId: 3,
    symbol: 'EURUSD',
    timeframe: 'H1',
    baseline: ['rsi_14', 'atr_ratio'],
    direction: 'Add',
    windows: 5,
    horizonBars: 12,
    decisionThreshold: 0.55,
    status: 'Completed',
    verdict: 'ForecastOnly',
    refusalReason: null,
    result: {
      verdict: 'ForecastOnly',
      direction: 'Add',
      windows: [
        win(0, 0.25, 0.245, 0),
        win(1, 0.251, 0.246, 0),
        win(2, 0.249, 'NaN' as unknown as number, 0),
      ],
      brierDelta: {
        folds: 5,
        foldsImproved: 4,
        meanFoldDelta: -0.004,
        pooledDelta: -0.0045,
        ciLow: -0.008,
        ciHigh: -0.001,
        blockBars: 12,
        resamples: 2000,
      },
      decisionsChanged: 0,
      tradingClaim: 'unresolved',
      reason:
        'Brier improves (pooled Δ -0.004500) but no decision changes at the registered threshold 0.55',
      rows: 1000,
      fromUtc: '2025-01-01T00:00:00Z',
      toUtc: '2026-06-30T00:00:00Z',
      trials: 2,
    },
    trials: 2,
    exposureProducerKey: 'feature-eval:81',
    requestedBy: 'user:1',
    requestedAtUtc: T0,
    completedAtUtc: T0,
    knownAtUtc: T0,
    ...p,
  };
}

export function fcRefusedEvaluation(): FeatureEvaluation {
  const why =
    'the candidate is DIAGNOSTIC (it depends on observations after the decision time) and is never evaluated as a predictor (FR-X12); evaluate its predictor variant instead';
  return fcEvaluation({
    id: 82,
    candidateFeatureKey: 'declared:fill-slippage',
    candidateEntryId: 44,
    status: 'Refused',
    verdict: 'None',
    refusalReason: why,
    result: {
      verdict: 'None',
      direction: 'Add',
      windows: [],
      decisionsChanged: 0,
      tradingClaim: 'unresolved',
      reason: why,
      rows: 0,
      trials: 0,
      refusal: why,
    },
    trials: 0,
    exposureProducerKey: null,
  });
}

export function fcEntry(p: Partial<FeatureCatalogEntry> = {}): FeatureCatalogEntry {
  return {
    summary: fcSummary(),
    meaning: 'Compressed ranges precede directional expansion.',
    falsifiedBy: 'No effect after conditioning on realised volatility.',
    lineage: {
      version: 'lineage-v1',
      inputs: [
        {
          source: 'candle',
          field: 'high',
          symbol: 'EURUSD',
          timeframe: 'H1',
          anchor: 'barClose',
          offsetMinutes: 0,
          lookbackBars: 20,
        },
        {
          source: 'candle',
          field: 'low',
          symbol: 'EURUSD',
          timeframe: 'H1',
          anchor: 'barClose',
          offsetMinutes: 0,
          lookbackBars: 20,
        },
      ],
      transforms: ['range(20)', 'zscore fitted on authorised training rows'],
      calendars: [],
      versions: { pineRuntime: 'v6' },
      caveats: ['Weekend gaps are excluded.'],
      sourceLoss: 'A missing bar is na; the row is excluded.',
      fittedOn: 'development folds only',
    },
    definitionDigest: 'ab12cd34ef56ab12cd34',
    sourceRef: 'ResearchStudyRevision:3#range_compression',
    timingReasons: [
      'candle.high[EURUSD]: known 0 min before the decision (barClose)',
      'candle.low[EURUSD]: known 0 min before the decision (barClose)',
    ],
    latestAvailabilityMinutes: 0,
    counterpartFeatureKey: null,
    implementationFeatureKey: null,
    novelty: {
      equivalents: 1,
      items: [
        {
          featureKey: 'symbolic:88',
          name: 'gp_tree_88',
          method: 'RankCorrelation',
          statistic: 0.97,
          inverse: false,
          renamed: true,
          rows: 4200,
          population: 'EURUSD H1 2025-01-01..2026-06-30',
          equivalenceId: 71,
        },
      ],
      novel: false,
      merged: false,
    },
    evidence: { source: { study: 7 }, evaluations: [] },
    search: {
      trialFamily: 'study:7',
      trials: 18,
      producerKey: 'study:7',
      how: 'the trials of the study’s revisions up to this one',
      lowerBound: false,
      backfilled: false,
    },
    searchProducerKey: 'study:7',
    searchExposureId: null,
    supersededByEntryId: null,
    versions: [fcSummary({ id: 40, version: 1, isCurrent: false }), fcSummary()],
    operational: [fcOperational()],
    equivalences: [fcEquivalence()],
    evaluations: [fcEvaluation()],
    counterpartEntryId: null,
    implementationEntryId: null,
    researchStudyId: 7,
    researchStudyRevisionId: 3,
    researchStudyRevisionNumber: 4,
    ...p,
  };
}

/** `evaluations/list` totals (engine, over the whole filter). */
export function fcEvaluationTotals(
  p: Partial<FeatureEvaluationTotals> = {},
): FeatureEvaluationTotals {
  return {
    total: 2,
    byStatus: { Queued: 0, Running: 0, Completed: 1, Refused: 1, Failed: 0 },
    byVerdict: { None: 1, AddsValue: 0, ForecastOnly: 1, NoIncrementalValue: 0, Inconclusive: 0 },
    ...p,
  };
}

export function fcDiagnosticEntry(): FeatureCatalogEntry {
  return fcEntry({
    summary: fcDiagnosticSummary(),
    meaning: 'Slippage at the fill explains realised cost.',
    lineage: {
      version: 'lineage-v1',
      inputs: [{ source: 'execution', field: 'slippage', anchor: 'fill', offsetMinutes: 0 }],
      sourceLoss: 'unknown',
    },
    timingReasons: ['execution.slippage: observed at the fill, which is after the decision time'],
    latestAvailabilityMinutes: null,
    novelty: {},
    search: { trials: 0, how: 'declared without a search' },
    versions: [fcDiagnosticSummary()],
    operational: [],
    equivalences: [],
    evaluations: [fcRefusedEvaluation()],
  });
}

/** A frozen Studio revision with a feature manifest (the evaluation picker). */
export function fcRevision(p: Partial<FeatureEvaluableRevision> = {}): FeatureEvaluableRevision {
  return {
    studyId: 7,
    studyName: 'EURUSD H1 compression',
    revisionId: 3,
    revisionNumber: 4,
    label: 'EURUSD H1 compression · r4',
    frozenAtUtc: '2026-12-20T09:00:00Z',
    symbol: 'EURUSD',
    timeframe: 'H1',
    featureSets: ['core', 'volatility'],
    outputs: ['atr_ratio', 'rsi_14'],
    ...p,
  };
}

export const fcPaged = <T>(data: T[]) => ({
  pager: {
    totalItemCount: data.length,
    filter: null,
    currentPage: 1,
    itemCountPerPage: 200,
    pageNo: 1,
    pageSize: 200,
  },
  data,
});
