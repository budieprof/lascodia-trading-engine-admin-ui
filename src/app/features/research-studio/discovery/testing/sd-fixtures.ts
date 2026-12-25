/**
 * Strategy discovery fixtures: one coherent EURUSD H1 range-breakout campaign (#7) with its design (#31, parent #30), a
 * catalogue, attempts (rejected ones included), families, shortlist and report. Shared by the unit/component specs and
 * the e2e mock engine (`e2e/support/sd-engine.ts`). Builders named `sd*` return what the ENGINE SERVES (the `*Wire`
 * types where a DTO carries stored JSON — camelCase with enum names, the engine's one stored-JSON wire since D-41); the view shape a
 * page reads is the matching normaliser applied to it (`sdDesignDto()` = `designOf(sdDesignWire())`, …).
 */
import { attemptOf, designOf } from '../model/sd-wire';
import type {
  CampaignSummary,
  CampaignView,
  ComputeAllowance,
  DiscoveryAttemptDto,
  DiscoveryFamilyDto,
  DiscoveryHandoffDto,
  DiscoveryRuleDesignDto,
  DiscoverySettings,
  DiscoverySwitch,
  RuleBlock,
  RuleCatalogue,
  RuleConfirmationDto,
  RuleDesign,
  RuleExecution,
  SdAttemptWire,
  SdCampaignReportWire,
  SdDesignWire,
  SdFamilyDetailWire,
  SdShortlistWire,
  TradeComparison,
} from '../types/sd.types';

export const SD_URL = 'http://test/api/v1/lascodia-trading-engine/strategy-discovery';
export const T0 = '2026-12-22T12:00:00Z';

const SWITCH_KEYS: DiscoverySwitch[] = [
  'enabled',
  'builderEnabled',
  'searchEnabled',
  'campaignsEnabled',
  'confirmationEnabled',
  'handoffEnabled',
  'aiAssistedEnabled',
  'learnedAllocationEnabled',
  'portfolioCommissioningEnabled',
];
const ORG_DEFAULTS: Record<DiscoverySwitch, boolean> = {
  enabled: false,
  builderEnabled: true,
  searchEnabled: true,
  campaignsEnabled: true,
  confirmationEnabled: true,
  handoffEnabled: true,
  aiAssistedEnabled: false,
  learnedAllocationEnabled: false,
  portfolioCommissioningEnabled: true,
};

/**
 * `SdSettingsDto` as the engine builds it: `org` (the organisation's layered values, defaults as the engine's key
 * families) and `platform` (the options) → the effective map (platform master AND platform capability AND organisation
 * master AND organisation capability AND not paused).
 */
export function sdSettings(
  o: {
    org?: Partial<Record<DiscoverySwitch, boolean>>;
    platform?: Partial<Record<DiscoverySwitch, boolean>>;
    paused?: boolean;
    workerEnabled?: boolean;
    exposureCaptureEnabled?: boolean;
  } = {},
): DiscoverySettings {
  const org = { ...ORG_DEFAULTS, ...o.org };
  const platform = Object.fromEntries(SWITCH_KEYS.map((k) => [k, false])) as Record<
    DiscoverySwitch,
    boolean
  >;
  Object.assign(platform, o.platform);
  const paused = o.paused ?? false;
  const master = platform.enabled && org.enabled;
  const effective: Record<string, boolean> = { paused };
  for (const k of SWITCH_KEYS)
    effective[k] = k === 'enabled' ? master && !paused : master && !paused && platform[k] && org[k];
  const configKey = (k: string) => `StrategyDiscovery:${k.charAt(0).toUpperCase()}${k.slice(1)}`;
  return {
    tenantId: 1,
    ...org,
    organisationPaused: paused,
    workerEnabled: o.workerEnabled ?? false,
    exposureCaptureEnabled: o.exposureCaptureEnabled ?? false,
    platformEnabled: platform.enabled,
    effective,
    platform: { ...platform, paused: false },
    switches: [
      ...SWITCH_KEYS.map((k) => ({
        key: configKey(k),
        platform: platform[k],
        organisation: org[k],
        effective: effective[k],
      })),
      { key: 'StrategyDiscovery:Paused', platform: false, organisation: paused, effective: paused },
    ],
  };
}

