/**
 * Strategy discovery fixtures: one coherent EURUSD H1 range-breakout campaign (#7) with its design (#31, parent #30), a
 * catalogue, attempts (rejected ones included), families, shortlist, report and forecast. Shared by the unit/component
 * specs and the e2e mock engine (`e2e/support/sd-engine.ts`). Shapes follow `types/sd.types.ts`.
 */
import type {
  CampaignReport,
  CampaignShortlist,
  CampaignView,
  ComputeAllowance,
  DiscoveryAttemptDto,
  DiscoveryFamilyDetail,
  DiscoveryFamilyDto,
  DiscoveryHandoffDto,
  DiscoveryRuleDesignDto,
  DiscoverySettings,
  RuleBlock,
  RuleCatalogue,
  RuleConfirmationDto,
  RuleDesign,
  RuleExecution,
  TradeComparison,
} from '../types/sd.types';

export const SD_URL = 'http://test/api/v1/lascodia-trading-engine/strategy-discovery';
export const T0 = '2026-12-22T12:00:00Z';

/** Everything ships off: the production default. */
export function sdSettingsOff(p: Partial<DiscoverySettings> = {}): DiscoverySettings {
  return {
    enabled: false,
    builderEnabled: false,
    searchEnabled: false,
    campaignsEnabled: false,
    confirmationEnabled: false,
    handoffEnabled: false,
    aiAssistedEnabled: false,
    learnedAllocationEnabled: false,
    portfolioCommissioningEnabled: false,
    workerEnabled: false,
    exposureCaptureEnabled: false,
    freshnessEnforcing: false,
    organisationPaused: false,
    updatedAtUtc: null,
    updatedBy: null,
    ...p,
  };
}

/** Switched on for an organisation trying it — exposure capture still off (confirmation refuses). */
export function sdSettingsOn(p: Partial<DiscoverySettings> = {}): DiscoverySettings {
  return sdSettingsOff({
    enabled: true,
    builderEnabled: true,
    searchEnabled: true,
    campaignsEnabled: true,
    confirmationEnabled: true,
    handoffEnabled: true,
    workerEnabled: true,
    exposureCaptureEnabled: false,
    ...p,
  });
}

export function sdAllowance(p: Partial<ComputeAllowance> = {}): ComputeAllowance {
  return {
    usedTodaySeconds: 5400,
    usedMonthSeconds: 72000,
    dailyLimitSeconds: 14400,
    monthlyLimitSeconds: 144000,
    activeCampaigns: 1,
    maxActiveCampaigns: 1,
    evidenceRefreshReservedSlots: 1,
    asOfUtc: T0,
    ...p,
  };
}

function block(p: Partial<RuleBlock> & Pick<RuleBlock, 'id' | 'kind' | 'catalogueKey'>): RuleBlock {
  return {
    timeframe: 'H1',
    parameters: [],
    inputs: [],
    availability: 'AtBarClose',
    history: { timeframe: 'H1', bars: 24, reason: 'session range' },
    execution: null,
    ...p,
  };
}

