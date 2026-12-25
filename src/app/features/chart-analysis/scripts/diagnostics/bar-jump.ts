import type { PineRunResult } from '@shared/pine-chart/model/pine-outputs.types';
import type { ChartScriptResult, ChartTrade } from '../chart-script.model';
import type { RepaintFinding } from '../realtime-truth';

/**
 * C25: the bar a Pine diagnostic points at — a runtime error, a Strategy Tester trade, a repaint — as the chart
 * pans to it (the page's `focusBar(timeMs)`, which the Pine Logs already use). Pure: it reads the run, never changes
 * it. Every case that cannot be jumped to says why in words; none is a silent no-op.
 *
 * No look-ahead (TRACK-RULES, NFR-CH09): in Bar Replay a bar after the head is not offered. The jump would show
 * nothing, and its time alone tells the operator what is still to come.
 */

/** Whether a bar can be jumped to. */
export type BarJumpState = 'ok' | 'after-head' | 'not-in-run' | 'no-bar';

export interface BarJump {
  state: BarJumpState;
  /** The run's bar_index; null when the diagnostic names no bar. */
  barIndex: number | null;
  /** The bar's open, Unix ms UTC; null when the run does not hold the bar (or it is after the head). */
  timeMs: number | null;
  /** Why it cannot be jumped to; null when it can. */
  reason: string | null;
}

export const NO_BAR_COMPILE =
  'A compile error stops the script before any bar runs: there is no bar to show.';
export const NO_BAR_RUNTIME = 'The engine did not say which bar the error happened on.';
export const AFTER_HEAD =
  'This bar is after the Bar Replay head: move the head forward to show it.';
export const NOT_IN_RUN = 'This bar is not in the bars the run returned.';

/** The open (Unix ms) of bar `barIndex` of a run: from its output window, else from its bars. Null if not held. */
export function barTimeOf(
  run: PineRunResult | null | undefined,
  barIndex: number | null | undefined,
): number | null {
  if (!run || typeof barIndex !== 'number' || !Number.isFinite(barIndex)) return null;
  const o = run.outputs?.bars;
  if (o) {
    const slot = barIndex - o.firstIndex;
    if (slot >= 0 && slot < o.times.length) {
      const t = o.times[slot];
      if (Number.isFinite(t)) return t;
    }
  }
  // No output window (a run that failed before exporting): a full run's bars start at bar_index 0.
  const first = o?.firstIndex ?? 0;
  const bar = run.bars[barIndex - first];
  return bar && Number.isFinite(bar.t) ? bar.t : null;
}

/**
 * The jump to bar `barIndex` of `run`. `replayHead` is the open (Unix ms) of the last bar Bar Replay shows; null or
 * absent outside replay. `noBarReason` is what to say when there is no bar index.
 */
export function barJump(
  run: PineRunResult | null | undefined,
  barIndex: number | null | undefined,
  replayHead: number | null = null,
  noBarReason = NO_BAR_RUNTIME,
): BarJump {
  if (typeof barIndex !== 'number' || !Number.isFinite(barIndex) || barIndex < 0)
    return { state: 'no-bar', barIndex: null, timeMs: null, reason: noBarReason };
  return atTime(barIndex, barTimeOf(run, barIndex), replayHead);
}

function atTime(
  barIndex: number | null,
  timeMs: number | null,
  replayHead: number | null,
): BarJump {
  if (timeMs === null) return { state: 'not-in-run', barIndex, timeMs: null, reason: NOT_IN_RUN };
  if (replayHead !== null && timeMs > replayHead)
    return { state: 'after-head', barIndex, timeMs: null, reason: AFTER_HEAD };
  return { state: 'ok', barIndex, timeMs, reason: null };
}

// ── Errors ───────────────────────────────────────────────────────────────────────────────────

/** A failed run's way back to the source and the chart. */
export interface ErrorJump {
  message: string;
  kind: 'compile' | 'runtime';
  /** Where the editor opens; null when the failure has no position or is in an imported library. */
  line: { line: number; column: number } | null;
  /** Why the editor cannot open the failure; null when it can. */
  lineReason: string | null;
  bar: BarJump;
}