/** Everything ships off: the production default (platform off, organisation not opted in). */
export function sdSettingsOff(): DiscoverySettings {
  return sdSettings();
}

/**
 * Switched on for an organisation trying it: the platform options and the organisation's master on, AI-assisted and
 * learned allocation still off (their defaults) — exposure capture still off (confirmation refuses).
 */
export function sdSettingsOn(o: Parameters<typeof sdSettings>[0] = {}): DiscoverySettings {
  return sdSettings({
    workerEnabled: true,
    exposureCaptureEnabled: false,
    ...o,
    org: { enabled: true, ...o.org },
    platform: {
      enabled: true,
      builderEnabled: true,
      searchEnabled: true,
      campaignsEnabled: true,
      confirmationEnabled: true,
      handoffEnabled: true,
      portfolioCommissioningEnabled: true,
      ...o.platform,
    },
  });
}

export function sdAllowance(p: Partial<ComputeAllowance> = {}): ComputeAllowance {
  return {
    usedTodaySeconds: 5400,
    usedMonthSeconds: 72000,
    dailyLimitSeconds: 14400,
    monthlyLimitSeconds: 144000,
    allowed: true,
    refusal: null,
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

/** Emitted source with the emitter's own block markers (`// @sd-block {json}` … `// @sd-end {id}`). */
export const SD_SOURCE = [
  '//@version=6',
  '// sd-emit/1 · design 9f2c… · sd-catalogue/1',
  'strategy("SD design 31", overlay = true, process_orders_on_close = false, calc_on_every_tick = false)',
  '// @sd-block {"id":"setup.range","kind":"Setup","catalogueKey":"setup.session-range@1"}',
  'sd_setup_range_length = input.int(20, "setup.range.length", minval = 10, maxval = 40, step = 5, group = "setup.range")',
  'rangeHigh = ta.highest(high, sd_setup_range_length)[1]',
  '// @sd-end setup.range',
  '// @sd-block {"id":"entry.trigger","kind":"Trigger","catalogueKey":"trigger.range-break@1"}',
  'if close > rangeHigh',
  '    strategy.entry("long", strategy.long)',
  '// @sd-end entry.trigger',
].join('\n');

/** The canonical stored form of a design (`RuleDesignJson.Canonical`): locks as an array, holes with `allowed`, values materialised. */
export function canonicalDesign(d: RuleDesign): Record<string, unknown> {
  return {
    schema: d.schema,
    symbol: d.symbol,
    chartTimeframe: d.chartTimeframe,
    side: d.side,
    templateKey: d.templateKey ?? null,
    blocks: d.blocks.map((b) => ({
      ...b,
      featureRef: b.featureRef ?? null,
      modelRef: b.modelRef ?? null,
      parameters: b.parameters.map((p) => ({
        ...p,
        value: p.sharedWith ? null : (p.value ?? p.range.default),
        sharedWith: p.sharedWith ?? null,
        range: { ...p.range, choices: p.range.choices ?? null },
      })),
    })),
    locks: d.locks.locks.map((l) => ({
      blockId: l.blockId,
      kind: l.kind,
      parameterIds: l.parameterIds ?? null,
      reason: l.reason ?? null,
    })),
    holes: d.holes.map((h) => ({ id: h.id, kind: h.kind, allowed: h.allowedCatalogueKeys })),
  };
}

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
      toUtc: '2025-12-31T00:00:00Z',
      purpose: 'Development',
      foldIndex: null,
    },
    ...p,
  };
}

