/**
 * Strategy discovery (engine module SD) DTOs, as the console reads them from `api/v1/lascodia-trading-engine/strategy-discovery`.
 *
 * Source of truth: engine plan `docs/strategy-discovery-implementation-plan.md` §5 (contracts) and §5.15 (routes), and the
 * WS-0 skeleton on engine `feat/sd` 3b99f5664 (`Scripting/Builder/*`, `Application/StrategyDiscovery/**`,
 * `Domain/Entities/StrategyDiscovery.cs`, `Domain/Enums/StrategyDiscoveryEnums.cs`). The controllers are written in
 * parallel (WS-H), so the JSON is the records' camelCase with enum NAMES as strings (the RI convention). Every field the
 * console had to assume beyond the plan's records carries a `// contract:` comment — WS-H confirms or the console follows.
 */

export type UtcString = string;

// ═══════════════════════════════ enums (append-only on the engine; names as strings) ═══════════════════════════════

export const STARTING_POINTS = ['Discover', 'Template', 'Improve', 'PortfolioNeed'] as const;
export type DiscoveryStartingPoint = (typeof STARTING_POINTS)[number];

/** Commission → Develop → Challenge → Select → Confirm once → Return / hand off → Observe (plan §5.9). */
export const STAGES = [
  'Commissioned',
  'Developing',
  'Challenging',
  'Selecting',
  'Confirming',
  'HandingOff',
  'Returned',
  'Observing',
  'Closed',
] as const;
export type DiscoveryStage = (typeof STAGES)[number];

export const CAMPAIGN_STATUSES = [
  'Active',
  'Paused',
  'Cancelled',
  'Interrupted',
  'Completed',
  'Stopped',
] as const;
export type DiscoveryCampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const CAMPAIGN_OUTCOMES = [
  'None',
  'HandedOff',
  'ReturnedNoSurvivor',
  'ReturnedKeepPortfolio',
  'Unresolved',
  'NeedsNewData',
  'StoppedDuplicate',
  'StoppedBudget',
  'DeniedRevisit',
  'Interrupted',
] as const;
export type DiscoveryCampaignOutcome = (typeof CAMPAIGN_OUTCOMES)[number];

export const SEARCH_METHODS = [
  'BaselineParent',
  'BaselineSimpleRule',
  'BaselineMatchedRandom',
  'BaselineModelOrLlmRoute',
  'RandomStructure',
  'Evolutionary',
  'Crossover',
  'AiAssisted',
  'NumericTuning',
] as const;
export type DiscoverySearchMethod = (typeof SEARCH_METHODS)[number];

/** Every value is a counted trial (plan §5.10). */
export const ATTEMPT_OUTCOMES = [
  'Evaluated',
  'RefusedInvalid',
  'RefusedLock',
  'RefusedTiming',
  'CompileFailed',
  'DuplicateExact',
  'RejectedScreening',
  'RejectedChallenge',
  'Shortlisted',
  'Finalist',
  'Interrupted',
] as const;
export type DiscoveryAttemptOutcome = (typeof ATTEMPT_OUTCOMES)[number];

export const FAMILY_STATUSES = ['Open', 'Pruned', 'Shortlisted', 'Finalist', 'Rejected'] as const;
export type DiscoveryFamilyStatus = (typeof FAMILY_STATUSES)[number];

export type DiscoveryRuleDesignStatus = 'Draft' | 'Compiled' | 'Refused';
export type DiscoveryHandoffKind = 'PureRule' | 'Hybrid';
export type DiscoveryRuleConfirmationStatus =
  'Reserved' | 'Running' | 'Confirmed' | 'Failed' | 'Refused' | 'Aborted';

// ═══════════════════════════════ sd-rule/1 (plan §5.1, Scripting/Builder/RuleModel.cs) ═══════════════════════════════

