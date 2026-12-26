/**
 * C19 · compare alternative exits — the engine's `alpha-lab/exit-replays` contract (engine feat/lab-exit-replay
 * 0eb423c60, AlphaLabExitReplayDto, `lab-exit-rule/1`, `lab-exit-replay-result/1`). Research only: a replay is an
 * engine evaluation recorded as a lab trial; the chart computes no alternative itself.
 */

/** One catalogue block of a rule, with its parameters as the catalogue defines them. */
export interface ExitRuleBlock {
  catalogueKey: string;
  parameters: Record<string, unknown>;
}

/** `lab-exit-rule/1`. A null stop keeps the trade's own stop. */
export interface ExitRule {
  stop: ExitRuleBlock | null;
  exits: ExitRuleBlock[];
  keepTarget: boolean;
}

/** Exactly one of `positionId` / `paperExecutionId`. */
export interface ExitReplayRequest {
  positionId?: number;
  paperExecutionId?: number;
  proposedRule: ExitRule;
  investigationId?: number;
}

/** One leg's outcome: the recorded trade, the control replay of the original rule, or the proposed rule. */
export interface ExitReplayOutcome {
  source: 'recorded' | 'replayed' | string;
  entryUtc: string | null;
  entryPrice: number | null;
  exitUtc: string | null;
  exitPrice: number | null;
  exitReason: string | null;
  exitComment: string | null;
  lots: number | null;
  netPnl: number | null;
  grossPnl: number | null;
  commission: number | null;
  swap: number | null;
  r: number | null;
  initialStop: number | null;
  finalStop: number | null;
  takeProfit: number | null;
  bars: number | null;
  /** Still open at the 500-bar horizon. */
  censored: boolean;
}

export interface ExitReplayDelta {
  exitShiftMinutes: number | null;
  netPnl: number | null;
  r: number | null;
  netPnlVersusControl: number | null;
  rVersusControl: number | null;
}

export interface ExitReplayLaterTrade {
  subjectKind: string;
  id: number;
  direction: string;
  entryUtc: string;
  exitUtc: string | null;
  netPnl: number | null;
  change: 'NotEntered' | 'Reverses' | string;
  reason: string | null;
}

export interface ExitReplaySubject {
  kind: string;
  id: number;
  strategyId: number | null;
  tradingAccountId: number | null;
  symbol: string;
  timeframe: string;
  direction: string;
  lots: number | null;
  initialStop: number | null;
  takeProfit: number | null;
  riskDistance: number | null;
}

/** `lab-exit-replay-result/1`. */
export interface ExitReplayResult {
  schema: string;
  subject: ExitReplaySubject;
  original: ExitReplayOutcome | null;
  control: ExitReplayOutcome | null;
  proposed: ExitReplayOutcome | null;
  delta: ExitReplayDelta | null;
  laterTrades: ExitReplayLaterTrade[];
  freedInterval: { fromUtc: string; toUtc: string } | null;
  legFailures: { leg: string; failure: string }[];
  limitations: string[];
  engineNotes: string[];
  costModelKey: string | null;
  proposedSourceHash: string | null;
  controlSourceHash: string | null;
  reversedAtUtc: string | null;
}

/** `AlphaLabExitReplayDto`. */
export interface ExitReplayDto {
  id: number;
  investigationId: number | null;
  subjectKind: 'Position' | 'PaperExecution' | string;
  subjectId: number;
  strategyId: number | null;
  tradingAccountId: number | null;
  symbol: string;
  timeframe: string;
  status: 'Completed' | 'Failed' | string;
  failure: string | null;
  trialId: number | null;
  rule: ExitRule;
  ruleHash: string;
  windowFromUtc: string | null;
  windowToUtc: string | null;
  computeSeconds: number | null;
  createdAtUtc: string;
  /** The same trade and rule were replayed before: this is the stored replay. */
  existing: boolean;
  result: ExitReplayResult | null;
}