/** `GET designs/{id}` as served (a compiled revision: no refusal, no adaptation record). */
export function sdDesignWire(
  p: Partial<SdDesignWire> & { ruleDesign?: RuleDesign } = {},
): SdDesignWire {
  const { ruleDesign, ...rest } = p;
  const d = ruleDesign ?? sdDesign();
  return {
    designId: 31,
    campaignId: 7,
    parentDesignId: 30,
    status: 'Compiled',
    design: canonicalDesign(d),
    designHash: '9f2c00aa11bb22cc33dd44ee55ff6677',
    treeHash: '7ee00aa11bb22cc33dd44ee55ff66778',
    emittedSource: SD_SOURCE,
    sourceHash: 'a1b2c3d4e5f6a1b2c3d4e5f6',
    effectiveInputsJson: JSON.stringify({ 'setup.range.length': 20, 'exit.target.r': 2.5 }),
    configurationHash: 'c0nf1g00aa11bb22cc33',
    emitterVersion: 'sd-emit/1',
    catalogueVersion: 'sd-catalogue/1',
    compilerVersion: 'pine-compiler 6.4',
    languageVersion: '6',
    lockSet: canonicalDesign(d)['locks'],
    // Served as the engine's stored-JSON wire (D-41): camelCase, enum names.
    lockFingerprints: [
      {
        blockId: 'entry.trigger',
        semanticHash: 's3m',
        dependencyHash: 'd3p',
        dependencySymbols: ['rangeHigh'],
      },
    ],
    importedFromSourceHash: null,
    sourceOnlyNodes: null,
    problems: [],
    refusal: null,
    createdByActor: 'builder',
    createdAtUtc: T0,
    unavailable: null,
    ...rest,
  };
}

/** A refused revision: problems and lock verdicts as served (camelCase, enum names — D-41). */
export function sdRefusedDesignWire(): SdDesignWire {
  return sdDesignWire({
    designId: 33,
    status: 'Refused',
    emittedSource: null,
    sourceHash: null,
    configurationHash: null,
    compilerVersion: null,
    languageVersion: null,
    lockFingerprints: [],
    problems: [
      { code: 'SD3001', blockId: 'entry.trigger', message: 'Lock violated: rangeHigh changed.' },
    ],
    refusal: {
      problems: [
        { code: 'SD3001', blockId: 'entry.trigger', message: 'Lock violated: rangeHigh changed.' },
      ],
      locks: [
        {
          blockId: 'entry.trigger',
          verdict: 'Violated',
          changedSymbols: ['rangeHigh'],
          splitProposal: null,
        },
      ],
    },
  });
}

/** The view a page reads. */
export function sdDesignDto(p: Partial<SdDesignWire> = {}): DiscoveryRuleDesignDto {
  return designOf(sdDesignWire(p));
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

/** The registered sd-select/1 document. */
export const SD_RULE = {
  schema: 'sd-select/1',
  constraints: [{ key: 'minTrades', op: '>=', value: 100 }],
  objectives: ['netReturnAfterCosts:max', 'drawdown:min'],
  shortlist: { method: 'pareto', maxEntries: 8 },
  finalist: { order: ['netReturnAfterCosts'], tieBreak: 'attemptKey' },
};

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
      json: JSON.stringify(SD_RULE),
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
    cancelledAtUtc: null,
    parentStrategyId: null,
    forkedFromCampaignId: null,
    portfolioCommissionId: null,
    lineageRootStrategyId: null,
    programmeId: 3,
    discoveryAdmissionId: null,
    ...p,
  };
}

/** One `GET campaigns` row (`SdCampaignSummaryDto`). */
export function sdCampaignSummary(p: Partial<CampaignSummary> = {}): CampaignSummary {
  return {
    campaignId: 7,
    startingPoint: 'Template',
    stage: 'Developing',
    status: 'Active',
    outcome: 'None',
    outcomeReason: null,
    questionId: 41,
    designRecordId: 12,
    mandateId: 5,
    parentStrategyId: null,
    portfolioCommissionId: null,
    forkedFromCampaignId: null,
    handedOffStrategyId: null,
    designSpaceHash: 'spac3h4sh00aa11bb22cc',
    selectionRuleHash: 'sel3ct00aa11bb22',
    createdByActor: 'user:admin:3',
    createdAtUtc: '2026-12-22T06:00:00Z',
    updatedAtUtc: '2026-12-22T11:50:00Z',
    cancelledAtUtc: null,
    symbol: 'EURUSD',
    timeframe: 'H1',
    questionTitle: 'Does a session-range breakout pay on EURUSD H1?',
    ...p,
  };
}

