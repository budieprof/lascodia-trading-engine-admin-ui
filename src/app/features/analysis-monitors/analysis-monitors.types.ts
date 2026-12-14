/**
 * Shapes for the analysis-monitor cockpit.
 *
 * Mirrors `MarketDataController`'s `analysis-monitors/board` +
 * `analysis-monitors/{id}` endpoints (engine:
 * `Application/MarketData/Queries/AnalysisMonitors/`). `AnalysisMonitorDto`
 * itself lives in `@core/api/api.types` because the chat strip shares it.
 */

/** Fleet roll-up rendered as the cockpit's KPI strip. */
export interface AnalysisMonitorBoardCounters {
  active: number;
  paused: number;
  triggered: number;
  expired: number;
  cancelled: number;
  invalidated: number;
  error: number;
  /** Active monitors armed by the patient-hunter sweep rather than an operator. */
  activeHunter: number;
  /** Active monitors that spend an LLM call per evaluation window. */
  activeLlmAssisted: number;
  firedLast24h: number;
  expiringWithin1h: number;

  /** Seconds since the most recently checked Active monitor was evaluated. */
  workerLastCheckSeconds?: number | null;
  /** Seconds since the LEAST recently checked Active monitor was evaluated. */
  workerStalestCheckSeconds?: number | null;
  /**
   * Active monitors overdue against THEIR OWN cadence — deterministic ones are
   * checked every worker loop, LLM-judged ones only every `minEvalIntervalSeconds`.
   */
  workerOverdueCount: number;
  /**
   * True when Active monitors exist and every one of them is overdue.
   * The distinction that matters most on this page: a monitor reading "Active"
   * is only actually armed if the worker is alive to evaluate it.
   */
  workerLooksStalled: boolean;
  /** Script-vs-plain share of watches created in the last 30 days, by origin. */
  watchKindsByOrigin?: WatchKindShare[];
  /** Active Pine watches judged Degraded or Broken — they may silently never fire. */
  unhealthyScriptWatches?: number;
  /** Active Pine watches running on their plain price condition because their script broke. */
  scriptWatchesOnFallback?: number;
}

export interface WatchKindShare {
  origin: string;
  total: number;
  scriptAi: number;
  scriptSynthesized: number;
  scriptOther: number;
  plain: number;
  /** 0..1 */
  scriptShare: number;
}

/** One author's watches created in a window (`GET analysis-monitors/fire-rates`). */
export interface WatchAuthorStatsRow {
  /** operator | assistant | patient-trader | hunter | spot-watch */
  origin: string;
  /** ai | synthesized | operator | plain | unknown — or 'all' on a per-origin row. */
  scriptAuthor: string;
  created: number;
  fired: number;
  expired: number;
  pruned: number;
  invalidated: number;
  cancelled: number;
  live: number;
  fireRate?: number | null;
}

export interface WatchAuthorStatsWindow {
  days: number;
  sinceUtc: string;
  rows: WatchAuthorStatsRow[];
  byOrigin: WatchAuthorStatsRow[];
}

export interface WatchAuthorStats {
  asOfUtc: string;
  windows: WatchAuthorStatsWindow[];
}

/** One row on a monitor's timeline / the fleet activity feed. */
export interface AnalysisMonitorActivity {
  id: number;
  monitorId: number;
  /** Created | Evaluated | Fired | Suppressed | Invalidated | Expired |
   *  Cancelled | Paused | Resumed | Updated | Extended | EvalError | ManualEval */
  kind: string;
  occurredAtUtc: string;
  note?: string | null;
  fired: boolean;
  statusAfter?: string | null;
  resultLlmInvocationId?: number | null;
  /** Comma-separated signal ids filed by this fire. */
  generatedSignalIds?: string | null;
  actorUserId?: string | null;
  observedMid?: number | null;
  evaluationPath?: string | null;

  // Denormalised from the owning monitor so the feed renders in one fetch.
  symbol: string;
  timeframe: string;
  intentText?: string | null;
  origin: string;
  anchorLlmInvocationId: number;
}

