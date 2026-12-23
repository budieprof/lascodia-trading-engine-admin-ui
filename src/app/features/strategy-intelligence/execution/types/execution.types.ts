/**
 * SMX SX-5 Execution Intelligence — the EXACT engine shapes (engine feat/sx5 51ada99af:
 * `ExecutionIntelligence/Api/ExecutionIntelligenceApi.cs`, `Chains/ExecutionCostMath.cs`, `Chains/CostAssumptionReplay.cs`,
 * `Chains/CostReplayService.cs`, `Divergence/ExecutionDivergenceAnalyzer.cs`, `ExecutionHealthInputs.cs`,
 * `ExecutionIntelligencePass.cs`). camelCase, enum NAMES, decimals as JSON numbers. `JsonElement` members (clocks, flags,
 * hypothetical, unknowns, components, evidence, limitations) are stored documents written with nulls omitted: read
 * defensively by `model/execution-logic.ts`. No Angular imports (the E2E mock loads the fixtures in Node).
 */

export type ExecutionChainOutcome = 'Filled' | 'PartiallyFilled' | 'Rejected' | 'Unfilled';
export const CHAIN_OUTCOMES: readonly ExecutionChainOutcome[] = [
  'Filled',
  'PartiallyFilled',
  'Rejected',
  'Unfilled',
];
export type ExecutionQuoteSource = 'None' | 'CapturedAtClaim' | 'EaAtSend' | 'TickHistory';
export type ExecutionCostComponent =
  'Spread' | 'Delay' | 'Slippage' | 'Commission' | 'Rejection' | 'PartialFill';
export const COST_COMPONENTS: readonly ExecutionCostComponent[] = [
  'Spread',
  'Delay',
  'Slippage',
  'Commission',
];
export type ExecutionDivergenceClass =
  'WithinAssumption' | 'InsufficientEvidence' | 'EconomicChange' | 'FeedDefect' | 'ExecutionDefect';
export const DIVERGENCE_CLASSES: readonly ExecutionDivergenceClass[] = [
  'WithinAssumption',
  'InsufficientEvidence',
  'EconomicChange',
  'FeedDefect',
  'ExecutionDefect',
];
export type ExecutionRouteState = 'Pending' | 'Routed' | 'Stopped';
export const ROUTE_STATES: readonly ExecutionRouteState[] = ['Pending', 'Routed', 'Stopped'];

/** The six stages, in order: `decision`, `quote`, `claim`, `submission`, `acknowledgement`, `fill`. */
export type ExecutionStageName =
  'decision' | 'quote' | 'claim' | 'submission' | 'acknowledgement' | 'fill';

/** `ExecutionStageDto`. `atUtc` null = the stage is unknown (never zero). `source` = the quote source or "engine". */
export interface ExecutionStage {
  stage: ExecutionStageName | string;
  atUtc: string | null;
  price: number | null;
  bid: number | null;
  ask: number | null;
  source: ExecutionQuoteSource | string | null;
  note: string | null;
}

/**
 * `CostComponents` — per unit, cost-positive (price units). A null component is UNKNOWN; `notApplicable` names
 * components that do not apply (a pending order's spread and delay). `shortfall` = spread + delay + slippage and
 * `total` = shortfall + commission, both null when any part is unknown (engine computed properties).
 */
export interface CostComponents {
  spread: number | null;
  delay: number | null;
  slippage: number | null;
  commission: number | null;
  notApplicable?: string[];
  shortfall?: number | null;
  total?: number | null;
}

/** `ExecutionChainDto`: the newest revision (as of) of one order's chain. */
export interface ExecutionChain {
  id: number;
  orderId: number;
  revision: number;
  tradingAccountId: number;
  strategyId: number | null;
  tradeSignalId: number | null;
  symbol: string;
  side: string;
  executionType: string;
  isPaperAccount: boolean;
  outcome: ExecutionChainOutcome | string;
  opportunityId: string;
  opportunityRecordId: number | null;
  stages: ExecutionStage[];
  requestedLots: number;
  filledLots: number;
  fillCount: number;
  requoteCount: number;
  brokerRetcode: number | null;
  rejectionReason: string | null;
  decisionToClaimMs: number | null;
  decisionToSubmitMs: number | null;
  submitToAckMs: number | null;
  submitToFillMs: number | null;
  decisionToFillMs: number | null;
  decisionQuoteAgeMs: number | null;
  realised: CostComponents | null;
  assumed: CostComponents | null;
  excess: CostComponents | null;
  commissionBasis: string;
  riskPerUnit: number | null;
  pipSize: number | null;
  costModelKey: string | null;
  evidenceBacktestRunId: number | null;
  assumedLatencyMs: number | null;
  /** `{decision, decisionQuote, claim, submission, acknowledgement, fill, eaSignalReceivedAtUtc, eaQueueDwellMs, …}`. */
  clocks: unknown;
  /** `string[]` — `feed:*` / `execution:*`. */
  flags: unknown;
  /** `{unfilledLots, intendedLots, intendedPrice, note}` — no actual fill, never a cost. */
  hypothetical: unknown;
  /** `string[]` — every unknown, in the engine's words. */
  unknowns: unknown;
  contentDigest: string;
  builderVersion: number;
  knownAtUtc: string;
}

