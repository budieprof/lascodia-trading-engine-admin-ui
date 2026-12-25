/**
 * SX-2 fixtures in the engine's exact shapes (camelCase, enum names, string payloads where the engine sends strings).
 * Shared by the component specs and the e2e mock engine (`e2e/support/market-intelligence-engine.ts`).
 */
import type {
  MarketIntelligenceStatus,
  RegimeComparison,
  RegimeComparisonResult,
  RegimeConsumer,
  RegimeDeclineFlag,
  RegimeDetectorError,
  RegimeInterpretation,
  RegimeRecord,
  RegimeVersionSummary,
} from '../types/market.types';

export const MI_URL = 'http://test/api/v1/lascodia-trading-engine/market-intelligence';

export const MI_V1 = 'Configurable/2#9f2c11aa';
export const MI_V2 = 'Configurable/3#a1b2c3d4';
export const MI_LIMITS =
  'MT5 provides no order-book depth (liquidity = spread and tick activity only); the economic calendar stores no publication time or revision vintages (events = schedule only, released values unused); cross-market dependency is regime breadth across the engine’s symbols, not a correlation estimate.';

const T = (d: number, h = 14, m = 0) =>
  `2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`;

// ── status ──

export function miStatus(p: Partial<MarketIntelligenceStatus> = {}): MarketIntelligenceStatus {
  return {
    enabled: true,
    platformEnabled: true,
    captureEnabled: true,
    captureBreakerOpen: false,
    captureBudgetMs: 1.0,
    bufferedInThisProcess: 12,
    outboxPending: 4,
    outboxParked: 1,
    oldestPendingStagedUtc: T(22, 13, 58),
    records: 1840,
    interpretations: 2310,
    detectorErrors: 512,
    queuedComparisons: 1,
    currentClassifierVersion: MI_V2,
    dataLimits: MI_LIMITS,
    ...p,
  };
}

/** Production: all three switches off, empty totals. */
export function miStatusOff(p: Partial<MarketIntelligenceStatus> = {}): MarketIntelligenceStatus {
  return miStatus({
    enabled: false,
    platformEnabled: false,
    captureEnabled: false,
    bufferedInThisProcess: 0,
    outboxPending: 0,
    outboxParked: 0,
    oldestPendingStagedUtc: null,
    records: 0,
    interpretations: 0,
    detectorErrors: 0,
    queuedComparisons: 0,
    currentClassifierVersion: 'unversioned',
    ...p,
  });
}

/** Only the organisation switch off. */
export const miStatusOrgOff = () => miStatus({ enabled: false });
/** Only capture off (this API process). */
export const miStatusCaptureOff = () => miStatus({ captureEnabled: false });
export const miStatusBreaker = () => miStatus({ captureBreakerOpen: true });

// ── consumers (all 13, some 0) ──

const KEYS: [string, RegimeConsumer['kind'], number][] = [
  ['account.patient-trader', 'Account', 0],
  ['model.feature-standardisation', 'Model', 120],
  ['model.hot-swap', 'Model', 0],
  ['model.regime-routing', 'Model', 340],
  ['model.transition-guard', 'Model', 0],
  ['position.regime-management', 'Account', 42],
  ['signal.archetype-gate', 'Strategy', 610],
  ['signal.mtf-confirmation', 'Strategy', 205],
  ['strategy.blocked-regimes', 'Strategy', 18],
  ['strategy.evaluation-regime', 'Strategy', 488],
  ['strategy.health', 'Strategy', 17],
  ['strategy.script-regime', 'Strategy', 0],
  ['symbol.regime-coherence', 'Symbol', 0],
];

export function miConsumers(): RegimeConsumer[] {
  return KEYS.map(([key, kind, records]) => ({
    key,
    kind,
    records,
    lastAtUtc: records ? T(22, 13, 55) : null,
  }));
}

// ── records ──