export function sdDesign(p: Partial<RuleDesign> = {}): RuleDesign {
  return {
    schema: 'sd-rule/1',
    symbol: 'EURUSD',
    chartTimeframe: 'H1',
    side: 'Both',
    blocks: [
      block({
        id: 'context.session',
        kind: 'Context',
        catalogueKey: 'context.session@1',
        availability: 'BeforeSessionStart',
      }),
      block({
        id: 'setup.range',
        kind: 'Setup',
        catalogueKey: 'setup.session-range@1',
        parameters: [
          {
            id: 'setup.range.length',
            kind: 'Bars',
            unit: 'Bars',
            range: { min: 10, max: 40, step: 5, default: 20 },
            value: null,
            searchable: true,
          },
        ],
      }),
      block({
        id: 'entry.trigger',
        kind: 'Trigger',
        catalogueKey: 'trigger.range-break@1',
        inputs: ['setup.range'],
      }),
      block({
        id: 'entry.order',
        kind: 'Order',
        catalogueKey: 'order.market-next-open@1',
        availability: 'NextBarOpen',
        execution: {
          levelExcludesCurrentBar: true,
          earliestFill: 'next-bar-open',
          ambiguousBarStopWins: true,
          expiryBars: null,
          requiresTickSizeRounding: true,
        },
      }),
      block({
        id: 'risk.stop',
        kind: 'Invalidation',
        catalogueKey: 'invalidation.protective-stop@1',
        parameters: [
          {
            id: 'risk.stop.atr',
            kind: 'PriceDistance',
            unit: 'AtrMultiple',
            range: { min: 0.5, max: 3, step: 0.5, default: 1.5 },
            value: null,
            searchable: true,
          },
        ],
      }),
      block({
        id: 'exit.target',
        kind: 'Exit',
        catalogueKey: 'exit.fixed-target@1',
        parameters: [
          {
            id: 'exit.target.r',
            kind: 'RMultiple',
            unit: 'R',
            range: { min: 1, max: 3, step: 0.5, default: 2 },
            value: 2.5,
            searchable: true,
          },
        ],
      }),
      block({
        id: 'time.max',
        kind: 'TimeLimit',
        catalogueKey: 'timelimit.max-bars@1',
        parameters: [
          {
            id: 'time.max.bars',
            kind: 'Bars',
            unit: 'Bars',
            range: { min: 4, max: 24, step: 4, default: 12 },
            value: null,
            searchable: true,
          },
        ],
      }),
      block({
        id: 'size',
        kind: 'Sizing',
        catalogueKey: 'sizing.fixed-research-risk@1',
        parameters: [
          {
            id: 'size.risk',
            kind: 'Ratio',
            unit: 'Percent',
            range: { min: 0.5, max: 0.5, step: 0.1, default: 0.5 },
            value: null,
            searchable: false,
          },
        ],
      }),
    ],
    locks: { locks: [{ blockId: 'entry.trigger', kind: 'Dependency' }] },
    holes: [],
    templateKey: 'range-breakout@1',
    ...p,
  };
}

export const SD_SOURCE = [
  '//@version=6',
  '// sd-emit/1 · design 9f2c… · sd-catalogue/1',
  'strategy("SD design 31", overlay = true, process_orders_on_close = false, calc_on_every_tick = false)',
  'sd_setup_range_length = input.int(20, "setup.range.length", minval = 10, maxval = 40, step = 5, group = "setup.range")',
  'rangeHigh = ta.highest(high, sd_setup_range_length)[1]',
  'if close > rangeHigh',
  '    strategy.entry("long", strategy.long)',
].join('\n');

export function sdExecution(p: Partial<RuleExecution> = {}): RuleExecution {
  return {
    designId: 31,
    sourceHash: 'a1b2c3d4e5f6a1b2c3d4e5f6',
    costModelKey: 'cost:EURUSD:v4',
    signals: [
      {
        barTimeUtc: '2026-03-02T08:00:00Z',
        signalId: 'long',
        direction: 'Long',
        blockId: 'entry.trigger',
      },
    ],
    fills: [
      {
        timeUtc: '2026-03-02T09:00:00Z',
        orderId: 'o1',
        signalId: 'long',
        price: 1.0842,
        lots: 0.1,
        kind: 'entry',
      },
      {
        timeUtc: '2026-03-02T15:00:00Z',
        orderId: 'o2',
        signalId: 'long',
        price: 1.0871,
        lots: 0.1,
        kind: 'exit',
      },
    ],
    metricsJson: JSON.stringify({ trades: 118, netReturnAfterCosts: 4.2, maxDrawdownPct: 6.1 }),
    computeSeconds: 12.5,
    dataHash: 'd4t4h4sh0000aaaa',
    engineVersion: 'engine 2026.12.22',
    window: {
      fromUtc: '2024-01-01T00:00:00Z',
      toUtc: '2025-12-31T23:00:00Z',
      purpose: 'Development',
      foldIndex: null,
    },
    ...p,
  };
}

