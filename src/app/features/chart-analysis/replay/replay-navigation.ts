import type { Bar } from '../datafeed/candle-feed.service';
import { indexAt } from './replay-cursor';

/**
 * Where Bar Replay can jump (C23), pure: the next or previous decision or fill, a selected trade, and the live
 * viewport to come back to.
 *
 * A jump target is only read when the person asks for the jump. Nothing here reports a later target before it is
 * reached — the panel's jump buttons stay enabled whatever lies ahead, and say "none later" only after a click.
 */

/** The kinds of moment a jump goes to. */
export type JumpKind = 'decision' | 'fill';

/** The instants (UTC ms) a jump may land on, by kind. The page supplies them from the records on the chart. */
export interface JumpTargets {
  /** Strategy decisions: signals, timeline decisions, tester entries and exits. */
  decisions: readonly number[];
  /** Fills: account, closed-trade, backtest and timeline fills (not the replay's own paper fills). */
  fills: readonly number[];
}

export const NO_TARGETS: JumpTargets = Object.freeze({ decisions: [], fills: [] });

/** The first target not yet visible: at or after `until` (the cut, exclusive). Null: none later. */
export function nextTarget(times: readonly number[], until: number): number | null {
  let best: number | null = null;
  for (const t of times)
    if (Number.isFinite(t) && t >= until && (best === null || t < best)) best = t;
  return best;
}

/**
 * The last target in a bar before the head's bar (bar mode: `headIndex` whole bars shown, so the head's bar is
 * `bars[headIndex - 1]`), or strictly before `head` (tick mode, `bars` null). Null: none earlier.
 */
export function prevTarget(
  times: readonly number[],
  head: { bars: readonly Bar[]; headIndex: number } | { tick: number },
): number | null {
  let best: number | null = null;
  for (const t of times) {
    if (!Number.isFinite(t)) continue;
    const earlier =
      'tick' in head
        ? t < head.tick
        : head.bars.length > 0 && indexAt(head.bars, t) < head.headIndex;
    if (earlier && (best === null || t > best)) best = t;
  }
  return best;
}

/** Words after a jump that found nothing: fixed, so they reveal nothing about what lies ahead. */
export function noTargetWords(kind: JumpKind, dir: 1 | -1): string {
  const what = kind === 'decision' ? 'decision' : 'fill';
  return dir > 0
    ? `No later ${what} among the records on this chart.`
    : `No earlier ${what} among the records on this chart.`;
}

/** A trade picked to replay (from the inspector, the Strategy Tester's list, the timeline). */
export interface ReplayTradeSelection {
  /** Shown while it replays, e.g. "Trade #12 long". */
  label: string;
  /** Entry instant, UTC ms. */
  openedAt: number;
  /** Exit instant, UTC ms; null: still open. Replay pauses once it is passed, and never shows it ahead. */
  closedAt: number | null;
}

/** Bars shown before a replayed trade's entry. */
export const TRADE_LEAD_BARS = 20;

/**
 * Where a replayed trade starts: `lead` bars before the bar holding its entry (so the entry is not yet visible), at
 * least one bar. `before-history` when the entry is before the loaded bars (the page loads history back first).
 */
export function tradeStartIndex(
  bars: readonly Bar[],
  openedAt: number,
  lead = TRADE_LEAD_BARS,
): number | 'before-history' | null {
  if (!bars.length || !Number.isFinite(openedAt)) return null;
  if (openedAt < bars[0].time) return 'before-history';
  const entryIndex = indexAt(bars, openedAt); // the entry's bar shown as the last closed bar
  return Math.max(1, entryIndex - 1 - Math.max(0, Math.trunc(lead)));
}

/** A visible time range, UTC ms. */
export interface ViewportRange {
  fromMs: number;
  toMs: number;
}

/**
 * The live viewport replay came from. Remembered when replay starts from live (a restart inside replay keeps the
 * first one), taken once when it ends.
 */
export class LiveViewportMemory {
  private range: ViewportRange | null = null;

  /** Remember the live viewport; ignored while one is held (replay restarted inside replay) or for a bad range. */
  remember(range: ViewportRange | null | undefined): void {
    if (this.range || !range) return;
    if (
      !Number.isFinite(range.fromMs) ||
      !Number.isFinite(range.toMs) ||
      range.toMs <= range.fromMs
    )
      return;
    this.range = { fromMs: range.fromMs, toMs: range.toMs };
  }

  get held(): ViewportRange | null {
    return this.range;
  }

  /** The remembered viewport, forgotten as it is returned. */
  take(): ViewportRange | null {
    const r = this.range;
    this.range = null;
    return r;
  }

  /** Forget it (the symbol or timeframe changed: that viewport is another series'). */
  forget(): void {
    this.range = null;
  }
}
