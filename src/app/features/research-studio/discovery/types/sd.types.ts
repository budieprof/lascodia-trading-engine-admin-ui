/**
 * Strategy discovery (engine module SD) DTOs, as the console reads them from `api/v1/lascodia-trading-engine/strategy-discovery`.
 *
 * Source of truth: the engine API as built (`integrate/sd`, D-41 and after): `StrategyDiscoveryController` /
 * `StrategyDiscoveryCampaignController` and their DTOs in `Application/StrategyDiscovery/Api/StrategyDiscoveryApiCore.cs`
 * (`Sd*Dto`). The controllers serialise records camelCase with enum NAMES as strings. Several DTO fields are stored JSON
 * (`JsonElement`); since D-41 they too arrive camelCase with enum names (`lockFingerprints`, `sourceOnlyNodes`, `refusal`
 * and the shortlist `constraints` through the engine's `SdStoredJson`; the canonical `design`, `lockSet`, sd-dev/1 and
 * sd-challenge/1 as written). Those arrive as `*Wire` types and `model/sd-wire.ts` turns them into the view types below;
 * every page reads only the view types.
 *
 * Still assumed (no engine shape yet): `CampaignForecast` (the report's `forecast`, null until PI-5 Observe is wired)
 * and `PortfolioJudgement` (the report's `portfolio`, null until it is wired) — both are read through a shape guard,
 * anything else is shown as "not recorded".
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
  /** sd-evidence/1 (engine K8): no finalist, the evidence too thin to judge, the missing evidence named. Never a pass. */
  'InsufficientEvidence',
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
/** The engine enum's names (served by name since D-41). */
export const IMPORT_NODE_STATUSES: readonly ImportNodeStatus[] = [
  'Represented',
  'SourceOnly',
  'Unsupported',
];
export const LOCK_VERDICT_KINDS: readonly LockVerdictKind[] = ['Held', 'Violated', 'SplitOffered'];

export interface ImportNode {
  blockId: string | null;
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

/** `RuleEvaluationWindow`: the window a run used. The isolated builder routes always run `Development`. */
export interface RuleEvaluationWindow {
  fromUtc: UtcString;
  toUtc: UtcString;
  purpose: string;
  foldIndex: number | null;
}

/**
 * `SdEvaluationDto` (`POST designs/{id}/evaluate`): the exact stored source run on one development window, with the window.
 * `metricsJson` is the run's sd-run metrics (development data only).
 */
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
  window: RuleEvaluationWindow;
}

/** `POST designs/{id}/evaluate` body: a development window (the purpose is fixed by the server). */
export interface EvaluateDesignRequest {
  fromUtc: UtcString;
  toUtc: UtcString;
  foldIndex?: number | null;
}

/** Why a catalogue block cannot go into a slot (`SdSlotAvailabilityDto`, from `IRuleBlockCatalogue.WhyUnavailable`). */
export interface SlotAvailability {
  slotId: string;
  key: string;
  reasons: string[];
}

/**
 * `SdDesignDto` as served. `design` is the stored CANONICAL sd-rule/1 (locks as an array, holes with `allowed`, every
 * parameter value materialised); `lockSet` the canonical locks array; `lockFingerprints`, `sourceOnlyNodes` (an adaptation
 * record) and `refusal` (`{ problems, locks }`) are stored JSON, served camelCase with enum names (D-41).
 */
export interface SdDesignWire {
  designId: number;
  campaignId: number | null;
  parentDesignId: number | null;
  status: DiscoveryRuleDesignStatus | string;
  design: unknown;
  designHash: string;
  treeHash: string;
  emittedSource: string | null;
  sourceHash: string | null;
  effectiveInputsJson: string;
  configurationHash: string | null;
  emitterVersion: string;
  catalogueVersion: string;
  compilerVersion: string | null;
  languageVersion: string | null;
  lockSet: unknown;
  lockFingerprints: unknown;
  importedFromSourceHash: string | null;
  sourceOnlyNodes: unknown;
  /** The stored refusal's problems (empty for a compiled design). */
  problems: RuleProblem[];
  refusal: unknown;
  createdByActor: string;
  createdAtUtc: UtcString;
  /** Null when no catalogue is registered on the host. */
  unavailable: SlotAvailability[] | null;
}