export function sdDesignDto(p: Partial<DiscoveryRuleDesignDto> = {}): DiscoveryRuleDesignDto {
  return {
    designId: 31,
    campaignId: 7,
    parentDesignId: 30,
    design: sdDesign(),
    designHash: '9f2c00aa11bb22cc33dd44ee55ff6677',
    treeHash: '7ee00aa11bb22cc33dd44ee55ff66778',
    emittedSource: SD_SOURCE,
    sourceHash: 'a1b2c3d4e5f6a1b2c3d4e5f6',
    effectiveInputsJson: JSON.stringify({ 'setup.range.length': 20, 'exit.target.r': 2.5 }),
    configurationHash: 'c0nf1g00aa11bb22cc33',
    emitterVersion: 'sd-emit/1',
    catalogueVersion: 'sd-catalogue/1',
    compilerVersion: 'pine-compiler 6.4',
    languageVersion: 'v6',
    lockFingerprints: [],
    status: 'Compiled',
    problems: [],
    importedFromSourceHash: null,
    sourceOnlyNodes: [],
    createdByActor: 'analyst@lascodia',
    createdAtUtc: T0,
    lockVerdicts: [
      { blockId: 'entry.trigger', verdict: 'Held', changedSymbols: [], splitProposal: null },
    ],
    blockSpans: {
      'setup.range': { startLine: 4, endLine: 5 },
      'entry.trigger': { startLine: 6, endLine: 7 },
    },
    unavailable: null,
    estimatedCombinations: null,
    lastEvaluation: sdExecution(),
    ...p,
  };
}

export function sdCatalogue(): RuleCatalogue {
  const def = (
    key: string,
    kind: string,
    title: string,
    extra: Partial<RuleCatalogue['blocks'][number]> = {},
  ) => ({
    key,
    version: 1,
    kind,
    title,
    plainLanguage: `${title}.`,
    parameters: [],
    consumes: [],
    produces: 'Boolean',
    availability: 'AtBarClose',
    defaultExecution: null,
    incompatibleWith: [],
    incompatibilityReasons: {},
    ...extra,
  });
  return {
    version: 'sd-catalogue/1',
    blocks: [
      def('context.session', 'Context', 'Session window'),
      def('setup.session-range', 'Setup', 'Range fixed before the session'),
      def('trigger.range-break', 'Trigger', 'Completed close outside the range'),
      def('order.market-next-open', 'Order', 'Market order at the next open'),
      def('invalidation.protective-stop', 'Invalidation', 'Protective stop'),
      def('exit.fixed-target', 'Exit', 'Fixed target in R'),
      def('exit.time', 'Exit', 'Exit after a time', {
        parameters: [
          {
            name: 'bars',
            kind: 'Bars',
            unit: 'Bars',
            range: { min: 2, max: 24, step: 2, default: 8 },
            searchable: true,
          },
        ],
      }),
      def('exit.trailing', 'Exit', 'Trailing stop', {
        incompatibleWith: ['timelimit.max-bars@1'],
        incompatibilityReasons: {
          'timelimit.max-bars@1':
            'A trailing exit cannot share the bar-count time limit (both close on the same bar).',
        },
      }),
      def('timelimit.max-bars', 'TimeLimit', 'At most N bars'),
      def('sizing.fixed-research-risk', 'Sizing', 'Fixed research risk'),
    ],
  };
}