/** An sd-dev/1 development record (`DiscoveryDevelopmentRecord`, web casing) over two folds. */
export function sdDevRecord(trades = 118) {
  const run = (from: string, to: string, t: number, ret: number) => ({
    schema: 'sd-run/1',
    fromUtc: from,
    toUtc: to,
    purpose: 'Development',
    trades: t,
    netProfit: ret * 100,
    netReturnPct: ret,
    maxDrawdownPct: 6.1,
    sharpe: 0.9,
    exposurePct: 22,
    totalCosts: 41,
    initialBalance: 10000,
    costModel: 'cost:EURUSD:v4',
    tradeList: [],
    accountCurrency: 'USD',
  });
  return {
    schema: 'sd-dev/1',
    sourceHash: 'a1b2c3d4e5f6a1b2c3d4e5f6',
    costModelKey: 'cost:EURUSD:v4',
    dataHash: 'd4t4h4sh0000aaaa',
    engineVersion: 'engine 2026.12.22',
    protocol: 'time-ordered/5/10',
    folds: [
      {
        index: 0,
        fromUtc: '2024-01-01T00:00:00Z',
        toUtc: '2024-12-31T00:00:00Z',
        cached: false,
        metrics: run('2024-01-01T00:00:00Z', '2024-12-31T00:00:00Z', 60, 3.1),
      },
      {
        index: 1,
        fromUtc: '2025-01-01T00:00:00Z',
        toUtc: '2025-12-31T00:00:00Z',
        cached: true,
        metrics: run('2025-01-01T00:00:00Z', '2025-12-31T00:00:00Z', trades - 60, 1.1),
      },
    ],
    pooled: run('2024-01-01T00:00:00Z', '2025-12-31T00:00:00Z', trades, 4.2),
  };
}

/** `SdAttemptDto` as served (`parentAttemptIds` and the sd-dev/1 record are stored JSON). */
export function sdAttempt(p: Partial<SdAttemptWire> = {}): SdAttemptWire {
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
    developmentMetrics: sdDevRecord(),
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

/** The view a page reads. */
export const sdAttemptView = (p: Partial<SdAttemptWire> = {}): DiscoveryAttemptDto =>
  attemptOf(sdAttempt(p));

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

/** `GET families/{familyId}` as served. */
export function sdFamilyDetail(): SdFamilyDetailWire {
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
    signature: { entryHours: [8, 9], direction: 'Both', holdingBars: 6 },
    membersShown: 1,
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
        side: 'both',
        firstDifference: false,
        left: {
          entryUtc: '2026-03-02T09:00:00Z',
          exitUtc: '2026-03-02T15:00:00Z',
          direction: 'Long',
          entryPrice: 1.0842,
          exitPrice: 1.0871,
          lots: 0.1,
          netResult: 27.5,
          exitReason: 'target',
        },
        right: {
          entryUtc: '2026-03-02T09:00:00Z',
          exitUtc: '2026-03-02T12:00:00Z',
          direction: 'Long',
          entryPrice: 1.0842,
          exitPrice: 1.0855,
          lots: 0.1,
          netResult: 11.2,
          exitReason: 'time',
        },
      },
      {
        side: 'B',
        firstDifference: true,
        left: null,
        right: {
          entryUtc: '2026-03-04T09:00:00Z',
          exitUtc: '2026-03-04T11:00:00Z',
          direction: 'Short',
          entryPrice: 1.0901,
          exitPrice: 1.0912,
          lots: 0.1,
          netResult: -12.4,
          exitReason: 'stop',
        },
      },
    ]),
    currency: 'USD',
    ...p,
  };
}

