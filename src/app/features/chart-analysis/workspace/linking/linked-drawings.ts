/**
 * C14 (P1-LINK): which drawings a linked chart shows from the chart they were drawn on ("synchronised drawings").
 *
 * Drawings live in chart space ({ time, price }) and belong to an instrument, so a drawing means the same thing on
 * another chart of the SAME instrument at any interval. A drawing is shown on a linked chart only when it is
 * compatible there; every drawing left out has its reason in words. Shown copies are the same records, read only:
 * nothing here changes a drawing's time, price, id or anything else.
 */
import { isShownOn } from '../../drawings/drawing-ops';
import type { Drawing, DrawingKind } from '../../drawings/model';
import { behaviorFor } from '../../drawings/tools/registry';
import { instrumentKey } from '../instrument-key';

/** Position tools can stage an order ("Stage…"): they stay on the chart they were drawn on. */
const TRADE_LINKED_KINDS: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
  'long-position',
  'short-position',
]);

export type DrawingSkipReason =
  | 'other-instrument'
  | 'transient'
  | 'screen-anchored'
  | 'study-pane'
  | 'trade-linked'
  | 'not-on-interval';

export const DRAWING_SKIP_WORDS: Readonly<Record<DrawingSkipReason, string>> = {
  'other-instrument': 'drawn on another instrument: its prices mean nothing here',
  transient: 'a measurement: never kept or shared',
  'screen-anchored': "pinned to a place on its own chart's screen, not to a time and price",
  'study-pane': 'drawn in a study pane of its own chart',
  'trade-linked': 'a position tool: it stays on the chart it can stage an order from',
  'not-on-interval': 'hidden on this interval by its Visibility settings',
};

export interface LinkedDrawingsTarget {
  /** The linked chart's symbol and interval. */
  symbol: string;
  resolution: string;
}

export interface LinkedDrawings {
  /** The drawings the linked chart shows, in the source order. Same objects; read only. */
  shown: readonly Drawing[];
  /** The drawings left out, each with its reason. */
  skipped: ReadonlyArray<{ id: string; reason: DrawingSkipReason; words: string }>;
  /** A line for the linked chart's legend or title, or null when there is nothing to say. */
  summary: string | null;
}

/** Why a drawing cannot show on the target chart, or null when it can. */
export function drawingSkipReason(
  d: Drawing,
  target: LinkedDrawingsTarget,
  keyOf: (symbol: string) => string = instrumentKey,
): DrawingSkipReason | null {
  const behavior = behaviorFor(d.kind);
  if (behavior?.transient) return 'transient';
  if (keyOf(d.symbol) !== keyOf(target.symbol)) return 'other-instrument';
  if (behavior?.screenAnchored) return 'screen-anchored';
  if (d.pane) return 'study-pane';
  if (TRADE_LINKED_KINDS.has(d.kind)) return 'trade-linked';
  if (!isShownOn(d, target.resolution)) return 'not-on-interval';
  return null;
}

/**
 * The source chart's drawings as a linked chart shows them. Off (`enabled` false), unlinked or in another group:
 * none, and the summary says why.
 */
export function linkedDrawings(
  drawings: readonly Drawing[],
  target: LinkedDrawingsTarget,
  link: { enabled: boolean; sameGroup: boolean },
  keyOf: (symbol: string) => string = instrumentKey,
): LinkedDrawings {
  if (!link.sameGroup) return { shown: [], skipped: [], summary: null };
  if (!link.enabled)
    return { shown: [], skipped: [], summary: 'Drawing sync is off for this link group.' };
  const shown: Drawing[] = [];
  const skipped: Array<{ id: string; reason: DrawingSkipReason; words: string }> = [];
  for (const d of drawings) {
    const reason = drawingSkipReason(d, target, keyOf);
    if (reason) skipped.push({ id: d.id, reason, words: DRAWING_SKIP_WORDS[reason] });
    else shown.push(d);
  }
  let summary: string | null;
  const instrumentSkips = skipped.filter((s) => s.reason === 'other-instrument').length;
  if (drawings.length === 0) summary = 'No drawings to synchronise.';
  else if (instrumentSkips === drawings.length)
    summary = `No synchronised drawings: they are on another instrument than ${target.symbol}.`;
  else {
    const own = drawings.length - instrumentSkips;
    const left = own - shown.length;
    summary =
      `${shown.length} synchronised drawing${shown.length === 1 ? '' : 's'} (read only)` +
      (left > 0 ? `; ${left} not shown here` : '') +
      '.';
  }
  return { shown, skipped, summary };
}

/** Whether a drawing shown on a linked chart can be edited there: never. Edits happen on the chart it belongs to. */
export function linkedDrawingEditable(): false {
  return false;
}
