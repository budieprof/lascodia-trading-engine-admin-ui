/**
 * Wire shapes of the engine's trading-account swap policy (B3, 2026-12-16; `TradingAccountSwapPolicyController`,
 * `TradingAccounts/SwapPolicy/AccountSwapPolicyDtos.cs`). How an account is really charged overnight swap: Standard
 * (what its symbol spec reports), SwapFree (nothing) or Custom (per-symbol overrides). Backtests, paper trading and swap
 * estimates charge an account through it; changing it retires the backtest evidence it changes. Detection proposes a
 * policy from the account's own fills; an operator confirms or dismisses it — the engine never applies one itself.
 * Reads `accounts.read`, changes `accounts.manage` (audited).
 */

export type SwapPolicyKind = 'Standard' | 'SwapFree' | 'Custom';

/** A Custom policy's swap for one symbol, in the unit of that symbol's spec (points for a points swap). */
export interface AccountSwapOverride {
  symbol: string;
  /** Long swap per lot per night, broker sign (negative = charged; 0 = free). */
  swapLong: number;
  /** Short swap per lot per night, broker sign. */
  swapShort: number;
}

/** Per symbol and side: positions held across rollovers, the spec's swap and what was posted. */
export interface SwapEvidenceRow {
  symbol: string;
  /** `Long` or `Short`. */
  side: string;
  specSwap: number | null;
  specUnit: string | null;
  specSource: string | null;
  positions: number;
  /** Rollover nights held (a triple-swap rollover counts 3). */
  rolloverNights: number;
  zeroSwapPositions: number;
  nonZeroSwapPositions: number;
  /** Swap the broker posted, account currency. */
  realisedSwap: number;
  /** What the spec implies, account currency — only when no conversion is needed; null otherwise. */
  specImpliedSwap: number | null;
  /** `SwapFree`, `Standard`, `Mixed` or `Uninformative`. */
  verdict: string;
}

/** `Pending`, `Confirmed`, `Dismissed` or `Superseded`. */
export type SwapSuggestionStatus = 'Pending' | 'Confirmed' | 'Dismissed' | 'Superseded' | string;

export interface AccountSwapPolicySuggestion {
  id: number;
  tradingAccountId: number;
  suggestedPolicy: SwapPolicyKind | string;
  suggestedOverrides: AccountSwapOverride[];
  policyAtDetection: string;
  summary: string;
  positionsCompared: number;
  status: SwapSuggestionStatus;
  detectedAtUtc: string;
  decidedAtUtc: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
  evidence: SwapEvidenceRow[];
}

export interface AccountSwapPolicy {
  tradingAccountId: number;
  accountName: string;
  /** The broker login. */
  accountLogin: string;
  brokerServer: string;
  brokerName: string;
  accountType: string;
  isActive: boolean;
  policy: SwapPolicyKind | string;
  /** True when no policy was ever set (the account pays what its spec reports). */
  isDefault: boolean;
  overrides: AccountSwapOverride[];
  note: string | null;
  sourceSuggestionId: number | null;
  updatedAtUtc: string | null;
  updatedBy: string | null;
  /** The newest pending suggestion, if any (never applied until confirmed). */
  pendingSuggestion: AccountSwapPolicySuggestion | null;
  /** The values `policy` accepts. */
  policyOptions: string[];
}

/** `Stored`, `Refreshed`, `NoChange` or `Inconclusive`. */
export type SwapDetectionOutcome = 'Stored' | 'Refreshed' | 'NoChange' | 'Inconclusive' | string;

export interface SwapPolicyDetection {
  tradingAccountId: number;
  currentPolicy: string;
  /** The policy the evidence points to; null when inconclusive. */
  suggestedPolicy: string | null;
  suggestedOverrides: AccountSwapOverride[];
  conclusive: boolean;
  positionsCompared: number;
  summary: string;
  fromUtc: string;
  toUtc: string;
  evidence: SwapEvidenceRow[];
  outcome: SwapDetectionOutcome;
  /** The pending suggestion stored or refreshed; null otherwise. */
  suggestionId: number | null;
}

/** Body of `PUT trading-account/{id}/swap-policy`. */
export interface SetAccountSwapPolicyBody {
  policy: SwapPolicyKind;
  /** Custom only. */
  overrides?: AccountSwapOverride[] | null;
  note?: string | null;
}

/** Body of `POST trading-account/{id}/swap-policy/detect`. */
export interface DetectSwapPolicyBody {
  /** Days of closed positions to read (default 180, 1–3650). */
  lookbackDays?: number | null;
  /** Positions held across rollovers needed for a verdict (default 3, 1–1000). */
  minPositions?: number | null;
}

/** Nested `filter` of `POST trading-account/swap-policy/list`. */
export interface AccountSwapPolicyFilter {
  pendingOnly?: boolean | null;
  brokerServer?: string | null;
}

/** An answer with the engine's message kept (the swap-policy writes explain what they retired). */
export interface WithMessage<T> {
  data: T;
  message: string | null;
}