export interface AnalysisMonitorBoard {
  monitors: import('@core/api/api.types').AnalysisMonitorDto[];
  counters: AnalysisMonitorBoardCounters;
  activity: AnalysisMonitorActivity[];
  totalCount: number;
  page: number;
  pageSize: number;
  asOfUtc: string;
}

/** A trade signal produced by one of this monitor's fires. */
export interface AnalysisMonitorSignal {
  id: number;
  symbol: string;
  direction: string;
  status: string;
  createdAtUtc: string;
  entryPrice?: number | null;
  stopLoss?: number | null;
  takeProfit?: number | null;
}

/** A monitor in this watch's re-arm lineage. */
export interface AnalysisMonitorLineage {
  id: number;
  status: string;
  intentText: string;
  rearmDepth: number;
  createdAtUtc: string;
  /** 'parent' | 'successor' */
  relation: string;
}

export interface AnalysisMonitorDetail {
  monitor: import('@core/api/api.types').AnalysisMonitorDto;
  timeline: AnalysisMonitorActivity[];
  signals: AnalysisMonitorSignal[];
  lineage: AnalysisMonitorLineage[];
  /** Every step the watch needs before it fires, met steps ticked (absent on older engines). */
  checklist?:
    | import('@shared/components/watch-checklist/watch-checklist.types').RecWatchChecklistDto
    | null;
  timelineTotal: number;
  includesHeartbeats: boolean;
  asOfUtc: string;
}

/** Filters the board query accepts. */
export interface AnalysisMonitorBoardFilter {
  /** Status allow-list; the pseudo-status 'Live' expands to Active + Paused. */
  statuses?: string[] | null;
  symbol?: string | null;
  origin?: string | null;
  evaluationMode?: string | null;
  search?: string | null;
  anchorLlmInvocationId?: number | null;
  /** Only the watches in this one-cancels-other group. */
  ocoGroupId?: string | null;
  activityLimit?: number;
  page?: number;
  pageSize?: number;
}

/**
 * Payload for an in-place monitor edit. Omitted fields are left alone.
 *
 * A body that changes nothing now comes back as a FAILURE rather than a no-op success — the
 * engine cannot tell "already that value" from "named a field I do not edit", and reporting the
 * second as success is what let the disarm button below look like it worked for its whole life.
 */
export interface UpdateAnalysisMonitorRequest {
  intentText?: string | null;
  trigger?: unknown;
  action?: unknown;
  /** Explicit null clears the thesis-break condition. */
  invalidation?: unknown;
  recurring?: boolean | null;
  cooldownSeconds?: number | null;
  maxTriggers?: number | null;
  minEvalIntervalSeconds?: number | null;
  reason?: string | null;
  /** Move the hard stop to this absolute instant (UTC). Mutually exclusive with expiresInHours. */
  expiresAtUtc?: string | null;
  /** Move the hard stop to this many hours FROM NOW — not "add", which is the extend endpoint. */
  expiresInHours?: number | null;
  /** Raise or lower the per-monitor dry-run flag on tier-2 actions. */
  dryRunActions?: boolean | null;
  /** Revoke tier-2 authorisation, dropping the monitor to notify-only. Disarms only, never grants. */
  revokeActionAuthorization?: boolean | null;
}

// ── Authoring: subjects, metrics, actions ───────────────────────────────────

/**
 * One metric the registry can resolve, as the explorer shows it.
 *
 * `currentValue` is what actually answers "why hasn't this fired?" — a threshold
 * looks reasonable until you see the metric reading `unavailable (no candles
 * stored yet)` beside it.
 */