/** An imported script's adaptation record (the design's `sourceOnlyNodes` column). */
export interface DesignAdaptation {
  equivalent: boolean;
  verdict: ReplayVerdict | null;
  verifiedWindow: RuleEvaluationWindow | null;
}

/** A refused build's stored refusal: its problems and the lock verdicts against the parent at the time. */
export interface DesignRefusal {
  problems: RuleProblem[];
  locks: LockVerdict[];
}

/** Lines of one block in the emitted source (1-based, inclusive). */
export interface SourceSpan {
  startLine: number;
  endLine: number;
}

/** One design revision as the pages read it (`designOf(SdDesignWire)`). */
export interface DiscoveryRuleDesignDto {
  designId: number;
  campaignId: number | null;
  parentDesignId: number | null;
  /** The record shape `POST designs/{id}/revisions` takes (`locks: { locks }`, holes with `allowedCatalogueKeys`). */
  design: RuleDesign;
  designHash: string;
  treeHash: string;
  /** The exact stored bytes. Null when the design was refused before emission. */
  emittedSource: string | null;
  sourceHash: string | null;
  effectiveInputsJson: string;
  configurationHash: string | null;
  emitterVersion: string;
  catalogueVersion: string;
  compilerVersion: string | null;
  languageVersion: string | null;
  lockSet: RuleLock[];
  lockFingerprints: LockFingerprint[];
  status: DiscoveryRuleDesignStatus | string;
  problems: RuleProblem[];
  /** Null for a compiled design. Lock verdicts of a COMPILED revision come back only on the build response. */
  refusal: DesignRefusal | null;
  importedFromSourceHash: string | null;
  sourceOnlyNodes: ImportNode[];
  adaptation: DesignAdaptation | null;
  createdByActor: string;
  createdAtUtc: UtcString;
  unavailable: SlotAvailability[] | null;
  /**
   * Block id → its lines, read from the emitted source's own `// @sd-block` / `// @sd-end` markers (the engine's
   * `EmittedRuleReader.ReadSpans` rule). Empty when the source has no markers.
   */
  blockSpans: Record<string, SourceSpan>;
}

/** `RuleBuildResult` (POST designs, POST designs/{id}/revisions) — `locks` are the lock verdicts against the parent. */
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

/** One trade of one side (sd-compare/1 `SideTrade`); `netResult` in the account currency after costs. */
export interface SideTrade {
  entryUtc: UtcString;
  exitUtc: UtcString | null;
  direction: string;
  entryPrice: number;
  exitPrice: number | null;
  lots: number;
  netResult: number | null;
  exitReason: string | null;
}

/** One sd-compare/1 row: `left` is `designId`'s trade, `right` `otherDesignId`'s; rows in entry-time order. */
export interface SideBySideRow {
  side: 'A' | 'B' | 'both' | string;
  firstDifference: boolean;
  left: SideTrade | null;
  right: SideTrade | null;
}

/** `GET designs/{designId}/compare/{otherDesignId}?fromUtc&toUtc` (development data only). */
export interface TradeComparison {
  designId: number;
  otherDesignId: number;
  identity: IdentityComparison;
  firstChangedDecision: string | null;
  /** A JSON array of `SideBySideRow`. */
  sideBySideJson: string;
  /** The account currency `netResult` is stated in. */
  currency: string | null;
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

/**
 * The parsed `DesignSpace` record as the campaign view serves it. NOTE: the sd-space/1 DOCUMENT a commission or fork sends
 * is shaped differently (`template`, `locks` as an array, `seedSchedule: { algorithm, root }`) — see `spaceDocument`.
 */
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

/** `SdCampaignDetailDto` — `GET campaigns/{id}`: the `CampaignView` fields plus the campaign row's own ids and times. */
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
  /** The registered sd-select/1 document as text. */
  selection: { hash: string; json: string };
  progress: SearchProgressView;
  handedOffStrategyId: number | null;
  outcomeReason: string | null;
  reopenObservation: string | null;
  createdAtUtc: UtcString;
  updatedAtUtc: UtcString;
  cancelledAtUtc: UtcString | null;
  programmeId: number | null;
  parentStrategyId: number | null;
  forkedFromCampaignId: number | null;
  portfolioCommissionId: number | null;
  lineageRootStrategyId: number | null;
  discoveryAdmissionId: number | null;
}