/** Canonical emission order (plan §5.4). The builder shows the seven vision slots first, then feature/model and sizing. */
export const BLOCK_KINDS = [
  'Context',
  'Setup',
  'Trigger',
  'Order',
  'Invalidation',
  'Exit',
  'TimeLimit',
  'FeatureOrModel',
  'Sizing',
] as const;
export type RuleBlockKind = (typeof BLOCK_KINDS)[number];

export type RuleValueKind =
  | 'Price'
  | 'PriceDistance'
  | 'Bars'
  | 'Minutes'
  | 'TimeOfDay'
  | 'Session'
  | 'Ratio'
  | 'RMultiple'
  | 'Score'
  | 'Boolean'
  | 'Count';
export type RuleUnit =
  'None' | 'Pips' | 'Ticks' | 'AtrMultiple' | 'Percent' | 'Bars' | 'Minutes' | 'R';
export type RuleSide = 'Long' | 'Short' | 'Both';
export type Availability =
  'AtBarClose' | 'CompletedHigherBar' | 'BeforeSessionStart' | 'PublishedWithDelay' | 'NextBarOpen';

export interface ParameterRange {
  min: number;
  max: number;
  step: number;
  default: number;
  choices?: string[] | null;
}

export interface RuleParameter {
  id: string;
  kind: RuleValueKind | string;
  unit: RuleUnit | string;
  range: ParameterRange;
  /** null = `range.default`. Agents never supply it (agent rule 7); the builder never edits it either. */
  value: number | null;
  searchable: boolean;
  sharedWith?: string | null;
}

export interface HistoryRequirement {
  timeframe: string;
  bars: number;
  reason: string;
}

export interface ExecutionAssumptions {
  levelExcludesCurrentBar: boolean;
  earliestFill: string;
  ambiguousBarStopWins: boolean;
  expiryBars: number | null;
  requiresTickSizeRounding: boolean;
}

export interface RuleBlock {
  id: string;
  kind: RuleBlockKind | string;
  catalogueKey: string;
  timeframe: string;
  parameters: RuleParameter[];
  inputs: string[];
  availability: Availability | string;
  history: HistoryRequirement;
  execution: ExecutionAssumptions | null;
  featureRef?: string | null;
  modelRef?: string | null;
}

export type RuleLockKind = 'Semantic' | 'Dependency';

export interface RuleLock {
  blockId: string;
  kind: RuleLockKind | string;
  parameterIds?: string[] | null;
  reason?: string | null;
}

export interface RuleLockSet {
  locks: RuleLock[];
}

export interface TemplateHole {
  id: string;
  kind: RuleBlockKind | string;
  allowedCatalogueKeys: string[];
}

export interface RuleDesign {
  schema: string;
  symbol: string;
  chartTimeframe: string;
  side: RuleSide | string;
  blocks: RuleBlock[];
  locks: RuleLockSet;
  holes: TemplateHole[];
  templateKey?: string | null;
}

/** Codes: SD1xxx model, SD2xxx timing, SD3xxx lock, SD4xxx emit (plan §5.1). */
export interface RuleProblem {
  code: string;
  blockId: string;
  message: string;
}

export type LockVerdictKind = 'Held' | 'Violated' | 'SplitOffered';

export interface LockVerdict {
  blockId: string;
  verdict: LockVerdictKind | string;
  changedSymbols: string[];
  splitProposal: string | null;
}

export interface LockFingerprint {
  blockId: string;
  semanticHash: string;
  dependencyHash: string;
  dependencySymbols: string[];
}

export type ImportNodeStatus = 'Represented' | 'SourceOnly' | 'Unsupported';

export interface ImportNode {
  blockIdOrNull: string | null;
  status: ImportNodeStatus | string;
  startLine: number;
  endLine: number;
  exactText: string;
  reason: string;
}

// ═══════════════════════════════ catalogue (GET catalogue, sd.read) ═══════════════════════════════