export interface MonitorMetric {
  name: string;
  displayName: string;
  description: string;
  /** Provider that serves it — 'Tick', 'Candles & structure', 'Account', … */
  source: string;
  /** 'Numeric' | 'Categorical' | 'Boolean'. */
  kind: string;
  unit?: string | null;
  /** 'Free' | 'Cheap' | 'Expensive'. Free metrics are eligible for the tick fast lane. */
  cost: string;
  requiresLivePrice: boolean;
  supportsAggregation: boolean;
  aliases: string[];
  /** Operators that mean something for this metric's kind. */
  operators: string[];
  currentValue?: string | null;
  currentValueAvailable?: boolean;
}

/** One action a monitor can run when it fires. */
export interface MonitorAction {
  type: string;
  displayName: string;
  description: string;
  /** 0 notify, 1 propose, 2 state-changing. */
  tier: number;
  tierName: string;
  subjectKinds: string[];
}

/** What can be asked about a subject, plus the action catalogue. */
export interface MonitorMetricCatalogue {
  subjectKind: string;
  subjectRef?: string | null;
  subjectKinds: string[];
  metrics: MonitorMetric[];
  actions: MonitorAction[];
}

// ── Preview (historical replay) ─────────────────────────────────────────────

/** One moment a replayed spec would have fired. */
export interface MonitorPreviewFire {
  atUtc: string;
  note: string;
  mid?: number | null;
}

/**
 * What replaying a candidate spec over history found.
 *
 * `fireCount === 0` on a watch the operator expected to be busy is the single
 * most important signal here: it means the condition cannot work, which is
 * otherwise indistinguishable from a market that has not moved yet.
 */
export interface MonitorPreviewResult {
  explanation: string;
  errors: string[];
  warnings: string[];
  samplesEvaluated: number;
  fromUtc?: string | null;
  toUtc?: string | null;
  fires: MonitorPreviewFire[];
  fireCount: number;
  unresolvableSamples: number;
  meanHoursBetweenFires?: number | null;
  /** Plain-language read of the result. */
  verdict: string;
}

/** Payload for POST analysis-monitors/preview. */
export interface MonitorPreviewRequest {
  triggerSpecJson?: string;
  subjectKind?: string;
  subjectRef?: string;
  symbol?: string;
  timeframe?: string;
  lookbackDays?: number;
  cooldownSeconds?: number;
}

// ── Create ─────────────────────────────────────────────────────────────────

/** Tier-2 authorisation supplied when creating a state-changing monitor. */
export interface MonitorActionAuthorizationRequest {
  by: string;
  reason: string;
  actions: string[];
  /**
   * Opt IN to describe-only. Defaults false, so an authorised monitor acts for real —
   * the authorisation above is the deliberate act, not a second confirmation.
   */
  dryRun?: boolean;
}

/** Payload for POST analysis-monitors. */
export interface CreateMonitorRequest {
  anchorLlmInvocationId?: number | null;
  subjectKind?: string;
  subjectRef?: string;
  symbol?: string | null;
  timeframe?: string | null;
  intentText: string;
  triggerSpecJson?: string;
  actionSpecJson?: string;
  invalidationSpecJson?: string | null;
  recurring?: boolean;
  cooldownSeconds?: number;
  maxTriggers?: number;
  expiresInHours?: number;
  minEvalIntervalSeconds?: number;
  maxPriceAgeSeconds?: number;
  deliverTo?: string[];
  requiresAck?: boolean;
  ackEscalateAfterSeconds?: number;
  maxActionTier?: number;
  actionAuthorization?: MonitorActionAuthorizationRequest | null;
  llmSpendCapUsd?: number;
  /** Arms despite non-fatal lint warnings. Fatal problems are never overridable. */
  acceptWarnings?: boolean;
}

// ── Templates ──────────────────────────────────────────────────────────────

/** One declared template parameter. */
export interface MonitorTemplateParameter {
  name: string;
  label: string;
  /** 'number' | 'string' | 'symbol' | 'account' | 'percent'. */
  type: string;
  default?: string | null;
  example?: string | null;
}