const DIMENSIONS = JSON.stringify({
  direction: {
    value: 'directional',
    uncertainty: 0.28,
    stalenessSeconds: 300,
    unknown: false,
    reason: 'ADX 31.2',
    asOfUtc: T(22, 13, 55),
    source: 'capture',
  },
  volatility: {
    value: 'normal',
    uncertainty: 0.28,
    stalenessSeconds: 300,
    unknown: false,
    asOfUtc: T(22, 13, 55),
    source: 'capture',
  },
  liquidity: {
    value: 'normal',
    uncertainty: 0.2,
    unknown: false,
    asOfUtc: T(22, 13, 59),
    source: 'as-of',
  },
  crossMarket: {
    unknown: true,
    reason: 'fewer than three symbols classified within coverage',
    source: 'as-of',
  },
  events: { value: 'none scheduled', unknown: false, asOfUtc: T(22, 14), source: 'as-of' },
});

const INPUTS = JSON.stringify({
  adx: 31.2,
  atr: 0.00082,
  volatilityScore: 0.44,
  source: 'snapshot',
  snapshotId: 7781,
  classifiedAtUtc: T(22, 13, 55),
  coverageSeconds: 7200,
  dataLimits: MI_LIMITS,
});

export function miInterpretation(p: Partial<RegimeInterpretation> = {}): RegimeInterpretation {
  return {
    id: 501,
    recordId: 9,
    method: 'Hindsight',
    regime: 'Ranging',
    confidence: null,
    classifierVersion: 'hindsight/realised.1',
    agreesWithRecord: false,
    windowFromUtc: T(22, 14),
    windowToUtc: T(22, 17),
    detailsJson: JSON.stringify({
      bars: 3,
      efficiencyRatio: 0.18,
      volatilityRatio: 0.92,
      bearishShare: 0.33,
      horizonBars: 3,
      rule: 'RegimeRealisedConditions (hindsight/realised.1)',
    }),
    author: 'system:hindsight',
    knownAtUtc: T(22, 17, 5),
    ...p,
  };
}

export function miRecord(p: Partial<RegimeRecord> = {}): RegimeRecord {
  return {
    id: 9,
    consumerKey: 'signal.archetype-gate',
    consumerKind: 'Strategy',
    strategyId: 42,
    mlModelId: null,
    tradeSignalId: 3301,
    tradingAccountId: 7,
    opportunityId: 'sig:3301',
    mode: 'Live',
    symbol: 'EURUSD',
    timeframe: 'H1',
    atUtc: T(22, 14),
    classifiedAtUtc: T(22, 13, 55),
    regime: 'Trending',
    confidence: 0.72,
    uncertainty: 0.28,
    stalenessSeconds: 300,
    isStale: false,
    classifier: 'Configurable',
    classifierVersion: MI_V2,
    snapshotId: 7781,
    classificationKey: 'EURUSD|H1|7781',
    inputsJson: INPUTS,
    dimensionsJson: DIMENSIONS,
    effect: 'allowed: trend archetype compatible with Trending',
    knownAtUtc: T(22, 14, 1),
    interpretations: [
      miInterpretation(),
      miInterpretation({
        id: 502,
        method: 'Reclassified',
        regime: 'Trending',
        confidence: 0.69,
        classifierVersion: MI_V1,
        agreesWithRecord: true,
        windowFromUtc: null,
        windowToUtc: null,
        detailsJson: JSON.stringify({
          bars: 120,
          lookback: 100,
          note: 'previous version on the same inputs',
        }),
        author: 'system:reclassify',
        knownAtUtc: T(22, 18),
      }),
      miInterpretation({
        id: 503,
        method: 'Operator',
        regime: 'Ranging',
        confidence: null,
        classifierVersion: 'operator',
        agreesWithRecord: false,
        windowFromUtc: null,
        windowToUtc: null,
        detailsJson: JSON.stringify({ note: 'Chop after the ECB headline; not a trend.' }),
        author: 'person:analyst@example.com',
        knownAtUtc: T(22, 18, 30),
      }),
    ],
    strategyName: 'EURUSD breakout',
    strategyNameState: 'named',
    ...p,
  };
}

/** A record with no classification (null regime). */
export const miRecordNull = () =>
  miRecord({
    id: 10,
    regime: null,
    confidence: null,
    uncertainty: null,
    classifiedAtUtc: null,
    stalenessSeconds: null,
    consumerKey: 'strategy.evaluation-regime',
    effect: 'evaluated without a regime',
    atUtc: T(22, 13),
    interpretations: [],
    dimensionsJson: JSON.stringify({
      direction: {
        unknown: true,
        reason: 'no classification was available at the decision',
        source: 'capture',
      },
      volatility: {
        unknown: true,
        reason: 'no classification was available at the decision',
        source: 'capture',
      },
    }),
  });