export interface RuleParameterDefinition {
  name: string;
  kind: RuleValueKind | string;
  unit: RuleUnit | string;
  range: ParameterRange;
  searchable: boolean;
}

/** `RuleBlockDefinition` without its `History` delegate (not serialisable). */
export interface RuleBlockDefinition {
  key: string;
  version: number;
  kind: RuleBlockKind | string;
  title: string;
  plainLanguage: string;
  parameters: RuleParameterDefinition[];
  consumes: string[];
  produces: string;
  availability: Availability | string;
  defaultExecution: ExecutionAssumptions | null;
  incompatibleWith: string[];
  incompatibilityReasons: Record<string, string>;
}

export interface RuleCatalogue {
  /** "sd-catalogue/1". */
  version: string;
  blocks: RuleBlockDefinition[];
}

// ═══════════════════════════════ designs (GET designs/{id}, POST designs, POST designs/{id}/revisions) ═══════════════════════════════

export interface SignalEvent {
  barTimeUtc: UtcString;
  signalId: string;
  direction: RuleSide | string;
  blockId: string;
}

export interface FillEvent {
  timeUtc: UtcString;
  orderId: string;
  signalId: string;
  price: number;
  lots: number;
  kind: string;
}

/** `RuleExecution` (plan §5.4): the exact stored source run on one window. `metricsJson` is development folds only. */
export interface RuleExecution {
  designId: number;
  sourceHash: string;
  costModelKey: string;
  signals: SignalEvent[];
  fills: FillEvent[];
  metricsJson: string;
  computeSeconds: number;
  dataHash: string;
  engineVersion: string;
  // contract: the window it ran on (RuleEvaluationWindow) — needed to label the chart's clock; optional until WS-H.
  window?: {
    fromUtc: UtcString;
    toUtc: UtcString;
    purpose: string;
    foldIndex: number | null;
  } | null;
}

/** Why a catalogue block cannot go into a slot (`IRuleBlockCatalogue.WhyUnavailable`). */
export interface SlotAvailability {
  slotId: string;
  key: string;
  reasons: string[];
}

/** `GET designs/{designId}` — the design, its exact stored source, inputs, locks and problems (plan §5.15). */
export interface DiscoveryRuleDesignDto {
  designId: number;
  campaignId: number | null;
  parentDesignId: number | null;
  design: RuleDesign;
  designHash: string;
  treeHash: string;
  /** The exact stored bytes (`DiscoveryRuleDesign.EmittedSource`). Null when the design was refused before emission. */
  emittedSource: string | null;
  sourceHash: string | null;
  effectiveInputsJson: string;
  configurationHash: string | null;
  emitterVersion: string;
  catalogueVersion: string;
  compilerVersion: string | null;
  languageVersion: string | null;
  lockFingerprints: LockFingerprint[];
  status: DiscoveryRuleDesignStatus | string;
  problems: RuleProblem[];
  importedFromSourceHash: string | null;
  sourceOnlyNodes: ImportNode[];
  createdByActor: string;
  createdAtUtc: UtcString;
  // contract: lock verdicts against the parent (RuleBuildResult.Locks), kept with the revision.
  lockVerdicts?: LockVerdict[];
  // contract: `EmittedRule.BlockSpans` (block id → 1-based inclusive lines) so the source highlights the selected block.
  blockSpans?: Record<string, { startLine: number; endLine: number }> | null;
  // contract: `WhyUnavailable` for every (slot, catalogue key) the engine refuses — the builder's "why not" list.
  unavailable?: SlotAvailability[] | null;
  // contract: the engine's own estimate of the combinations a campaign over this design would search.
  estimatedCombinations?: number | null;
  // contract: the latest isolated development evaluation (POST designs/{id}/evaluate), for the representative decisions.
  lastEvaluation?: RuleExecution | null;
}