export function sdCampaign(p: Partial<CampaignView> = {}): CampaignView {
  return {
    campaignId: 7,
    startingPoint: 'Template',
    stage: 'Developing',
    status: 'Active',
    outcome: 'None',
    question: {
      questionId: 41,
      title: 'Does a London range breakout survive costs on EURUSD H1?',
      decision: 'whether to hand off a breakout rule',
      familyKey: 'family:eurusd-h1-breakout',
    },
    design: {
      designRecordId: 12,
      hash: 'des1gn00aa11bb22',
      primaryComparison: 'net return after costs vs the matched random baseline',
      usefulEffect: '≥ 2 % a year after costs',
      searchAllowance: '240 attempts',
      stoppingRule: 'stop when no family beats the baseline after 120 attempts',
    },
    budget: {
      mandateId: 5,
      computeSecondsRemaining: 9000,
      llmTokensRemaining: 0,
      trialsRemaining: 180,
      exposureBucketsRemaining: 4,
    },
    stop: null,
    space: {
      hash: 'spac3h4sh00aa11bb22cc',
      space: {
        schema: 'sd-space/1',
        symbol: 'EURUSD',
        chartTimeframe: 'H1',
        extraTimeframes: ['H4'],
        side: 'Both',
        templateKey: 'range-breakout@1',
        parentStrategyId: null,
        parentDesignId: 30,
        locks: { locks: [{ blockId: 'entry.trigger', kind: 'Dependency' }] },
        allowed: { Exit: ['exit.time@1', 'exit.fixed-target@1'] },
        methods: [
          'BaselineParent',
          'BaselineSimpleRule',
          'BaselineMatchedRandom',
          'RandomStructure',
          'Evolutionary',
        ],
        caps: {
          maxAttempts: 240,
          maxPerFamily: 60,
          maxFamilies: 4,
          maxChallenges: 8,
          maxFinalists: 1,
          maxComputeSeconds: 14400,
          maxElapsedHours: 12,
          controlShare: 0.15,
          unrelatedShare: 0.1,
        },
        folds: { scheme: 'time-ordered', count: 5, embargoPct: 10 },
        seedAlgorithm: 'splitmix64',
        seedRoot: 'sha256(designSpaceHash)',
      },
    },
    selection: {
      hash: 'sel3ct00aa11bb22',
      json: JSON.stringify({
        schema: 'sd-select/1',
        constraints: [{ key: 'minTrades', op: '>=', value: 100 }],
        objectives: ['netReturnAfterCosts:max', 'drawdown:min'],
      }),
    },
    progress: {
      attempts: 60,
      evaluated: 44,
      rejected: 22,
      families: 3,
      computeSeconds: 3600,
      generation: 4,
      nextTest: 'challenge family 2 with a cost stress',
    },
    handedOffStrategyId: null,
    outcomeReason: null,
    reopenObservation: null,
    createdAtUtc: '2026-12-22T06:00:00Z',
    updatedAtUtc: '2026-12-22T11:50:00Z',
    parentStrategyId: null,
    forkedFromCampaignId: null,
    portfolioCommissionId: null,
    lineageRootStrategyId: null,
    programmeId: 3,
    ...p,
  };
}

export function sdAttempt(p: Partial<DiscoveryAttemptDto> = {}): DiscoveryAttemptDto {
  return {
    id: 101,
    campaignId: 7,
    designId: 31,
    method: 'Evolutionary',
    generation: 2,
    seed: 42,
    parentAttemptIds: [100],
    familyId: 2,
    exactKey: 'exactk3y00aa11bb22',
    treeKey: 'tr33k3y00aa11',
    behaviourKey: 'b3h4v00aa',
    stage: 'Developing',
    outcome: 'Evaluated',
    rejectionCode: null,
    rejectionDetail: null,
    developmentMetrics: { trades: 118, netReturnAfterCosts: 4.2 },
    computeSeconds: 12.5,
    llmTokens: 0,
    strategyTrialId: null,
    screeningTrialRecorded: true,
    exposureProducerKey: null,
    recordedAtUtc: '2026-12-22T10:00:00Z',
    ...p,
  };
}

export const sdRejectedAttempt = () =>
  sdAttempt({
    id: 102,
    designId: null,
    familyId: null,
    method: 'RandomStructure',
    outcome: 'RefusedTiming',
    rejectionCode: 'SD2001',
    rejectionDetail: 'A forming daily bar supplied its final close to an hourly decision.',
    developmentMetrics: null,
    parentAttemptIds: [],
  });

export function sdFamily(p: Partial<DiscoveryFamilyDto> = {}): DiscoveryFamilyDto {
  return {
    id: 2,
    campaignId: 7,
    representativeAttemptId: 101,
    memberCount: 18,
    trialCount: 18,
    closestExistingStrategyId: 1209,
    closestSimilarity: 0.62,
    mechanismLabel: 'London breakout, time exit',
    status: 'Shortlisted',
    createdAtUtc: '2026-12-22T08:00:00Z',
    updatedAtUtc: '2026-12-22T11:00:00Z',
    representativeDesignId: 31,
    parentFamilyIds: [1],
    ...p,
  };
}

export const sdFamilies = (): DiscoveryFamilyDto[] => [
  sdFamily({
    id: 1,
    mechanismLabel: 'Parent baseline',
    status: 'Open',
    parentFamilyIds: [],
    representativeAttemptId: 100,
    representativeDesignId: 30,
    closestExistingStrategyId: null,
    closestSimilarity: null,
  }),
  sdFamily(),
  sdFamily({
    id: 3,
    mechanismLabel: 'Reversal after compression',
    status: 'Rejected',
    parentFamilyIds: [1],
    memberCount: 9,
    trialCount: 9,
  }),
];