/** A stale, Shadow-mode model record. */
export const miRecordStale = () =>
  miRecord({
    id: 11,
    consumerKey: 'model.regime-routing',
    consumerKind: 'Model',
    strategyId: null,
    mlModelId: 88,
    strategyNameState: null,
    strategyName: null,
    tradeSignalId: null,
    tradingAccountId: null,
    opportunityId: null,
    mode: 'Shadow',
    regime: 'HighVolatility',
    confidence: 0.55,
    uncertainty: 0.45,
    stalenessSeconds: 7800,
    isStale: true,
    atUtc: T(22, 12),
    interpretations: [
      miInterpretation({ id: 504, recordId: 11, regime: 'HighVolatility', agreesWithRecord: true }),
    ],
  });

export const miRecords = () => [miRecord(), miRecordNull(), miRecordStale()];

// ── versions ──

export function miVersion(p: Partial<RegimeVersionSummary> = {}): RegimeVersionSummary {
  return {
    classifierVersion: MI_V2,
    classifier: 'Configurable',
    firstSeenUtc: T(10, 0),
    lastSeenUtc: T(22, 14),
    previousVersion: MI_V1,
    classifications: 60,
    scorable: 50,
    errors: 6,
    errorRate: 0.12,
    meanErrorMeasure: 0.184,
    confusion: {
      'Trending->Trending': 20,
      'Trending->Ranging': 4,
      'Ranging->Ranging': 18,
      'Ranging->Trending': 2,
      'HighVolatility->HighVolatility': 6,
    },
    ...p,
  };
}

export const miVersions = (): RegimeVersionSummary[] => [
  miVersion({
    classifierVersion: MI_V1,
    firstSeenUtc: T(1, 0),
    lastSeenUtc: T(10, 0),
    previousVersion: null,
    classifications: 80,
    scorable: 70,
    errors: 14,
    errorRate: 0.2,
    meanErrorMeasure: 0.241,
    confusion: {
      'Trending->Trending': 30,
      'Trending->Ranging': 10,
      'Ranging->Ranging': 26,
      'Ranging->Trending': 4,
    },
  }),
  miVersion(),
  miVersion({
    classifierVersion: 'unversioned',
    classifier: 'Unversioned',
    firstSeenUtc: null,
    lastSeenUtc: null,
    previousVersion: null,
    classifications: 3,
    scorable: 0,
    errors: 0,
    errorRate: null,
    meanErrorMeasure: null,
    confusion: {},
  }),
];

// ── detector errors (right / wrong / unscorable) ──

export function miDetectorError(p: Partial<RegimeDetectorError> = {}): RegimeDetectorError {
  return {
    id: 71,
    classifierVersion: MI_V2,
    classificationKey: 'EURUSD|H1|7781',
    symbol: 'EURUSD',
    timeframe: 'H1',
    windowFromUtc: T(22, 14),
    windowToUtc: T(22, 17),
    predicted: 'Trending',
    predictedConfidence: 0.72,
    realised: 'Ranging',
    isError: true,
    errorMeasure: 0.518,
    conditions: {
      predicted: { regime: 'Trending', confidence: 0.72, atr: 0.00082 },
      realised: {
        regime: 'Ranging',
        efficiencyRatio: 0.18,
        volatilityRatio: 0.92,
        bearishShare: 0.33,
        bars: 3,
      },
      horizonBars: 3,
    },
    recordCount: 4,
    knownAtUtc: T(22, 17, 5),
    ...p,
  };
}

export const miDetectorErrors = (): RegimeDetectorError[] => [
  miDetectorError(),
  miDetectorError({
    id: 72,
    windowFromUtc: T(22, 11),
    windowToUtc: T(22, 14),
    realised: 'Trending',
    isError: false,
    errorMeasure: 0.078,
    recordCount: 2,
  }),
  miDetectorError({
    id: 73,
    windowFromUtc: T(22, 8),
    windowToUtc: T(22, 11),
    realised: null,
    isError: false,
    errorMeasure: null,
    conditions: {
      predicted: { regime: 'Trending', confidence: 0.6 },
      unscorableReason: 'fewer than 3 bars in the horizon',
      horizonBars: 3,
    },
    recordCount: 1,
  }),
];