export interface ExecutionChainRevision {
  revision: number;
  contentDigest: string;
  knownAtUtc: string;
}

export interface ExecutionChainDetail {
  chain: ExecutionChain;
  revisions: ExecutionChainRevision[];
}

/** `ExecutionDivergenceDto`. `fills` = COMPARABLE fills (every component known on both sides). */
export interface ExecutionDivergence {
  id: number;
  strategyId: number;
  symbol: string;
  isPaperAccount: boolean;
  windowFromUtc: string;
  windowToUtc: string;
  fills: number;
  sessions: number;
  decisions: number;
  rejections: number;
  partialFills: number;
  realisedCostPerFill: number;
  assumedCostPerFill: number;
  excessRatio: number | null;
  material: boolean;
  persistent: boolean;
  classification: ExecutionDivergenceClass | string;
  dominantComponent: ExecutionCostComponent | string | null;
  /** `{components: DivergenceComponent[], rates: DivergenceRate[], feedFlaggedExcessShare, exactlyReconciled}`. */
  components: unknown;
  /** `{chainIds, chainOrderIds, costModelKeys, fills, comparableFills, medianDecisionToSubmitMs, assumedLatencyMs, thresholds}`. */
  evidence: unknown;
  /** `string[]`. */
  limitations: unknown;
  reason: string;
  routeId: number | null;
  analyzerVersion: number;
  knownAtUtc: string;
  /** The bars THAT analysis used (feat/ri f70d554c1); null on rows written before the field. */
  thresholds?: MaterialityBars | null;
  /** The comparable fills' order ids (`GET chains/{orderId}` reads each). */
  chainOrderIds?: number[] | null;
  /** `routed` | `withheld` (a route exists but rests on research hidden from you) | `none` (no route written yet). */
  routeState?: 'routed' | 'withheld' | 'none' | string;
  /** UX gaps 2026-12-23: the pip size the `*Pips` means were divided by; null on an older row or when the chains disagreed. */
  pipSize?: number | null;
  /** UX gaps 2026-12-23: which bar decided "persistent"; null when the row recorded no bars (nothing assumed). */
  persistence?: DivergencePersistence | null;
  /**
   * Gaps round 2 (engine `ExecutionDivergenceLinks`, derived from the evidence's chain ids at read time): the trading
   * account, trade signal and SX-2 regime `classificationKey` — each set only when EVERY chain of the window shares one
   * (null = unknown or several) — and always the distinct ascending lists. Absent from an older engine.
   */
  tradingAccountId?: number | null;
  tradingAccountIds?: number[];
  tradeSignalId?: number | null;
  tradeSignalIds?: number[];
  classificationKey?: string | null;
  classificationKeys?: string[];
}

/**
 * `DivergencePersistence` (engine UX gaps 2026-12-23): persistent = comparable fills ≥ `minFills` AND distinct FX trading days ≥
 * `minSessions`. `decidedBy` = both bars when persistent, else only the bar(s) not met. `ratesOverride` = a rejection or
 * partial-fill rate classified the analysis although it is not persistent.
 */
export interface DivergencePersistence {
  persistent: boolean;
  comparableFills: number;
  minFills: number;
  fillsMet: boolean;
  sessions: number;
  minSessions: number;
  sessionsMet: boolean;
  decidedBy: ('minFills' | 'minSessions' | string)[];
  ratesOverride?: boolean;
}

/** `ExecutionDivergenceTotalsDto`: over every divergence the filters select (never the page). `byClassification` is counted before the class filter. */
export interface ExecutionDivergenceTotals {
  total: number;
  byClassification: Record<string, number>;
  material: number;
  persistent: number;
}

/** `ExecutionRouteTotalsDto`: over every route the filters select and you may see. `byState` is counted before the state filter. */
export interface ExecutionRouteTotals {
  total: number;
  byState: Record<string, number>;
  byClassification: Record<string, number>;
}