/** `RuleBuildResult` (plan §5.4). */
export interface RuleBuildResult {
  designId: number | null;
  sourceHash: string | null;
  configurationHash: string | null;
  problems: RuleProblem[];
  locks: LockVerdict[];
}

export interface IdentityComparison {
  signalsIdentical: boolean;
  fillsIdentical: boolean;
  firstSignalDivergenceUtc: UtcString | null;
  firstFillDivergenceUtc: UtcString | null;
  fillDivergenceCause: string | null;
}

/** One trade of one side. contract: the row shape inside `TradeComparison.SideBySideJson` (a string on the record). */
export interface SideTrade {
  entryUtc: UtcString;
  exitUtc: UtcString | null;
  direction: string;
  entryPrice: number;
  exitPrice: number | null;
  lots: number;
  /** Result in the account currency of the run, after the cost model. */
  netResult: number | null;
  exitReason?: string | null;
}

export interface SideBySideRow {
  left: SideTrade | null;
  right: SideTrade | null;
  /** True when this row is where the two sides first differ. */
  firstDifference?: boolean;
}

/** `GET designs/{designId}/compare/{otherDesignId}` (plan §5.15, FR-SD10). */
export interface TradeComparison {
  designId: number;
  otherDesignId: number;
  identity: IdentityComparison;
  firstChangedDecision: string | null;
  sideBySideJson: string;
  // contract: the currency `netResult` is in.
  currency?: string | null;
}

/** `ReplayVerdict` (POST designs/replay). */
export interface ReplayVerdict {
  decisionsAgree: boolean;
  ordersAgree: boolean;
  mismatches: number;
  firstMismatch: string | null;
}

// ═══════════════════════════════ campaigns (plan §5.6, Campaigns/CampaignContracts.cs) ═══════════════════════════════

export interface ResearchQuestionRef {
  questionId: number;
  title: string;
  decision: string;
  familyKey: string | null;
}

export interface ResearchDesignRef {
  designRecordId: number;
  hash: string;
  primaryComparison: string;
  usefulEffect: string;
  searchAllowance: string;
  stoppingRule: string;
}

export interface MandateBudgetView {
  mandateId: number;
  computeSecondsRemaining: number;
  llmTokensRemaining: number;
  trialsRemaining: number;
  exposureBucketsRemaining: number;
}

export interface StopView {
  situation: string;
  reason: string;
  stoppedAtUtc: UtcString;
}

export interface DesignSpaceCaps {
  maxAttempts: number;
  maxPerFamily: number;
  maxFamilies: number;
  maxChallenges: number;
  maxFinalists: number;
  maxComputeSeconds: number;
  maxElapsedHours: number;
  controlShare: number;
  unrelatedShare: number;
}

export interface DesignSpaceFolds {
  scheme: string;
  count: number;
  embargoPct: number;
}

/** sd-space/1, parsed (frozen and hashed at commission). */
export interface DesignSpace {
  schema: string;
  symbol: string;
  chartTimeframe: string;
  extraTimeframes: string[];
  side: RuleSide | string;
  templateKey: string | null;
  parentStrategyId: number | null;
  parentDesignId: number | null;
  locks: RuleLockSet;
  allowed: Partial<Record<RuleBlockKind | string, string[]>>;
  methods: (DiscoverySearchMethod | string)[];
  caps: DesignSpaceCaps;
  folds: DesignSpaceFolds;
  seedAlgorithm: string;
  seedRoot: string;
}

export interface SearchProgressView {
  attempts: number;
  evaluated: number;
  rejected: number;
  families: number;
  computeSeconds: number;
  generation: number | null;
  nextTest: string | null;
}