// ── decline flags (all five diagnoses; one with a version change) ──

export function miDecline(p: Partial<RegimeDeclineFlag> = {}): RegimeDeclineFlag {
  return {
    id: 3,
    strategyId: 42,
    baselineFromUtc: '2026-08-24T00:00:00Z',
    declineFromUtc: '2026-11-22T00:00:00Z',
    declineToUtc: T(22, 0),
    diagnosis: 'DetectorError',
    coincidesWithVersionChange: true,
    versionBefore: MI_V1,
    versionAfter: MI_V2,
    versionChangedAtUtc: T(10, 0),
    baselineMeanR: 0.41,
    declineMeanR: 0.05,
    baselineErrorRate: 0.18,
    declineErrorRate: 0.42,
    evidence: {
      attribution: {
        diagnosis: 'DetectorError',
        reason:
          'The detector’s error rate rose by 24 pp while correctly-labelled trades held their mean R.',
        baselineTrades: 64,
        declineTrades: 31,
        baselineMeanR: 0.41,
        declineMeanR: 0.05,
        baselineScorable: 58,
        declineScorable: 26,
        baselineErrorRate: 0.18,
        declineErrorRate: 0.42,
        baselineCorrect: 48,
        declineCorrect: 15,
        baselineCorrectMeanR: 0.46,
        declineCorrectMeanR: 0.44,
        declineWrongMeanR: -0.48,
      },
      thresholds: { materialDeclineR: 0.25, materialErrorRateRise: 0.15, minTradesPerSide: 10 },
      windows: {
        baselineFrom: '2026-08-24T00:00:00Z',
        declineFrom: '2026-11-22T00:00:00Z',
        declineTo: T(22, 0),
      },
      unlabelledTrades: 2,
      unscorableTrades: 5,
      rUnit: 'gross price move in multiples of the initial stop distance (no costs)',
      dataLimits: MI_LIMITS,
    },
    knownAtUtc: T(22, 0, 5),
    strategyName: 'EURUSD breakout',
    strategySymbol: 'EURUSD',
    strategyNameState: 'named',
    asOfUtc: null,
    ...p,
  };
}

export const miDeclines = (): RegimeDeclineFlag[] => [
  miDecline(),
  miDecline({
    id: 4,
    strategyId: 43,
    strategyName: null,
    strategySymbol: null,
    strategyNameState: 'withheld',
    diagnosis: 'StrategyFailure',
    coincidesWithVersionChange: false,
    versionBefore: null,
    versionAfter: null,
    versionChangedAtUtc: null,
  }),
  miDecline({
    id: 5,
    strategyId: 44,
    strategyName: 'GBPUSD mean reversion',
    strategySymbol: 'GBPUSD',
    diagnosis: 'Both',
    coincidesWithVersionChange: false,
    versionBefore: null,
    versionAfter: null,
    versionChangedAtUtc: null,
  }),
  miDecline({
    id: 6,
    strategyId: 45,
    strategyName: null,
    strategySymbol: null,
    strategyNameState: 'notFound',
    diagnosis: 'Indeterminate',
    coincidesWithVersionChange: false,
    versionBefore: null,
    versionAfter: null,
    versionChangedAtUtc: null,
    baselineErrorRate: null,
    declineErrorRate: null,
  }),
  miDecline({
    id: 7,
    strategyId: 46,
    strategyName: 'USDJPY trend',
    strategySymbol: 'USDJPY',
    diagnosis: 'NoDecline',
    coincidesWithVersionChange: false,
    versionBefore: null,
    versionAfter: null,
    versionChangedAtUtc: null,
  }),
];

// ── comparisons ──