export function sdFamilyDetail(): DiscoveryFamilyDetail {
  return {
    family: sdFamily(),
    members: [sdAttempt()],
    parents: [
      sdAttempt({
        id: 100,
        designId: 30,
        familyId: 1,
        method: 'BaselineParent',
        parentAttemptIds: [],
      }),
    ],
    closestExistingStrategyName: 'EURUSD London Breakout',
  };
}

export function sdComparison(p: Partial<TradeComparison> = {}): TradeComparison {
  return {
    designId: 31,
    otherDesignId: 30,
    identity: {
      signalsIdentical: true,
      fillsIdentical: false,
      firstSignalDivergenceUtc: null,
      firstFillDivergenceUtc: '2026-03-04T09:00:00Z',
      fillDivergenceCause: 'entry blocked: position still open (pyramiding 0) after longer exit',
    },
    firstChangedDecision: '2026-03-04 09:00 UTC: second entry not filled',
    sideBySideJson: JSON.stringify([
      {
        left: {
          entryUtc: '2026-03-02T09:00:00Z',
          exitUtc: '2026-03-02T15:00:00Z',
          direction: 'Long',
          entryPrice: 1.0842,
          exitPrice: 1.0871,
          lots: 0.1,
          netResult: 27.5,
        },
        right: {
          entryUtc: '2026-03-02T09:00:00Z',
          exitUtc: '2026-03-02T12:00:00Z',
          direction: 'Long',
          entryPrice: 1.0842,
          exitPrice: 1.0855,
          lots: 0.1,
          netResult: 11.2,
        },
      },
      {
        left: null,
        right: {
          entryUtc: '2026-03-04T09:00:00Z',
          exitUtc: '2026-03-04T11:00:00Z',
          direction: 'Short',
          entryPrice: 1.0901,
          exitPrice: 1.0912,
          lots: 0.1,
          netResult: -12.4,
        },
        firstDifference: true,
      },
    ]),
    currency: 'USD',
    ...p,
  };
}

export function sdShortlist(): CampaignShortlist {
  return {
    ruleHash: 'sel3ct00aa11bb22',
    rule: {
      schema: 'sd-select/1',
      constraints: [{ key: 'minTrades', op: '>=', value: 100 }],
      objectives: ['netReturnAfterCosts:max'],
      shortlistMethod: 'pareto',
      maxShortlist: 8,
      finalistOrder: ['netReturnAfterCosts'],
      tieBreak: 'attemptKey',
    },
    entries: [
      {
        id: 1,
        familyId: 2,
        attemptId: 101,
        constraints: [{ key: 'minTrades', op: '>=', value: 100, actual: 118, passed: true }],
        objectives: { netReturnAfterCosts: 4.2 },
        paretoRank: 1,
        ruleRank: 1,
        challenge: { attemptId: 101, survived: true, failedCheck: null, resultJson: '{}' },
        frozen: true,
      },
    ],
    finalistAttemptId: 101,
    constraintFailures: [],
  };
}

export function sdReport(p: Partial<CampaignReport> = {}): CampaignReport {
  return {
    campaignId: 7,
    asOfUtc: T0,
    recommendedAction: 'HandOff',
    recommendation:
      'The time-exit family beats the matched random baseline after costs on every development fold.',
    strongestCounterargument:
      'Most of the gain comes from 2024; 2025 alone is inside the noise band.',
    effectAfterCosts: {
      metric: 'net return after costs',
      unit: '% a year',
      value: 2.8,
      against: 'the matched random baseline',
      low: 0.4,
      high: 5.1,
      intervalMethod: '90 % block bootstrap',
      costModelKey: 'cost:EURUSD:v4',
    },
    uncertainty: ['Only 118 trades on the development folds.'],
    whatWouldChange: ['A cost stress of 1.5× spread removing the effect.'],
    finalistAttemptId: 101,
    finalistDesignId: 31,
    parentDesignId: 30,
    familyTrialCount: 60,
    confirmationId: null,
    handoffId: null,
    portfolio: null,
    failedChecks: [
      {
        attemptId: 205,
        familyId: 3,
        check: 'cost-margin',
        detail: 'Gain disappears at 1.2× spread.',
      },
    ],
    series: [
      {
        name: 'Finalist net return',
        unit: '%',
        points: [
          { atUtc: '2025-01-01T00:00:00Z', value: 0 },
          { atUtc: '2025-06-01T00:00:00Z', value: 1.9 },
        ],
      },
    ],
    studyIds: [],
    findingIds: [101],
    forecast: {
      strategyId: 1300,
      registeredAtUtc: '2026-12-01T00:00:00Z',
      horizonUtc: '2026-12-20T00:00:00Z',
      status: 'Matured',
      expected: { metric: 'net return', unit: '%', value: 1.0, low: 0.2, high: 1.8 },
      actual: { metric: 'net return', unit: '%', value: 0.6, low: null, high: null },
      unchangedAlternative: {
        description: 'Keep the portfolio without the candidate',
        expected: { metric: 'net return', unit: '%', value: 0.3, low: -0.4, high: 1.0 },
        actual: { metric: 'net return', unit: '%', value: 0.4, low: null, high: null },
      },
      attribution: [{ cause: 'fill', detail: 'Two entries filled one tick worse than modelled.' }],
      laterEvidence: [
        {
          atUtc: '2026-12-21T00:00:00Z',
          summary: 'Cost model v5 published',
          changedConclusion: false,
        },
      ],
    },
    ...p,
  };
}