/** An sd-challenge/1 record (`ChallengeRecord`, web casing, enums by name). */
export function sdChallengeRecord(survived = true) {
  return {
    schema: 'sd-challenge/1',
    attemptId: 101,
    survived,
    failedCheck: survived ? null : 'cost-stress',
    checks: [
      {
        name: 'ablation',
        status: 'Pass',
        value: 0.8,
        limit: '≥ 0.5',
        detail: 'Removing the filter loses 80 % of the gain.',
      },
      {
        name: 'cost-stress',
        status: survived ? 'Pass' : 'Fail',
        value: survived ? 1.4 : -0.2,
        limit: '> 0 at 1.5× spread',
        detail: survived ? 'Gain survives 1.5× spread.' : 'Gain disappears at 1.5× spread.',
      },
      {
        name: 'tca',
        status: 'NotMeasurable',
        value: null,
        limit: 'n/a',
        detail: 'No TCA observations.',
      },
    ],
    metrics: { netReturnAfterCosts: 4.2 },
    flags: { costMarginPass: true },
    variantAttemptIds: [103, 104],
  };
}

/** `GET campaigns/{id}/shortlist` as served: constraints camelCase (D-41), objectives `{ metrics, … }`. */
export function sdShortlist(): SdShortlistWire {
  return {
    campaignId: 7,
    ruleHash: 'sel3ct00aa11bb22',
    rule: SD_RULE,
    entries: [
      {
        id: 1,
        familyId: 2,
        attemptId: 101,
        constraints: [
          { key: 'minTrades', op: '>=', value: 100, actual: 118, passed: true },
          { key: 'challengePassed', op: '==', value: 1, actual: 1, passed: true },
        ],
        objectives: {
          metrics: { netReturnAfterCosts: 4.2, drawdown: 6.1 },
          flags: { costMarginPass: true },
          trialCount: 60,
          deflatedBar: 0.95,
        },
        paretoRank: 1,
        ruleRank: 1,
        challenge: sdChallengeRecord(true),
        frozen: true,
      },
    ],
    finalistAttemptId: 101,
    constraintFailures: [],
  };
}

/** `GET campaigns/{id}/report` as served — before any confirmation (so no effect after costs), portfolio and forecast null. */
export function sdReport(p: Partial<SdCampaignReportWire> = {}): SdCampaignReportWire {
  return {
    campaignId: 7,
    asOfUtc: T0,
    stage: 'Confirming',
    status: 'Active',
    outcome: 'None',
    recommendedAction: 'InProgress',
    recommendation: 'In progress (Confirming).',
    strongestCounterargument:
      'Most of the gain comes from 2024; 2025 alone is inside the noise band.',
    effectAfterCosts: null,
    finalistDevelopmentMetrics: sdDevRecord(),
    uncertainty: [
      'The finalist has not been confirmed: its development figures are not a test.',
      '60 attempts counted (every outcome, rejected and failed-to-compile included) across 3 behavioural families.',
    ],
    whatWouldChange: ['A cost stress of 1.5× spread removing the effect.'],
    outcomeReason: null,
    finalistAttemptId: 101,
    finalistDesignId: 31,
    parentDesignId: 30,
    familyTrialCount: null,
    confirmationId: null,
    handoffId: null,
    handedOffStrategyId: null,
    failedChecks: [
      {
        attemptId: 205,
        familyId: 3,
        check: 'cost-margin',
        detail: 'Gain disappears at 1.2× spread.',
      },
    ],
    findingIds: [101],
    attemptsTotal: 60,
    attemptsByOutcome: {
      Evaluated: 22,
      RefusedInvalid: 4,
      RefusedLock: 2,
      RefusedTiming: 6,
      CompileFailed: 1,
      DuplicateExact: 3,
      RejectedScreening: 18,
      RejectedChallenge: 2,
      Shortlisted: 1,
      Finalist: 1,
      Interrupted: 0,
    },
    families: 3,
    shortlisted: 1,
    portfolio: null,
    forecast: null,
    ...p,
  };
}