export function miComparisonResult(
  p: Partial<RegimeComparisonResult> = {},
): RegimeComparisonResult {
  return {
    verdict: 'AwareBetter',
    verdictReason:
      'Aware after switching beats blind by 412.50 USD; the interval excludes zero and no episode carries it.',
    blindNet: 1820.4,
    awareNet: 2302.9,
    switchingCost: 70,
    awareNetAfterSwitching: 2232.9,
    difference: 412.5,
    switches: 14,
    forcedExits: 3,
    forcedExitsUnmodelled: 1,
    opportunities: 220,
    comparable: 204,
    blindTaken: 180,
    awareTaken: 151,
    gatedOut: 29,
    labelSources: {
      recorded: 160,
      'recorded-classification': 30,
      'point-in-time:Configurable/3#a1b2c3d4': 14,
    },
    episodes: [
      {
        key: 'EURUSD|H1|1',
        symbol: 'EURUSD',
        timeframe: 'H1',
        regime: 'Trending',
        fromUtc: T(1),
        toUtc: T(5),
        opportunities: 40,
        pnlDifference: 180,
        switchingCost: 10,
        difference: 170,
      },
      {
        key: 'EURUSD|H1|2',
        symbol: 'EURUSD',
        timeframe: 'H1',
        regime: 'Ranging',
        fromUtc: T(5),
        toUtc: T(9),
        opportunities: 38,
        pnlDifference: 160,
        switchingCost: 15,
        difference: 145,
      },
      {
        key: 'EURUSD|H1|3',
        symbol: 'EURUSD',
        timeframe: 'H1',
        regime: 'HighVolatility',
        fromUtc: T(9),
        toUtc: T(12),
        opportunities: 22,
        pnlDifference: -40,
        switchingCost: 5,
        difference: -45,
      },
      {
        key: 'EURUSD|H1|4',
        symbol: 'EURUSD',
        timeframe: 'H1',
        regime: null,
        fromUtc: T(12),
        toUtc: null,
        opportunities: 12,
        pnlDifference: 150,
        switchingCost: 7.5,
        difference: 142.5,
      },
    ],
    topEpisodeShare: 0.41,
    leaveOneOut: { min: 242.5, max: 457.5, signFlips: 0, flippingEpisode: null },
    episodeInterval: {
      method: 'percentile-bootstrap over episodes',
      level: 0.95,
      n: 4,
      estimate: 103.1,
      low: 21.4,
      high: 188.0,
      includesZero: false,
      note: 'covers only episodes where the policies differ',
    },
    delaySensitivity: [
      {
        delayBars: 0,
        awareNet: 2302.9,
        switchingCost: 70,
        awareNetAfterSwitching: 2232.9,
        difference: 412.5,
        switches: 14,
        taken: 151,
      },
      {
        delayBars: 1,
        awareNet: 2210,
        switchingCost: 70,
        awareNetAfterSwitching: 2140,
        difference: 319.6,
        switches: 14,
        taken: 149,
      },
      {
        delayBars: 2,
        awareNet: 2101,
        switchingCost: 65,
        awareNetAfterSwitching: 2036,
        difference: 215.6,
        switches: 13,
        taken: 150,
      },
      {
        delayBars: 3,
        awareNet: 1990,
        switchingCost: 65,
        awareNetAfterSwitching: 1925,
        difference: 104.6,
        switches: 13,
        taken: 152,
      },
    ],
    reversals: {
      switches: 14,
      rapidReversals: 3,
      shareOfSwitches: 0.214,
      opportunitiesInReversalWindows: 9,
      differenceInReversalWindows: -22.4,
    },
    disclosures: [
      'Forced exits are hypothetical: the replay closes at the last mark before the switch.',
      '14 opportunities were labelled by point-in-time reclassification, not by what the strategy saw.',
    ],
    blindPolicyHash: 'sha256:1f3e9a77c0d4b25e8a61',
    awarePolicyHash: 'sha256:7c2d1b9e4f0a33c1d8e2',
    inputsDigest: 'sha256:a0b1c2d3e4f5a6b7c8d9',
    reconciled: true,
    frozenTerms: {
      startStateDigest: 'sha256:5e5e5e5e5e5e5e5e',
      atUtc: T(1, 0),
      currency: 'USD',
      balance: 25000,
      informationCutoffUtc: T(1, 0),
      costModelKey: 'accounts:7',
      costModelIsAccounts: true,
      problems: [],
    },
    frozenTermsDigest: 'sha256:9a9a9a9a9a9a9a9a',
    blindFills: { recorded: 180, hypothetical: 0 },
    awareFills: { recorded: 148, hypothetical: 3 },
    fillRule: 'pi-fill-origin/1: a fill is recorded when the record holds it at this size',
    ...p,
  };
}