/** A reusable, parameterised monitor definition. */
export interface MonitorTemplate {
  id: number;
  name: string;
  description: string;
  subjectKind: string;
  intentTemplate: string;
  triggerTemplateJson: string;
  actionTemplateJson: string;
  invalidationTemplateJson?: string | null;
  /** JSON array of MonitorTemplateParameter. */
  parametersJson: string;
  recurring: boolean;
  cooldownSeconds: number;
  maxTriggers: number;
  defaultExpiryHours: number;
  maxActionTier: number;
  /** Built-ins are re-seeded on startup: duplicate to tune one, never edit it. */
  isBuiltIn: boolean;
  builtInKey?: string | null;
  instantiationCount: number;
  createdBy?: string | null;
  createdAtUtc: string;
  /** Placeholder names actually found in the template bodies. */
  placeholders: string[];
}

/** Payload for instantiating a template across one or more subjects. */
export interface InstantiateTemplateRequest {
  subjectRefs: string[];
  parameters: Record<string, string>;
  timeframe?: string | null;
  expiresInHours?: number | null;
  anchorLlmInvocationId?: number | null;
  deliverTo?: string[] | null;
  acceptWarnings?: boolean;
}

/** What a fan-out produced. Partial success is normal and reported. */
export interface MonitorInstantiationResult {
  monitorGroupId: string;
  created: import('@core/api/api.types').AnalysisMonitorDto[];
  /** Subjects that could not be armed, and why. */
  failures: string[];
}

// ── Fleet analytics (GET analysis-monitors/insights) ────────────────────────

export interface MonitorInsightTotals {
  /** Watches armed in the window — the cohort every rate is measured on. */
  created: number;
  /** Fire events in the window (a recurring watch can fire many times). */
  fires: number;
  invalidated: number;
  expired: number;
  cancelled: number;
  evalErrors: number;
  /** Cohort watches that have finished. */
  ended: number;
  firedAtLeastOnce: number;
  /** Share of FINISHED cohort watches that fired at least once; null when none finished. */
  fireRate?: number | null;
  medianHoursToFire?: number | null;
  p75HoursToFire?: number | null;
  medianLifeHours?: number | null;
  llmSpendUsd: number;
}

export interface MonitorInsightDaily {
  dateUtc: string;
  created: number;
  fired: number;
  invalidated: number;
  expired: number;
  cancelled: number;
  evalErrors: number;
}

export interface MonitorSymbolInsight {
  symbol: string;
  live: number;
  created: number;
  fires: number;
  invalidated: number;
  expired: number;
  cancelled: number;
  ended: number;
  firedAtLeastOnce: number;
  fireRate?: number | null;
  medianHoursToFire?: number | null;
  signalsFiled: number;
  closedTrades: number;
  netPnl: number;
  lastFiredAtUtc?: string | null;
}

export interface MonitorSegmentInsight {
  /** 'origin' | 'mode' | 'kind'. */
  dimension: string;
  key: string;
  created: number;
  ended: number;
  firedAtLeastOnce: number;
  invalidated: number;
  fireRate?: number | null;
  medianHoursToFire?: number | null;
}

export interface MonitorCount {
  key: string;
  count: number;
}

export interface MonitorTradeInsight {
  signalsFiled: number;
  executed: number;
  rejected: number;
  expired: number;
  pending: number;
  openTrades: number;
  closedTrades: number;
  wins: number;
  losses: number;
  winRate?: number | null;
  netPnl: number;
  avgWin?: number | null;
  avgLoss?: number | null;
  profitFactor?: number | null;
}

export interface MonitorInsights {
  days: number;
  fromUtc: string;
  asOfUtc: string;
  totals: MonitorInsightTotals;
  daily: MonitorInsightDaily[];
  bySymbol: MonitorSymbolInsight[];
  segments: MonitorSegmentInsight[];
  /** fireHeatmap[weekday 0=Mon][hour UTC]. */
  fireHeatmap: number[][];
  timeToFire: MonitorCount[];
  verdicts: MonitorCount[];
  eventKinds: MonitorCount[];
  trades: MonitorTradeInsight;
}