/** The jumps of a failed run (the chip's "Line N", the editor's error row); null when the run did not fail. */
export function errorJump(
  result: ChartScriptResult | null | undefined,
  replayHead: number | null = null,
): ErrorJump | null {
  if (!result?.error) return null;
  const compile = result.diagnostics.some((d) => d.severity === 'error');
  const rt = compile ? null : (result.run?.runtimeError ?? null);
  const unit = result.errorUnit;
  const lineReason = unit
    ? `The failure is in the imported library ${unit}, not in this script: the editor cannot open it there.`
    : result.errorAt
      ? null
      : 'The engine did not say where in the source the failure is.';
  return {
    message: result.error,
    kind: compile ? 'compile' : 'runtime',
    line: unit ? null : result.errorAt,
    lineReason,
    bar: compile
      ? { state: 'no-bar', barIndex: null, timeMs: null, reason: NO_BAR_COMPILE }
      : barJump(result.run, rt?.barIndex ?? null, replayHead, NO_BAR_RUNTIME),
  };
}

/**
 * The bar of an editor error row (`editorReport`'s runtime error, a diagnostic at `line`): the runtime error's bar
 * when the row is that error, else null — a compile diagnostic has no bar.
 */
export function editorErrorBar(
  result: ChartScriptResult | null | undefined,
  line: number,
  replayHead: number | null = null,
): BarJump | null {
  const rt = result?.run?.runtimeError;
  if (!rt || result?.diagnostics.some((d) => d.severity === 'error')) return null;
  const rtLine = rt.line && rt.line > 0 ? rt.line : 1;
  if (rtLine !== line) return null;
  return barJump(result?.run, rt.barIndex ?? null, replayHead, NO_BAR_RUNTIME);
}

// ── Strategy Tester trades ───────────────────────────────────────────────────────────────────

export interface TradeJump {
  number: number;
  entry: BarJump;
  /** Null for an open trade (it has not exited). */
  exit: BarJump | null;
  /** An open trade: words for its missing exit. */
  exitNote: string | null;
}

/**
 * The entry and exit bars of a List of trades row. The report's bar indexes are used when it has them; else the
 * row's own times (chart seconds) are matched to the run's bars. Neither is ever changed.
 */
export function tradeJump(
  trade: ChartTrade,
  result: ChartScriptResult | null | undefined,
  replayHead: number | null = null,
): TradeJump {
  const row = result?.strategy?.report.trades.find((t) => t.number === trade.number) ?? null;
  const run = result?.run ?? null;
  const side = (barIndex: number | null | undefined, seconds: number | null): BarJump => {
    if (typeof barIndex === 'number' && Number.isFinite(barIndex)) {
      const j = barJump(run, barIndex, replayHead);
      if (j.state !== 'not-in-run' || seconds === null) return j;
    }
    if (seconds === null)
      return { state: 'no-bar', barIndex: null, timeMs: null, reason: NOT_IN_RUN };
    return atTime(
      barIndexAt(run, seconds * 1000),
      barTimeAtOrBefore(run, seconds * 1000),
      replayHead,
    );
  };
  const exit = trade.isOpen ? null : side(row?.exitBarIndex, trade.exitTime);
  return {
    number: trade.number,
    entry: side(row?.entryBarIndex, trade.entryTime),
    exit,
    exitNote: trade.isOpen ? 'Open trade: it has not exited yet.' : null,
  };
}

/** The bar of the run that holds `ms` (opens at or before it), or null when the run's bars do not reach it. */
function barSlotAtOrBefore(run: PineRunResult | null, ms: number): number | null {
  const times = run?.outputs?.bars.times ?? run?.bars.map((b) => b.t) ?? [];
  if (!times.length || ms < times[0]) return null;
  let lo = 0;
  let hi = times.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (times[mid] <= ms) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function barTimeAtOrBefore(run: PineRunResult | null, ms: number): number | null {
  const slot = barSlotAtOrBefore(run, ms);
  if (slot === null) return null;
  return run?.outputs?.bars.times[slot] ?? run?.bars[slot]?.t ?? null;
}

function barIndexAt(run: PineRunResult | null, ms: number): number | null {
  const slot = barSlotAtOrBefore(run, ms);
  return slot === null ? null : slot + (run?.outputs?.bars.firstIndex ?? 0);
}

// ── Repaints ─────────────────────────────────────────────────────────────────────────────────

/** The bar a "Repaints" finding (`detectRepaint`) names: the closed bar whose value changed. */
export function repaintJump(finding: RepaintFinding, replayHead: number | null = null): BarJump {
  return atTime(finding.barIndex, finding.barTime, replayHead);
}
