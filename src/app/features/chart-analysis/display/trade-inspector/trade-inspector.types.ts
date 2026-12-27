import type {
  MLModelDto,
  OrderDto,
  PositionDto,
  PositionLifecycleEventDto,
  SignalRejectionEventDto,
  TradeSignalDto,
} from '@core/api/api.types';
import type { PaperChartTradeDto } from '@core/services/paper-trading.service';
import type { OrderTimingDto } from '@core/services/orders.service';
import type { ScriptParityTimeline } from '@features/scripting/api/scripting-api.types';
import type { StrategyDossier } from '@features/strategy-intelligence/dossier/types/dossier.types';
import type { ExecutionChainDetail } from '@features/strategy-intelligence/execution/types/execution.types';
import type { RegimeRecord } from '@features/strategy-intelligence/market/types/market.types';
import type { SignalStory } from '@features/trade-signals/components/signal-story/signal-story.types';
import type { PaperTrade } from '../../replay/paper-broker';
import type { TesterTradeFacts } from '../../scripts/trade-detail';

/**
 * C16–C18 full trade inspector: the wire shapes it reads (re-used from the features that own them, never re-declared),
 * the engine gaps it is built against, and the read states every section words. No Angular imports: pure.
 */

/** Why a read gave nothing. Every one is worded; none is drawn as empty, zero or neutral. */
export type UnavailableReason =
  /** The person lacks the read's permission key — nothing was requested. */
  | 'not-entitled'
  /** No engine read exists for this (an engine gap, typed below). */
  | 'engine-gap'
  /** The route answered 404: this engine does not serve it. */
  | 'not-on-engine'
  /** `-14`: another organisation's id, or research hidden from the person (indistinguishable on purpose). */
  | 'hidden'
  /** The read succeeded and the record does not exist. */
  | 'not-found'
  /** The record does not link to this (e.g. a position with no opening order). */
  | 'not-linked'
  /** The source has no such record at all (a Strategy Tester trade has no broker order). */
  | 'not-applicable'
  /** The read failed (network, refusal) — the engine's own words in `text`. */
  | 'failed';

export type ReadState<T> =
  | { readonly state: 'loading' }
  | { readonly state: 'ok'; readonly data: T }
  | { readonly state: 'unavailable'; readonly reason: UnavailableReason; readonly text: string };

export const LOADING: ReadState<never> = { state: 'loading' };

export function ok<T>(data: T): ReadState<T> {
  return { state: 'ok', data };
}

export function unavailable<T = never>(reason: UnavailableReason, text: string): ReadState<T> {
  return { state: 'unavailable', reason, text };
}

export function dataOf<T>(r: ReadState<T> | undefined): T | null {
  return r && r.state === 'ok' ? r.data : null;
}

/** Where a trade comes from. `simulation` is the Strategy Tester; `replay` is Bar Replay's browser-only paper broker. */
export type TradeSourceKind = 'account' | 'paper' | 'simulation' | 'replay';

/**
 * What the page hands the inspector: the record ids the chart already holds (never a price or a time to look a trade up
 * by) and the rows it already loaded for sources that have no engine detail read (paper chart rows, tester trades,
 * replay trades). Built from a P0 inspector record by `subjectFromRecord`.
 */
export interface TradeInspectorSubject {
  readonly source: TradeSourceKind;
  readonly symbol: string;
  /** The P0 mark id it was opened from, for focus return and "Copy ID". */
  readonly markId?: string;
  readonly accountId?: number | null;
  /** Broker accounts authorised when this chart selection was made. */
  readonly timelineAccounts?: readonly number[];
  readonly positionId?: number | null;
  readonly orderId?: number | null;
  readonly signalId?: number | null;
  readonly strategyId?: number | null;
  readonly strategyName?: string | null;
  readonly paperExecutionId?: number | null;
  /** The parity-timeline fill it was opened from. */
  readonly timelineFillId?: string | null;
  readonly paper?: PaperChartTradeDto;
  readonly tester?: TesterTradeFacts;
  readonly replay?: PaperTrade;
  /** The account's currency, as the page knows it (`trading-account/list`); null = unknown. */
  readonly accountCurrency?: string | null;
  /** Price units per pip for the symbol; null = unknown (pips are then not shown). */
  readonly pipSize?: number | null;
  readonly priceDecimals?: number;
  /** Bar Replay head (exclusive, UTC ms): nothing at or after it is shown. */
  readonly cutMs?: number;
}