export function miComparison(p: Partial<RegimeComparison> = {}): RegimeComparison {
  return {
    id: 4,
    tradingAccountId: 7,
    strategyId: 42,
    windowFromUtc: T(1, 0),
    windowToUtc: T(21, 0),
    status: 'Completed',
    verdict: 'AwareBetter',
    awareNet: 2302.9,
    blindNet: 1820.4,
    switchingCost: 70,
    switches: 14,
    episodes: 4,
    policy: {
      tradingAccountId: 7,
      strategyId: 42,
      fromUtc: T(1, 0),
      toUtc: T(21, 0),
      allowed: { s42: ['Trending', 'Breakout'] },
      recognitionDelayBars: 0,
      mode: 'EntryGate',
      unknownAllows: false,
    },
    policyHash: 'sha256:7c2d1b9e4f0a33c1d8e2',
    inputsDigest: 'sha256:a0b1c2d3e4f5a6b7c8d9',
    result: {
      engine: 'smx-regime-compare/1',
      frozenPolicy: {
        allowed: { s42: ['Trending', 'Breakout'] },
        recognitionDelayBars: 0,
        mode: 'EntryGate',
        unknownAllows: false,
      },
      result: miComparisonResult(),
    },
    error: null,
    requestedBy: 'person:analyst@example.com',
    requestedAtUtc: T(21, 9),
    completedAtUtc: T(21, 9, 4),
    knownAtUtc: T(21, 9, 4),
    portfolioBacktestRunId: null,
    currency: 'USD',
    startedAtUtc: T(21, 9, 1),
    strategyName: 'EURUSD breakout',
    strategySymbol: 'EURUSD',
    strategyNameState: 'named',
    members: [
      { key: 's42', strategyId: 42, name: 'EURUSD breakout', symbol: 'EURUSD', state: 'named' },
    ],
    asOfUtc: null,
    ...p,
  };
}

/** A list row: `result` and `members` are always null in the list. */
export const miComparisonRow = (p: Partial<RegimeComparison> = {}) =>
  miComparison({ result: null, members: null, ...p });

export const miComparisonQueued = () =>
  miComparisonRow({
    id: 5,
    status: 'Queued',
    verdict: null,
    awareNet: null,
    blindNet: null,
    switchingCost: null,
    switches: null,
    episodes: null,
    completedAtUtc: null,
    startedAtUtc: null,
    currency: null,
    requestedAtUtc: T(22, 14),
  });
export const miComparisonRunning = () =>
  miComparisonRow({
    id: 6,
    status: 'Running',
    verdict: null,
    awareNet: null,
    blindNet: null,
    switchingCost: null,
    switches: null,
    episodes: null,
    completedAtUtc: null,
    currency: null,
  });
export const miComparisonFailed = () =>
  miComparisonRow({
    id: 8,
    tradingAccountId: null,
    portfolioBacktestRunId: 31,
    currency: null,
    policy: {
      portfolioBacktestRunId: 31,
      fromUtc: T(1, 0),
      toUtc: T(21, 0),
      mode: 'GateAndFlatten',
    },
    status: 'Failed',
    verdict: null,
    awareNet: null,
    blindNet: null,
    switchingCost: null,
    switches: null,
    episodes: null,
    error: 'Portfolio backtest run 31 stored no opportunities in the window.',
  });

/** Completed with NO interval (Insufficient). */
export const miComparisonNoInterval = () =>
  miComparison({
    id: 9,
    verdict: 'Insufficient',
    result: {
      engine: 'smx-regime-compare/1',
      result: miComparisonResult({
        verdict: 'Insufficient',
        verdictReason: 'Only 12 comparable opportunities (the bar is 30).',
        episodeInterval: null,
        comparable: 12,
      }),
    },
  });

/** Completed, EpisodeDependent (one episode flips the sign). */
export const miComparisonEpisodeDependent = () =>
  miComparison({
    id: 10,
    verdict: 'EpisodeDependent',
    result: {
      engine: 'smx-regime-compare/1',
      result: miComparisonResult({
        verdict: 'EpisodeDependent',
        verdictReason: 'Leaving EURUSD|H1|1 out flips the sign.',
        topEpisodeShare: 0.72,
        leaveOneOut: { min: -60, max: 300, signFlips: 1, flippingEpisode: 'EURUSD|H1|1' },
      }),
    },
  });

export const miComparisons = () => [
  miComparisonQueued(),
  miComparisonRunning(),
  miComparisonRow(),
  miComparisonFailed(),
];