/** A paged answer with the engine's `totals` (`SmxPagedData`). */
export interface PagedWithTotals<T, TTotals> {
  pager: { currentPage: number; itemCountPerPage: number; totalItemCount: number };
  data: T[];
  totals?: TTotals | null;
}

/** `ExecutionRouteDetailDto` (`GET routes/{id}`): the route with the divergences it carried. `-14` when hidden or missing. */
export interface ExecutionRouteDetail {
  route: ExecutionRoute;
  firstDivergence: ExecutionDivergence | null;
  lastDivergence: ExecutionDivergence | null;
}

/** One materiality bar in effect (`MaterialityBar`). `value` for the excess is a RATIO (0.25 = 25 %). */
export interface MaterialityBar {
  name: 'materialExcessRatio' | 'minFills' | 'minSessions' | string;
  value: number;
  /** `default` (plan §13 compiled default) | `platform` | `organisation` (the organisation's override). */
  source: 'default' | 'platform' | 'organisation' | string;
  /** The layered configuration key, e.g. `Smx:ExecutionIntelligence:MaterialExcessRatio`. */
  key: string;
}

/** `ExecutionMaterialityBars`: the bars a materiality verdict is judged against. */
export interface MaterialityBars {
  excess: MaterialityBar;
  fills: MaterialityBar;
  sessions: MaterialityBar;
}

/** `ExecutionRouteDto`: a divergence routed to research (one per fingerprint, ever). */
export interface ExecutionRoute {
  id: number;
  strategyId: number;
  symbol: string;
  isPaperAccount: boolean;
  classification: ExecutionDivergenceClass | string;
  fingerprint: string;
  state: ExecutionRouteState | string;
  firstDivergenceId: number;
  lastDivergenceId: number;
  researchQuestionId: number | null;
  investigationId: number | null;
  programmeId: number | null;
  stopRecordId: number | null;
  reopenCount: number;
  lastReopenEventKey: string | null;
  lastReopenDecision: string | null;
  evidence: unknown;
  createdAtUtc: string;
  updatedAtUtc: string;
  stoppedAtUtc: string | null;
  knownAtUtc: string;
}

export interface ExecutionDivergenceDetail {
  divergence: ExecutionDivergence;
  route: ExecutionRoute | null;
}

/** `DivergenceComponent`: one component realised vs assumed over the comparable fills. */
export interface DivergenceComponent {
  component: ExecutionCostComponent | string;
  fills: number;
  realisedMean: number;
  assumedMean: number;
  excessMean: number;
  realisedMeanR: number | null;
  assumedMeanR: number | null;
  realisedMeanPips: number | null;
  assumedMeanPips: number | null;
}

/** `DivergenceRate`: a rate the research assumed zero (rejections, partial fills) — beside the cost, never in it. */
export interface DivergenceRate {
  component: ExecutionCostComponent | string;
  count: number;
  denominator: number;
  rate: number;
  assumedRate: number;
}

/** `DivergenceAnalysis` (`GET strategies/{id}/decomposition`, computed now, writes nothing). */
export interface DivergenceAnalysis {
  strategyId: number;
  symbol: string;
  isPaperAccount: boolean;
  windowFromUtc: string;
  windowToUtc: string;
  decisions: number;
  fills: number;
  comparableFills: number;
  sessions: number;
  rejections: number;
  partialFills: number;
  realisedCostPerFill: number;
  assumedCostPerFill: number;
  excessRatio: number | null;
  material: boolean;
  persistent: boolean;
  classification: ExecutionDivergenceClass | string;
  dominant: ExecutionCostComponent | string | null;
  components: DivergenceComponent[];
  rates: DivergenceRate[];
  feedFlaggedExcessShare: number;
  medianDecisionToSubmitMs: number | null;
  assumedLatencyMs: number | null;
  chainIds: number[];
  costModelKeys: string[];
  limitations: string[];
  reason: string;
  excessRatioLower?: number | null;
  excessRatioUpper?: number | null;
  /** Engine: Σ component excess == realised − assumed, exactly (decimal). */
  exactlyReconciled?: boolean;
  routable?: boolean;
  /** The bars this live analysis used (`DivergenceAnalysis.Bars`). */
  bars?: MaterialityBars | null;
  chainOrderIds?: number[] | null;
  /** UX gaps 2026-12-23: the one pip size of the window's chains (null when none or they disagree). */
  pipSize?: number | null;
  /** UX gaps 2026-12-23: which bar decided "persistent". */
  persistence?: DivergencePersistence | null;
}