/** A handed-off campaign's report: confirmed, with the effect after costs. */
export function sdHandedOffReport(): SdCampaignReportWire {
  return sdReport({
    stage: 'Observing',
    status: 'Completed',
    outcome: 'HandedOff',
    recommendedAction: 'HandOff',
    recommendation:
      'A candidate was handed off: it enters the autonomous lifecycle as a Draft and is admitted by Phase 0 on its evidence.',
    effectAfterCosts: {
      metric: 'deflatedSignificance',
      unit: 'probability',
      value: 0.97,
      against: 'the registered decision rule on the protected window',
      low: null,
      high: null,
      intervalMethod: "deflated Sharpe ratio over the family's trial count",
      costModelKey: null,
    },
    familyTrialCount: 60,
    confirmationId: 9,
    handoffId: 4,
    handedOffStrategyId: 1300,
  });
}

/** The engine's sd-evidence/1 reason (`DiscoveryEvidenceEnding.Rewrite`, engine integrate/sd-k8), verbatim in form. */
export const SD_INSUFFICIENT_REASON =
  "the evidence is too thin to judge (sd-evidence/1): missing evidence: PI-2 comparison #12 alternative 2: 4 independent episode(s) against Keep (at least 10 needed for a verdict) — next observation: 6 more episodes; attempt 31: the account path cannot be reconstructed || the search's own end: ReturnedNoSurvivor: no candidate survived the registered rule";

/** A campaign that ended InsufficientEvidence (sd-evidence/1): no finalist, nothing admitted — never a pass. */
export function sdInsufficientEvidenceReport(): SdCampaignReportWire {
  return sdReport({
    stage: 'Returned',
    status: 'Completed',
    outcome: 'InsufficientEvidence',
    recommendedAction: 'Defer',
    recommendation:
      'Defer: the evidence was too thin to judge; the report names the missing evidence. Nothing was admitted.',
    outcomeReason: SD_INSUFFICIENT_REASON,
    effectAfterCosts: null,
    handedOffStrategyId: null,
    handoffId: null,
    confirmationId: null,
  });
}

/** An assumed-shape forecast (the engine sends null until PI-5 Observe is wired) — for the forecast page's own spec. */
export function sdForecast() {
  return {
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
  };
}

export function sdConfirmation(p: Partial<RuleConfirmationDto> = {}): RuleConfirmationDto {
  return {
    id: 9,
    campaignId: 7,
    attemptId: 101,
    designId: 31,
    sourceHash: 'a1b2c3d4e5f6a1b2c3d4e5f6',
    configurationHash: 'c0nf1g00aa11bb22cc33',
    symbol: 'EURUSD',
    timeframe: 'H1',
    familyKey: 'family:eurusd-h1-breakout',
    windowFromUtc: '2026-01-01T00:00:00Z',
    windowToUtc: '2026-06-30T23:00:00Z',
    familyTrialCount: 60,
    deflatedSignificance: 0.97,
    significanceComputationId: 77,
    evaluatorRunId: 88,
    decisionRule: { metric: 'deflatedSignificance', op: '>=', value: 0.95 },
    status: 'Confirmed',
    dispositionReason: 'Deflated significance above the design bar.',
    agentRunId: 501,
    mandateId: 5,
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
    prediction: null,
    findingIds: [101],
    initialBacktestRunId: 3100,
    agentRunId: 502,
    mandateId: 5,
    status: 'Paper',
    statusReason: null,
    firstPaperAtUtc: '2026-12-20T02:00:00Z',
    firstLiveAtUtc: null,
    haltRequestedAtUtc: null,
    createdAtUtc: '2026-12-20T01:05:00Z',
    updatedAtUtc: '2026-12-20T02:00:00Z',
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
