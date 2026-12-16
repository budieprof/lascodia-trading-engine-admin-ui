/**
 * The bar inspector's target, with the ENGINE's trace as the authority (W4 `POST studies/{id}/target-preview`,
 * `StudyTargetEngine.Trace`): anchor (= the decision time, the bar's close), earliest entry, entry price, barriers,
 * event level, expiry, price path, outcome, label/class, value, net R, reason, final observation (resolution time) and
 * the cost breakdown all come from the engine when it answered for this decision. The browser reconstruction
 * (`bar-inspector.ts`) is kept ONLY for what the engine does not send — the ATR value and per-input availability times
 * (preview response gap) — and as a flagged fallback when no trace is available (older engine, refused or failed call,
 * a trace for another decision).
 */
import type { BarInspection } from './bar-inspector';
import { TIMEFRAME_MS } from './bar-inspector';
import type { TargetCostBreakdown, TargetPathPoint, TargetTrace } from '../types/data.types';

export type Provenance = 'engine' | 'reconstructed';

export type TraceStatus = 'idle' | 'loading' | 'engine' | 'unavailable';

export interface InspectedTarget {
  /** Where the barrier / entry / path figures come from. */
  source: 'engine' | 'reconstruction';
  /** Why the reconstruction is shown (null when the engine trace is shown). */
  fallbackReason: string | null;
  outcome: string;
  label: number | null;
  className: string | null;
  value: number | null;
  netR: number | null;
  reason: string | null;
  entryUtc: string | null;
  entryPrice: number | null;
  profitBarrier: number | null;
  stopBarrier: number | null;
  eventLevel: number | null;
  expiryUtc: string | null;
  resolveUtc: string | null;
  /** Preview index of the resolution bar (from the engine's final observation time when it sent one). */
  resolveIndex: number | null;
  resolveIndexProvenance: Provenance | null;
  /** The ATR is NOT in the engine's trace: always reconstructed, flagged. */
  atr: number | null;
  path: {
    openUtc: string;
    open: number;
    high: number;
    low: number;
    close: number;
    exitHigh: number | null;
    exitLow: number | null;
  }[];
  costs: TargetCostBreakdown | null;
  /** The reconstruction disagrees with the engine's outcome (only meaningful in reconstruction mode). */
  reconstructionDisagrees: boolean;
}

/** The trace row of the inspected decision (anchor = the decision time, i.e. the bar's close), or null. */
export function traceForDecision(
  rows: readonly TargetTrace[] | null | undefined,
  decisionUtc: string,
): TargetTrace | null {
  const ms = Date.parse(decisionUtc);
  return rows?.find((r) => Date.parse(r.anchorUtc) === ms) ?? null;
}

/** Preview index of the bar whose close (or open, for a final observation stamped at the open) is `utc`. */
export function previewIndexAt(
  times: readonly string[],
  timeframe: string,
  utc: string | null,
): number | null {
  if (!utc) return null;
  const ms = Date.parse(utc);
  const dur = TIMEFRAME_MS[timeframe] ?? 3_600_000;
  let i = times.findIndex((t) => Date.parse(t) + dur === ms);
  if (i < 0) i = times.findIndex((t) => Date.parse(t) === ms);
  return i >= 0 ? i : null;
}

function enginePath(path: readonly TargetPathPoint[]): InspectedTarget['path'] {
  return path.map((p) => ({
    openUtc: p.openTimeUtc,
    open: p.open,
    high: p.high,
    low: p.low,
    close: p.close,
    exitHigh: p.exitHigh,
    exitLow: p.exitLow,
  }));
}

/**
 * Merges the engine trace of the inspected decision (when it is THAT decision) with the reconstruction.
 * `traceError` names why no trace is available (shown with the flagged reconstruction).
 */
export function inspectTarget(
  b: BarInspection,
  trace: TargetTrace | null,
  ctx: { times: readonly string[]; timeframe: string },
  traceError: string | null = null,
): InspectedTarget {
  const t = b.target;
  if (trace && Date.parse(trace.anchorUtc) === Date.parse(b.decisionUtc)) {
    const resolveIndex = previewIndexAt(ctx.times, ctx.timeframe, trace.finalObservationUtc);
    return {
      source: 'engine',
      fallbackReason: null,
      outcome: trace.outcome,
      label: trace.label,
      className: trace.className,
      value: trace.value,
      netR: trace.netR,
      reason: trace.reason,
      entryUtc: trace.earliestEntryUtc,
      entryPrice: trace.entryPrice,
      profitBarrier: trace.profitBarrier,
      stopBarrier: trace.stopBarrier,
      eventLevel: trace.eventLevel,
      expiryUtc: trace.expiryUtc,
      resolveUtc: trace.finalObservationUtc,
      resolveIndex,
      resolveIndexProvenance: resolveIndex === null ? null : 'engine',
      atr: t.atr,
      path: enginePath(trace.path),
      costs: trace.costs,
      reconstructionDisagrees: false,
    };
  }
  const reason = trace
    ? `The engine answered for another decision (${trace.anchorUtc}); the browser reconstruction is shown.`
    : traceError
      ? `The engine trace is unavailable (${traceError}); the browser reconstruction is shown.`
      : 'This engine sent no trace for this decision; the browser reconstruction is shown.';
  return {
    source: 'reconstruction',
    fallbackReason: reason,
    outcome: t.outcome,
    label: t.label,
    className: null,
    value: null,
    netR: t.netR,
    reason: t.unlabelledReason,
    entryUtc: t.entryUtc,
    entryPrice: t.entryPrice,
    profitBarrier: t.profitPrice,
    stopBarrier: t.stopPrice,
    eventLevel: null,
    expiryUtc: t.horizonEndUtc,
    resolveUtc: t.resolveUtc,
    resolveIndex: t.resolveIndex,
    resolveIndexProvenance: t.resolveIndex === null ? null : 'reconstructed',
    atr: t.atr,
    path: t.path.map((p) => ({ ...p, exitHigh: null, exitLow: null })),
    costs: null,
    reconstructionDisagrees: t.matchesEngine === false,
  };
}

/** What the engine does not send in any preview answer (stated in the inspector, never hidden). */
export const ENGINE_TRACE_GAPS =
  'Not sent by this engine; reconstructed: the ATR value at the decision and per-input availability times (the preview carries neither).';