/** `CampaignView` (plan §5.6) — `GET campaigns/{id}`, and (contract: assumed) the rows of `GET campaigns`. */
export interface CampaignView {
  campaignId: number;
  startingPoint: DiscoveryStartingPoint | string;
  stage: DiscoveryStage | string;
  status: DiscoveryCampaignStatus | string;
  outcome: DiscoveryCampaignOutcome | string;
  question: ResearchQuestionRef;
  design: ResearchDesignRef;
  budget: MandateBudgetView;
  stop: StopView | null;
  space: { hash: string; space: DesignSpace };
  selection: { hash: string; json: string };
  progress: SearchProgressView;
  handedOffStrategyId: number | null;
  outcomeReason: string | null;
  reopenObservation: string | null;
  // contract: entity fields the view needs for time remaining, the trail and as-of (DiscoveryCampaign columns).
  createdAtUtc?: UtcString | null;
  updatedAtUtc?: UtcString | null;
  parentStrategyId?: number | null;
  forkedFromCampaignId?: number | null;
  portfolioCommissionId?: number | null;
  lineageRootStrategyId?: number | null;
  programmeId?: number | null;
}

export interface CampaignListQuery {
  status?: string | null;
  startingPoint?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

/** `POST campaigns` body (`CommissionCampaignRequest` without `Actor`: the engine takes it from the session). */
export interface CommissionCampaignRequest {
  startingPoint: DiscoveryStartingPoint;
  questionId: number;
  designRecordId: number;
  mandateId: number;
  designSpaceJson: string;
  selectionRuleJson: string;
  parentStrategyId: number | null;
  portfolioCommissionId: number | null;
}

/** `CampaignCommissionResult` (plan §5.6). A refusal is a scientific / authority stop, said in the engine's words. */
export interface CampaignCommissionResult {
  campaignId: number | null;
  created: boolean;
  refusal: string | null;
  immediateOutcome: DiscoveryCampaignOutcome | string | null;
}

/** One attempt (`DiscoveryAttempt`) — `GET campaigns/{id}/attempts`, rejected and refused included. */
export interface DiscoveryAttemptDto {
  id: number;
  campaignId: number;
  designId: number | null;
  method: DiscoverySearchMethod | string;
  generation: number;
  seed: number;
  parentAttemptIds: number[];
  familyId: number | null;
  exactKey: string;
  treeKey: string;
  behaviourKey: string | null;
  stage: DiscoveryStage | string;
  outcome: DiscoveryAttemptOutcome | string;
  rejectionCode: string | null;
  rejectionDetail: string | null;
  /** Development folds only. contract: sent parsed (an object of metric → number), not as the stored JSON string. */
  developmentMetrics: Record<string, number> | null;
  computeSeconds: number;
  llmTokens: number;
  strategyTrialId: number | null;
  screeningTrialRecorded: boolean;
  exposureProducerKey: string | null;
  recordedAtUtc: UtcString;
}

export interface AttemptQuery {
  outcome?: string | null;
  familyId?: number | null;
  method?: string | null;
  /** contract: free-text search over rejection code / detail, keys and method (failed branches stay searchable). */
  search?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

/** `DiscoveryFamily`. */
export interface DiscoveryFamilyDto {
  id: number;
  campaignId: number;
  representativeAttemptId: number;
  memberCount: number;
  trialCount: number;
  closestExistingStrategyId: number | null;
  closestSimilarity: number | null;
  mechanismLabel: string;
  status: DiscoveryFamilyStatus | string;
  createdAtUtc: UtcString;
  updatedAtUtc: UtcString;
  // contract: the representative attempt's design id and the families its members descend from (the tree's edges).
  representativeDesignId?: number | null;
  parentFamilyIds?: number[] | null;
}

/** contract: `GET campaigns/{id}/families/{familyId}` — the family, its members and their parents. */
export interface DiscoveryFamilyDetail {
  family: DiscoveryFamilyDto;
  members: DiscoveryAttemptDto[];
  parents: DiscoveryAttemptDto[];
  // contract: the closest existing strategy's name (the organisation's own strategies only).
  closestExistingStrategyName?: string | null;
}

export interface ShortlistConstraintResult {
  key: string;
  op: string;
  value: number | boolean;
  actual: number | boolean | null;
  passed: boolean;
}

export interface ChallengeResult {
  attemptId: number;
  survived: boolean;
  failedCheck: string | null;
  resultJson: string;
}

export interface ShortlistEntry {
  id: number;
  familyId: number;
  attemptId: number;
  constraints: ShortlistConstraintResult[];
  objectives: Record<string, number>;
  paretoRank: number;
  ruleRank: number | null;
  challenge: ChallengeResult | null;
  frozen: boolean;
}

/** contract: `GET campaigns/{id}/shortlist` — the registered rule, its entries and the finalist. */
export interface CampaignShortlist {
  ruleHash: string;
  rule: {
    schema: string;
    constraints: { key: string; op: string; value: number | boolean }[];
    objectives: string[];
    shortlistMethod: string;
    maxShortlist: number;
    finalistOrder: string[];
    tieBreak: string;
  };
  entries: ShortlistEntry[];
  finalistAttemptId: number | null;
  constraintFailures: string[];
}

export interface PortfolioPathResult {
  path: string;
  netResult: number;
  differenceFromKeep: number;
  differenceFromBestWithout: number;
  withinRiskLimits: boolean;
}

export interface PortfolioJudgement {
  comparisonId: number;
  paths: PortfolioPathResult[];
  candidateCredit: number;
  bestAlternativeWithoutCandidate: string;
  reconstructable: boolean;
  firstDivergence: string | null;
  displacedTradeIds: number[];
  recommendation: string;
}

/** The one-time confirmation (`DiscoveryRuleConfirmation`) — `GET confirmations/{id}`. */
export interface RuleConfirmationDto {
  id: number;
  campaignId: number;
  attemptId: number;
  designId: number;
  sourceHash: string;
  symbol: string;
  timeframe: string;
  familyKey: string;
  windowFromUtc: UtcString;
  windowToUtc: UtcString;
  familyTrialCount: number;
  deflatedSignificance: number | null;
  status: DiscoveryRuleConfirmationStatus | string;
  dispositionReason: string | null;
  reservedAtUtc: UtcString;
  disposedAtUtc: UtcString | null;
}

/** `DiscoveryHandoff` — `GET handoffs/{id}`. */
export interface DiscoveryHandoffDto {
  id: number;
  campaignId: number;
  attemptId: number;
  kind: DiscoveryHandoffKind | string;
  ruleConfirmationId: number | null;
  researchHandoffId: number | null;
  strategyId: number;
  scriptHash: string;
  status: string;
  statusReason: string | null;
  firstPaperAtUtc: UtcString | null;
  firstLiveAtUtc: UtcString | null;
  createdAtUtc: UtcString;
}

export interface EffectAfterCosts {
  metric: string;
  unit: string;
  value: number | null;
  /** What the effect is measured against (the registered baseline / the parent / keep). */
  against: string;
  low: number | null;
  high: number | null;
  /** e.g. "90 % block bootstrap". */
  intervalMethod: string | null;
  costModelKey: string | null;
}

export interface FailedCheck {
  attemptId: number | null;
  familyId: number | null;
  check: string;
  detail: string;
}

export interface ReportSeries {
  name: string;
  unit: string;
  points: { atUtc: UtcString; value: number }[];
}

export interface ForecastValue {
  metric: string;
  unit: string;
  value: number | null;
  low: number | null;
  high: number | null;
}

export interface ForecastEvidence {
  atUtc: UtcString;
  summary: string;
  changedConclusion: boolean;
}

/** PI-5 Observe: the forecast and the unchanged alternative registered BEFORE the window (plan §5.9, §5.18). */
export interface CampaignForecast {
  strategyId: number | null;
  registeredAtUtc: UtcString;
  horizonUtc: UtcString;
  /** Pending until the horizon; Matured after; Indeterminate when events are missing. */
  status: 'Pending' | 'Matured' | 'Indeterminate' | string;
  expected: ForecastValue;
  actual: ForecastValue | null;
  unchangedAlternative: {
    description: string;
    expected: ForecastValue;
    actual: ForecastValue | null;
  };
  /** Discrepancies attributed to data, signal, fill, sizing or portfolio. */
  attribution: { cause: string; detail: string }[];
  laterEvidence: ForecastEvidence[];
}

/**
 * `GET campaigns/{id}/report` (plan §5.15): recommended action, counterargument, effect after costs, uncertainty, what
 * would change it. contract: every field below beyond those five words is assumed until WS-H publishes the DTO.
 */
export interface CampaignReport {
  campaignId: number;
  asOfUtc: UtcString;
  /** Keep | Reduce | ReduceAndFund | Substitute | Defer | HandOff | Return | NeedsNewData | Stop … */
  recommendedAction: string;
  recommendation: string;
  strongestCounterargument: string | null;
  effectAfterCosts: EffectAfterCosts | null;
  uncertainty: string[];
  whatWouldChange: string[];
  finalistAttemptId: number | null;
  finalistDesignId: number | null;
  parentDesignId: number | null;
  familyTrialCount: number | null;
  confirmationId: number | null;
  handoffId: number | null;
  portfolio: PortfolioJudgement | null;
  failedChecks: FailedCheck[];
  series: ReportSeries[];
  studyIds: number[];
  findingIds: number[];
  forecast: CampaignForecast | null;
}

// ═══════════════════════════════ settings, compute allowance ═══════════════════════════════

/**
 * `GET settings` (sd.read) / `PUT settings` (sd.admin): the organisation's switches (plan §5.14). Everything ships off.
 * contract: the field names mirror `StrategyDiscoveryOptions` + the worker / exposure-capture state the console needs.
 */
export interface DiscoverySettings {
  enabled: boolean;
  builderEnabled: boolean;
  searchEnabled: boolean;
  campaignsEnabled: boolean;
  confirmationEnabled: boolean;
  handoffEnabled: boolean;
  aiAssistedEnabled: boolean;
  learnedAllocationEnabled: boolean;
  portfolioCommissioningEnabled: boolean;
  // contract: read-only facts beside the switches.
  workerEnabled?: boolean | null;
  /** `ResearchIntelligenceExposureOptions:CaptureEnabled` — confirmation refuses while it is off (decision (c)). */
  exposureCaptureEnabled?: boolean | null;
  freshnessEnforcing?: boolean | null;
  organisationPaused?: boolean | null;
  updatedAtUtc?: UtcString | null;
  updatedBy?: string | null;
}

export type DiscoverySwitch =
  | 'enabled'
  | 'builderEnabled'
  | 'searchEnabled'
  | 'campaignsEnabled'
  | 'confirmationEnabled'
  | 'handoffEnabled'
  | 'aiAssistedEnabled'
  | 'learnedAllocationEnabled'
  | 'portfolioCommissioningEnabled';

/**
 * contract: `GET allowance` (assumed — the plan defines `IDiscoveryComputeAllowance.CheckAsync`/`AllowanceVerdict` but no
 * route): the organisation's compute-hour allowance (plan default 4 h a day, 40 h a month), active campaigns and slots.
 */
export interface ComputeAllowance {
  usedTodaySeconds: number;
  usedMonthSeconds: number;
  dailyLimitSeconds: number;
  monthlyLimitSeconds: number;
  activeCampaigns: number;
  maxActiveCampaigns: number;
  evidenceRefreshReservedSlots: number;
  asOfUtc: UtcString;
}

/** The realtime push (`strategyDiscoveryActivity`, RI activity shape; ids and counts only). */
export interface DiscoveryActivity {
  id?: string;
  eventId?: number;
  kind: string;
  subjectType?: string;
  subjectId?: number | null;
  summary?: string;
  atUtc?: UtcString;
}