export function sdConfirmation(p: Partial<RuleConfirmationDto> = {}): RuleConfirmationDto {
  return {
    id: 9,
    campaignId: 7,
    attemptId: 101,
    designId: 31,
    sourceHash: 'a1b2c3d4e5f6a1b2c3d4e5f6',
    symbol: 'EURUSD',
    timeframe: 'H1',
    familyKey: 'family:eurusd-h1-breakout',
    windowFromUtc: '2026-01-01T00:00:00Z',
    windowToUtc: '2026-06-30T23:00:00Z',
    familyTrialCount: 60,
    deflatedSignificance: 0.97,
    status: 'Confirmed',
    dispositionReason: 'Deflated significance above the design bar.',
    reservedAtUtc: '2026-12-20T00:00:00Z',
    disposedAtUtc: '2026-12-20T01:00:00Z',
    ...p,
  };
}

export function sdHandoff(p: Partial<DiscoveryHandoffDto> = {}): DiscoveryHandoffDto {
  return {
    id: 4,
    campaignId: 7,
    attemptId: 101,
    kind: 'PureRule',
    ruleConfirmationId: 9,
    researchHandoffId: null,
    strategyId: 1300,
    scriptHash: 'a1b2c3d4e5f6a1b2c3d4e5f6',
    status: 'Paper',
    statusReason: null,
    firstPaperAtUtc: '2026-12-20T02:00:00Z',
    firstLiveAtUtc: null,
    createdAtUtc: '2026-12-20T01:05:00Z',
    ...p,
  };
}

/** An RI freshness report for EURUSD H1: 6 months, 1 spent recently. */
export function sdFreshness(nowIso = T0) {
  const month = (m: number) => new Date(Date.UTC(2026, m, 1)).toISOString();
  const bucket = (m: number, state: string, spentAtUtc: string | null = null) => ({
    periodStart: month(m),
    timeframe: 'H1',
    family: 'family:eurusd-h1-breakout',
    state,
    trialCount: 3,
    inheritedTrialCount: 0,
    effectiveTrialCount: 3,
    exposureCount: 1,
    confirmationSpent: state === 'Spent',
    spentBy: state === 'Spent' ? 'confirmation #9' : null,
    spentAtUtc,
    lowerBound: false,
    stored: true,
  });
  return {
    symbol: 'EURUSD',
    timeframe: 'H1',
    family: null,
    fromUtc: month(0),
    toUtc: nowIso,
    state: 'DevelopmentUsed',
    maxEffectiveTrialCount: 3,
    confirmationAllowed: true,
    enforced: true,
    enforceSource: 'policy',
    spentAfterTrials: 100,
    knownHistoryFromUtc: month(0),
    catalogVersion: 1,
    refusal: null,
    buckets: [
      bucket(0, 'Spent', '2026-12-01T00:00:00Z'),
      bucket(1, 'DevelopmentUsed'),
      bucket(2, 'DevelopmentUsed'),
      bucket(3, 'Untouched'),
      bucket(4, 'Untouched'),
      bucket(5, 'Untouched'),
    ],
  };
}
