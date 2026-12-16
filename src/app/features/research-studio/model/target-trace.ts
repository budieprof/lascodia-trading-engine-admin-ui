/**
 * The engine's trace of one decision (W11c `POST studies/{id}/target-preview` with `take: 1`): the bar inspector
 * reads it for the selected bar and the inspection merges it (`inspectBar(ctx, i, trace)`). The trace is the ONLY
 * source of entry, barriers, ATR, resolution bar, path, costs and per-input availability — nothing is reconstructed.
 */
import type { StudioTiming, TargetInputAvailability, TargetTrace } from '../types/data.types';
import { engineUtcMs } from './studio-format';

export type TraceStatus = 'idle' | 'loading' | 'engine' | 'unavailable';

/** The trace row of the inspected decision (anchor = the decision time, i.e. the bar's close), or null. */
export function traceForDecision(
  rows: readonly TargetTrace[] | null | undefined,
  decisionUtc: string,
): TargetTrace | null {
  const ms = engineUtcMs(decisionUtc) ?? NaN;
  return rows?.find((r) => (engineUtcMs(r.anchorUtc) ?? NaN) === ms) ?? null;
}

/** Why no trace is shown, in one sentence (never a fallback: the inspector shows the preview's outcome only). */
export function traceUnavailableText(reason: string | null): string {
  return reason
    ? `The engine's trace of this decision is unavailable (${reason}): only the preview's outcome and net R are shown.`
    : "The engine's trace of this decision is unavailable: only the preview's outcome and net R are shown.";
}

const KIND_LABEL: Record<string, string> = {
  bar: 'Bar',
  feature: 'Feature',
  sideInput: 'Side input',
  context: 'Context series',
};

export function inputKindLabel(kind: string): string {
  return KIND_LABEL[kind] ?? kind;
}

/**
 * An input's state as the run reads it: `closed` / `value` = usable; `na` = the feature is not available on this bar;
 * side-input and context states are the engine's (`NoFactYet`, `Stale`, `Ambiguous`, `Fresh`, `Fallback`, …).
 */
export function inputUsable(i: TargetInputAvailability): boolean {
  return ['closed', 'value', 'Value', 'Fresh', 'Fallback'].includes(i.state);
}

/** True when the input became available after the decision — never expected (the engine lists none); flagged loudly. */
export function availableAfterDecision(i: TargetInputAvailability, decisionUtc: string): boolean {
  return (
    !!i.availableAtUtc && (engineUtcMs(i.availableAtUtc) ?? NaN) > (engineUtcMs(decisionUtc) ?? NaN)
  );
}

/** The over-budget sentence for a §5 timing (null when within budget). */
export function overBudgetText(t: StudioTiming | null | undefined, what: string): string | null {
  if (!t?.overBudget) return null;
  return `${what} took ${Math.round(t.serverMilliseconds)} ms against a ${Math.round(t.budgetMilliseconds)} ms budget${
    t.ifOverBudget === 'asynchronousPreview'
      ? ' — the engine asks for an asynchronous preview: the answer may lag your edits'
      : t.ifOverBudget === 'keepPreviousWithStaleBadge'
        ? ' — the previous result is kept and marked stale'
        : ''
  } (trace ${t.traceId}).`;
}

/** A late answer for an older draft is dropped (the engine echoes `draftVersion`). */
export function isLateAnswer(echoed: number | null | undefined, current: number): boolean {
  return echoed != null && echoed !== current;
}