/** `SdCampaignSummaryDto` — one row of `GET campaigns` (flat: no question title, market or progress). */
export interface CampaignSummary {
  campaignId: number;
  startingPoint: DiscoveryStartingPoint | string;
  stage: DiscoveryStage | string;
  status: DiscoveryCampaignStatus | string;
  outcome: DiscoveryCampaignOutcome | string;
  outcomeReason: string | null;
  questionId: number;
  designRecordId: number;
  mandateId: number;
  parentStrategyId: number | null;
  portfolioCommissionId: number | null;
  forkedFromCampaignId: number | null;
  handedOffStrategyId: number | null;
  designSpaceHash: string;
  selectionRuleHash: string;
  createdByActor: string;
  createdAtUtc: UtcString;
  updatedAtUtc: UtcString;
  cancelledAtUtc: UtcString | null;
  /** The campaign's market from its design space (served on list rows since D-41). */
  symbol?: string | null;
  timeframe?: string | null;
  /** The RI question's title (served on list rows since D-41). */
  questionTitle?: string | null;
}

export interface CampaignListQuery {
  status?: string | null;
  startingPoint?: string | null;
  questionId?: number | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

/** The starting points a person may commission here (`PortfolioNeed` is commissioned by Portfolio Intelligence). */
export type CommissionableStartingPoint = Exclude<DiscoveryStartingPoint, 'PortfolioNeed'>;

/** `POST campaigns` body (`CommissionStrategyDiscoveryCampaignCommand`; the actor is the session). */
export interface CommissionCampaignRequest {
  startingPoint: CommissionableStartingPoint;
  questionId: number;
  designRecordId: number;
  mandateId: number;
  /** An sd-space/1 object. */
  designSpace: Record<string, unknown>;
  /** An sd-select/1 object. */
  selectionRule: Record<string, unknown>;
  parentStrategyId: number | null;
}

/** `CampaignCommissionResult` (plan §5.6). A refusal is a scientific / authority stop, said in the engine's words. */
export interface CampaignCommissionResult {
  campaignId: number | null;
  created: boolean;
  refusal: string | null;
  immediateOutcome: DiscoveryCampaignOutcome | string | null;
  /** Whether the one-time confirmation can still use the campaign's window; absent from an older engine. */
  confirmationWindow?: { exploratory: boolean; reason: string } | null;
  /** What does not refuse the campaign and could hold back its confirmation or its handoff. */
  warning?: string | null;
}

/** `SdReplayResultDto` (`POST campaigns/{id}/replay`): the new linked campaign, or none with the refusal. */
export interface CampaignReplayResult {
  replayCampaignId: number | null;
  created: boolean;
  message: string | null;
}

/** One development fold of an sd-dev/1 record (development data only). */
export interface DevelopmentFold {
  index: number;
  fromUtc: UtcString;
  toUtc: UtcString;
  cached: boolean;
  /** The fold's numeric sd-run metrics (trades, netProfit, netReturnPct, maxDrawdownPct, sharpe, …). */
  metrics: Record<string, number>;
}

/** An attempt's sd-dev/1 development record, read for display. */
export interface DevelopmentSummary {
  /** The pooled numeric metrics over every fold; null when none was pooled. */
  pooled: Record<string, number> | null;
  folds: DevelopmentFold[];
  /** First fold start → last fold end; null without folds. */
  window: { fromUtc: UtcString; toUtc: UtcString } | null;
  costModelKey: string | null;
  dataHash: string | null;
  engineVersion: string | null;
  protocol: string | null;
  accountCurrency: string | null;
}

/** `SdAttemptDto` as served: `parentAttemptIds` and `developmentMetrics` (sd-dev/1) are stored JSON. */
export interface SdAttemptWire {
  id: number;
  campaignId: number;
  designId: number | null;
  method: DiscoverySearchMethod | string;
  generation: number;
  seed: number;
  parentAttemptIds: unknown;
  familyId: number | null;
  exactKey: string;
  treeKey: string;
  behaviourKey: string | null;
  stage: DiscoveryStage | string;
  outcome: DiscoveryAttemptOutcome | string;
  rejectionCode: string | null;
  rejectionDetail: string | null;
  developmentMetrics: unknown;
  computeSeconds: number;
  llmTokens: number;
  strategyTrialId: number | null;
  screeningTrialRecorded: boolean;
  exposureProducerKey: string | null;
  recordedAtUtc: UtcString;
}

/** One attempt as the pages read it (`attemptOf`) — rejected and refused included. */
export interface DiscoveryAttemptDto extends Omit<
  SdAttemptWire,
  'parentAttemptIds' | 'developmentMetrics'
> {
  parentAttemptIds: number[];
  /** The pooled development metrics (numbers only); null when not evaluated. */
  developmentMetrics: Record<string, number> | null;
  development: DevelopmentSummary | null;
}

export interface AttemptQuery {
  /** An attempt outcome, or `rejected` (every refusal and rejection). */
  outcome?: string | null;
  familyId?: number | null;
  method?: string | null;
  /** Free text over the rejection code and detail and the exact / tree / behaviour keys. */
  search?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

/** `SdFamilyDto`. */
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
  /** The representative attempt's design (null when it was refused before emission). */
  representativeDesignId: number | null;
  /** The families the members' parent attempts belong to (the tree's edges; this family excluded). */
  parentFamilyIds: number[];
}

/** `SdFamilyDetailDto` as served (`GET families/{familyId}`). */
export interface SdFamilyDetailWire {
  family: DiscoveryFamilyDto;
  signature: unknown;
  members: SdAttemptWire[];
  parents: SdAttemptWire[];
  closestExistingStrategyName: string | null;
  membersShown: number;
}

/** One family as the pages read it. `members` holds at most the first `membersShown` (500); the counts are complete. */
export interface DiscoveryFamilyDetail {
  family: DiscoveryFamilyDto;
  /** The behavioural signature, as stored. */
  signature: unknown;
  members: DiscoveryAttemptDto[];
  parents: DiscoveryAttemptDto[];
  closestExistingStrategyName: string | null;
  membersShown: number;
}

/** The registered sd-select/1 document. */
export interface SelectionRuleDoc {
  schema: string;
  constraints: { key: string; op: string; value: number | boolean }[];
  objectives: string[];
  shortlist: { method: string; maxEntries: number } | null;
  finalist: { order: string[]; tieBreak: string } | null;
}

export interface ShortlistConstraintResult {
  key: string;
  op: string;
  value: number | boolean | null;
  actual: number | boolean | null;
  passed: boolean;
}

export type ChallengeCheckStatus = 'Pass' | 'Fail' | 'NotApplicable' | 'NotMeasurable' | 'Missing';

export interface ChallengeCheck {
  name: string;
  status: ChallengeCheckStatus | string;
  value: number | null;
  limit: string;
  detail: string;
}

/** sd-challenge/1: the challenge battery's whole record (a shortlist entry's `challenge`). */
export interface ChallengeRecord {
  schema: string;
  attemptId: number;
  survived: boolean;
  failedCheck: string | null;
  checks: ChallengeCheck[];
  metrics: Record<string, number>;
  flags: Record<string, boolean>;
  variantAttemptIds: number[];
}

/** `SdShortlistEntryDto` as served: `constraints` (key / op / value / actual / passed), `objectives` and `challenge` stored JSON. */
export interface SdShortlistEntryWire {
  id: number;
  familyId: number;
  attemptId: number;
  constraints: unknown;
  objectives: unknown;
  paretoRank: number;
  ruleRank: number | null;
  challenge: unknown;
  frozen: boolean;
}

export interface ShortlistEntry {
  id: number;
  familyId: number;
  attemptId: number;
  constraints: ShortlistConstraintResult[];
  /** The candidate's measured objective metrics (numbers only). */
  objectives: Record<string, number>;
  /** The trial count and the deflated bar the entry was judged at; null when not stored. */
  trialCount: number | null;
  deflatedBar: number | null;
  paretoRank: number;
  ruleRank: number | null;
  challenge: ChallengeRecord | null;
  frozen: boolean;
}

/** `SdShortlistDto` as served. */
export interface SdShortlistWire {
  campaignId: number;
  ruleHash: string;
  rule: unknown;
  entries: SdShortlistEntryWire[];
  finalistAttemptId: number | null;
  /** "{attemptId}: {constraint key}" for every stored constraint result that failed. */
  constraintFailures: string[];
}

/** `GET campaigns/{id}/shortlist` as the pages read it. */
export interface CampaignShortlist {
  campaignId: number;
  ruleHash: string;
  /** Null when the stored rule is not an sd-select/1 object. */
  rule: SelectionRuleDoc | null;
  entries: ShortlistEntry[];
  finalistAttemptId: number | null;
  constraintFailures: string[];
}

/** Assumed (no engine shape yet — the report's `portfolio` is null until it is wired). */
export interface PortfolioPathResult {
  path: string;
  netResult: number;
  differenceFromKeep: number;
  differenceFromBestWithout: number;
  withinRiskLimits: boolean;
}

/** Assumed (no engine shape yet). Read through `portfolioOf`, which refuses anything without `paths`. */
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

/** The one-time confirmation (`SdConfirmationDto`) — `GET confirmations/{id}`. */
export interface RuleConfirmationDto {
  id: number;
  campaignId: number;
  attemptId: number;
  designId: number;
  sourceHash: string;
  configurationHash: string;
  symbol: string;
  timeframe: string;
  familyKey: string;
  windowFromUtc: UtcString;
  windowToUtc: UtcString;
  familyTrialCount: number;
  deflatedSignificance: number | null;
  significanceComputationId: number | null;
  evaluatorRunId: number | null;
  decisionRule: unknown;
  status: DiscoveryRuleConfirmationStatus | string;
  dispositionReason: string | null;
  agentRunId: number;
  mandateId: number;
  reservedAtUtc: UtcString;
  disposedAtUtc: UtcString | null;
}

/** `SdHandoffDto` — `GET handoffs/{id}`. */
export interface DiscoveryHandoffDto {
  id: number;
  campaignId: number;
  attemptId: number;
  kind: DiscoveryHandoffKind | string;
  ruleConfirmationId: number | null;
  researchHandoffId: number | null;
  strategyId: number;
  scriptHash: string;
  prediction: unknown;
  findingIds: unknown;
  initialBacktestRunId: number | null;
  agentRunId: number;
  mandateId: number;
  status: string;
  statusReason: string | null;
  firstPaperAtUtc: UtcString | null;
  firstLiveAtUtc: UtcString | null;
  haltRequestedAtUtc: UtcString | null;
  createdAtUtc: UtcString;
  updatedAtUtc: UtcString;
}

/** `SdEffectAfterCostsDto`: the confirmed effect (null on the report until a confirmation is recorded). */
export interface EffectAfterCosts {
  metric: string;
  unit: string;
  value: number | null;
  /** What the effect is measured against. */
  against: string;
  low: number | null;
  high: number | null;
  intervalMethod: string | null;
  costModelKey: string | null;
}

export interface FailedCheck {
  attemptId: number | null;
  familyId: number | null;
  check: string;
  detail: string;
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

/**
 * Assumed (no engine shape yet — the report's `forecast` is null until PI-5 Observe is wired by WS-E). Read through
 * `forecastOf`, which refuses anything without `expected` and `horizonUtc`.
 */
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
  attribution: { cause: string; detail: string }[];
  laterEvidence: ForecastEvidence[];
}

/** Recommended-action codes the report sends. */
export const REPORT_ACTIONS = [
  'HandOff',
  'Return',
  'Keep',
  'Unresolved',
  'NeedsNewData',
  'Stop',
  'Extend',
  'Revisit',
  'Resume',
  'Cancelled',
  'InProgress',
  /** sd-evidence/1: the evidence was too thin to judge; nothing was admitted. */
  'Defer',
] as const;
export type ReportAction = (typeof REPORT_ACTIONS)[number];

/** `SdCampaignReportDto` as served (`finalistDevelopmentMetrics`, `portfolio` and `forecast` are stored / open JSON). */
export interface SdCampaignReportWire {
  campaignId: number;
  asOfUtc: UtcString;
  stage: DiscoveryStage | string;
  status: DiscoveryCampaignStatus | string;
  outcome: DiscoveryCampaignOutcome | string;
  /** A code (`REPORT_ACTIONS`). */
  recommendedAction: ReportAction | string;
  /** The action in words. */
  recommendation: string;
  strongestCounterargument: string | null;
  /** Null until a confirmation is recorded: development figures are never presented as the effect. */
  effectAfterCosts: EffectAfterCosts | null;
  finalistDevelopmentMetrics: unknown;
  uncertainty: string[];
  whatWouldChange: string[];
  outcomeReason: string | null;
  finalistAttemptId: number | null;
  finalistDesignId: number | null;
  parentDesignId: number | null;
  familyTrialCount: number | null;
  confirmationId: number | null;
  handoffId: number | null;
  handedOffStrategyId: number | null;
  failedChecks: FailedCheck[];
  findingIds: number[];
  attemptsTotal: number;
  attemptsByOutcome: Record<string, number>;
  families: number;
  shortlisted: number;
  portfolio: unknown;
  forecast: unknown;
}

/** `GET campaigns/{id}/report` as the pages read it (`reportOf`). */
export interface CampaignReport extends Omit<
  SdCampaignReportWire,
  'finalistDevelopmentMetrics' | 'portfolio' | 'forecast'
> {
  /** The finalist's development record (labelled development, never a test). */
  finalistDevelopment: DevelopmentSummary | null;
  portfolio: PortfolioJudgement | null;
  forecast: CampaignForecast | null;
}

// ═══════════════════════════════ settings, compute allowance ═══════════════════════════════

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

/** `StrategyDiscoverySwitchView`: one capability, `key` the organisation's configuration key (`StrategyDiscovery:…`). */
export interface DiscoverySwitchView {
  key: string;
  /** The platform option (deployment configuration, `StrategyDiscoveryOptions:…`). */
  platform: boolean;
  /** The organisation's own layered value (what `PUT settings` changes). */
  organisation: boolean;
  /** Platform master AND platform capability AND organisation master AND organisation capability AND not paused. */
  effective: boolean;
}

/**
 * `SdSettingsDto` (`GET settings`, sd.read; `PUT settings` answers it too): each switch's ORGANISATION value flat, the
 * pause and the read-only facts beside them, and the `effective` / `platform` maps keyed by switch name (`enabled`,
 * `builderEnabled`, …, `paused`).
 */
export interface DiscoverySettings extends Record<DiscoverySwitch, boolean> {
  tenantId: number;
  organisationPaused: boolean;
  workerEnabled: boolean;
  /** `ResearchIntelligenceExposureOptions:CaptureEnabled` — confirmation refuses while it is off (decision (c)). */
  exposureCaptureEnabled: boolean;
  /** `StrategyDiscoveryOptions:Enabled` — the platform master switch. */
  platformEnabled: boolean;
  effective: Record<string, boolean>;
  platform: Record<string, boolean>;
  switches: DiscoverySwitchView[];
}

/** `PUT settings` body: only the switches to change (a missing one is left as it is) and the audit reason. */
export type UpdateDiscoverySettings = Partial<Record<DiscoverySwitch | 'paused', boolean>> & {
  reason: string;
};

/** `SdAllowanceDto` (`GET allowance`): the organisation's compute-hour allowance, active campaigns and slots. */
export interface ComputeAllowance {
  usedTodaySeconds: number;
  usedMonthSeconds: number;
  dailyLimitSeconds: number;
  monthlyLimitSeconds: number;
  /** Whether a new reservation would be allowed now. */
  allowed: boolean;
  refusal: string | null;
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