// ── Engine gaps (no read exists today; the inspector is built against these and says "unavailable on this engine") ──

/**
 * GAP C17-1 — the decision record: what the strategy evaluated at the decision bar, with the observed value of each
 * condition, as it was recorded then. Nothing on the engine stores this for live or paper signals today (the signal
 * story has gates and an origin, not the strategy's conditions). Wanted: `GET trade-signal/{id}/decision` (signals.read).
 */
export interface EngineDecisionRecord {
  readonly tradeSignalId: number;
  readonly strategyId: number;
  /** The strategy revision evaluated (immutable id), as recorded at decision time. */
  readonly strategyRevisionId: string;
  readonly decidedAtUtc: string;
  readonly barTimeUtc: string;
  readonly entryConditions: readonly EngineConditionValue[];
  readonly exitConditions: readonly EngineConditionValue[];
}

export interface EngineConditionValue {
  readonly name: string;
  /** The observed value as recorded; null = not recorded (never 0). */
  readonly observed: number | string | boolean | null;
  readonly threshold: number | string | null;
  readonly passed: boolean | null;
}

/**
 * GAP C17-2 — competing signals: the other signals the same decision cycle produced or suppressed (other strategies on
 * the symbol, the arbitration's ranking). Only `POST trade-signal/list` lists signals, and the inspector may not POST.
 * Wanted: `GET trade-signal/{id}/competitors` (signals.read).
 */
export interface EngineCompetingSignal {
  readonly tradeSignalId: number;
  readonly strategyId: number;
  readonly direction: string;
  readonly status: string;
  readonly reason: string | null;
}

/**
 * GAP C16-1 — the strategy revision a live or paper trade ran on. Orders, positions and signals carry a strategy id
 * only; the SX-4 dossier's admission version known at decision time is the closest recorded evidence, and it is shown
 * as that, never as the revision. Wanted: `strategyRevisionId` on TradeSignalDto / OrderDto.
 */
export interface EngineStrategyRevisionRef {
  readonly strategyRevisionId: string;
  readonly recordedAtUtc: string;
}

/** Everything the inspector has read for one subject. Each member is independent: one failing never blanks another. */
export interface TradeEvidence {
  readonly position: ReadState<PositionDto>;
  readonly lifecycle: ReadState<readonly PositionLifecycleEventDto[]>;
  readonly order: ReadState<OrderDto>;
  readonly orderTiming: ReadState<OrderTimingDto>;
  readonly signal: ReadState<TradeSignalDto>;
  readonly story: ReadState<SignalStory>;
  readonly rejections: ReadState<readonly SignalRejectionEventDto[]>;
  readonly regime: ReadState<readonly RegimeRecord[]>;
  readonly model: ReadState<MLModelDto>;
  readonly dossier: ReadState<StrategyDossier>;
  readonly chain: ReadState<ExecutionChainDetail>;
  readonly timeline: ReadState<ScriptParityTimeline>;
  readonly decisionRecord: ReadState<EngineDecisionRecord>;
  readonly competitors: ReadState<readonly EngineCompetingSignal[]>;
}

export function emptyEvidence(): TradeEvidence {
  return {
    position: LOADING,
    lifecycle: LOADING,
    order: LOADING,
    orderTiming: LOADING,
    signal: LOADING,
    story: LOADING,
    rejections: LOADING,
    regime: LOADING,
    model: LOADING,
    dossier: LOADING,
    chain: LOADING,
    timeline: LOADING,
    decisionRecord: LOADING,
    competitors: LOADING,
  };
}

/** How a value is known. Realised, unrealised and estimated are never mixed in one figure. */
export type ValueKind = 'realised' | 'unrealised' | 'estimated' | 'intended' | 'recorded';

/** One labelled value. `missing` rows carry their reason in `value` — never an empty string or a 0. */
export interface InspectorField {
  readonly label: string;
  readonly value: string;
  readonly kind?: ValueKind;
  /** The value is absent; `value` says why. */
  readonly missing?: boolean;
  readonly note?: string;
  readonly tone?: 'pos' | 'neg';
}

export interface InspectorSection {
  readonly id: string;
  readonly title: string;
  readonly fields: readonly InspectorField[];
  /** A section-level statement (e.g. why the whole section is unavailable). */
  readonly notice?: string;
}