/** `ExecutionHealthInput` (FR-X20): the newest divergence per symbol / mode with its route. */
export interface ExecutionHealthInput {
  strategyId: number;
  symbol: string;
  isPaperAccount: boolean;
  classification: ExecutionDivergenceClass | string;
  material: boolean;
  persistent: boolean;
  excessRatio: number | null;
  dominant: ExecutionCostComponent | string | null;
  divergenceId: number;
  routeId: number | null;
  investigationId: number | null;
  routeState: ExecutionRouteState | string | null;
  knownAtUtc: string;
  executionDeterioration?: boolean;
  brokenInput?: boolean;
}

export interface ExecutionStatus {
  platformEnabled: boolean;
  workerEnabled: boolean;
  enabled: boolean;
  source: string;
  captureEnabled: boolean;
  captureBreakerOpen: boolean;
  outboxPending: number;
  outboxParked: number;
  captures: number;
  chains: number;
  divergences: number;
  openRoutes: number;
  latestChainKnownAtUtc: string | null;
  dataLimitations: string[];
  /** The organisation's materiality bars in effect now (feat/ri f70d554c1). */
  thresholds?: MaterialityBars | null;
  /** UX gaps 2026-12-23 (backlog age): when the oldest still-pending capture was staged (null = nothing pending). */
  outboxOldestPendingAtUtc?: string | null;
  /** Its age in whole seconds at `atUtc` (null = nothing pending). */
  outboxBacklogAgeSeconds?: number | null;
  /** The instant the engine read the status (the age is measured to it). */
  atUtc?: string | null;
}

/** `ReplaySide`. `costByComponent` is keyed by component NAME. */
export interface ReplaySide {
  label: string;
  decisions: number;
  gross: number;
  cost: number;
  net: number;
  costByComponent: Record<string, number>;
}

export interface ReplayComponentDelta {
  component: ExecutionCostComponent | string;
  earlier: number;
  updated: number;
  delta: number;
  shareOfNetChange: number | null;
}

export interface CostReplayResult {
  earlier: ReplaySide;
  updated: ReplaySide;
  netChange: number;
  costChange: number;
  components: ReplayComponentDelta[];
  exactlyDecomposed: boolean;
  excludedDecisions: string[];
  limitations: string[];
}

/** `CostReplayReport` (`POST replays/cost-assumptions`, smx.read — writes nothing). */
export interface CostReplayReport {
  strategyId: number;
  symbol: string;
  fromUtc: string;
  toUtc: string;
  earlierSource: string;
  updatedSource: string;
  earlierKeys: string[];
  updatedKeys: string[];
  replay: CostReplayResult;
  unit: string;
  chainsConsidered: number;
  notes: string[];
}

/** `ReplayExecutionCostsQuery` body. `earlierBacktestRunId` null = the chains' own assumption; `updated…` null = realised costs. */
export interface CostReplayRequest {
  strategyId: number;
  symbol: string;
  from: string | null;
  to: string | null;
  earlierBacktestRunId: number | null;
  updatedBacktestRunId: number | null;
  asOf: string | null;
}

/** `ExecutionPassResult` (`POST admin/analyse`, smx.admin). */
export interface ExecutionPassResult {
  capturesRecorded: number;
  chains: { examined: number; written: number; unchanged: number };
  divergences: {
    analysed: number;
    written: number;
    routed: number;
    stopped: number;
    reopened: number;
  } | null;
  total?: number;
}

export interface ChainQuery {
  strategyId?: number | null;
  tradingAccountId?: number | null;
  symbol?: string | null;
  outcome?: string | null;
  /** `paper` (demo broker accounts) | `live`; omitted = both; anything else is `-11`. */
  venue?: 'paper' | 'live' | null;
  from?: string | null;
  to?: string | null;
  asOf?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

export interface DivergenceQuery {
  strategyId?: number | null;
  symbol?: string | null;
  classification?: string | null;
  latestOnly?: boolean | null;
  /** `paper` | `live`; omitted = both (UX gaps 2026-12-23). */
  venue?: 'paper' | 'live' | null;
  asOf?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

export interface RouteQuery {
  strategyId?: number | null;
  state?: string | null;
  /** `paper` | `live`; omitted = both (UX gaps 2026-12-23). */
  venue?: 'paper' | 'live' | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

export interface DecompositionQuery {
  symbol: string;
  paper?: boolean;
  from?: string | null;
  to?: string | null;
  asOf?: string | null;
}
