/**
 * Re-review B2 (2026-12-16): the Final evaluation tab offered "Evaluate on the holdout…" after the family's holdout was
 * spent (the engine refused only after the confirmation). A holdout is spent per study FAMILY and symbol/timeframe: the
 * engine (`ReserveResearchHoldoutCommandHandler`) refuses a reservation whose window overlaps ANY earlier reservation of
 * the lineage on the same market, whatever its status (Reserved / Running = being spent, Completed / Failed = spent).
 * `GET studies/{id}/holdouts` lists exactly those reservations, so the console decides the same way before offering the
 * action: an overlapping reservation → show it (spent or in progress) with no evaluate action at all.
 *
 * The revision's window mirrors `FoldPlanner.FinalWindow`: test on [validation.holdoutFromUtc, dataset.toExclusiveUtc)
 * of the frozen revision, on dataset.symbol / dataset.timeframe.
 */
import type { ResearchHoldout } from '../research-studio.types';
import { nodeAt, nodeValue, parseJsonSource } from './json-source';
import { engineUtcMs } from './studio-format';

export interface RevisionHoldoutWindow {
  symbol: string;
  timeframe: string;
  fromUtc: string;
  toExclusiveUtc: string;
}

/** Why a revision has no evaluable window (engine words where the engine has them). */
export type RevisionWindowProblem = 'unreadable' | 'noHoldout' | 'empty';

function str(root: ReturnType<typeof parseJsonSource>['root'], path: string[]): string | null {
  const n = nodeAt(root, path);
  if (!n) return null;
  const v = nodeValue(n);
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/** The final evaluation's holdout window of a frozen revision (lossless parse: comments and trailing commas allowed). */
export function revisionHoldoutWindow(
  studyJson: string,
): { window: RevisionHoldoutWindow } | { problem: RevisionWindowProblem } {
  const parsed = parseJsonSource(studyJson);
  if (parsed.error || !parsed.root) return { problem: 'unreadable' };
  const from = str(parsed.root, ['validation', 'holdoutFromUtc']);
  if (!from) return { problem: 'noHoldout' };
  const to = str(parsed.root, ['dataset', 'toExclusiveUtc']);
  const symbol = str(parsed.root, ['dataset', 'symbol']);
  const timeframe = str(parsed.root, ['dataset', 'timeframe']);
  if (!to || !symbol || !timeframe) return { problem: 'unreadable' };
  const a = engineUtcMs(from);
  const b = engineUtcMs(to);
  if (a == null || b == null) return { problem: 'unreadable' };
  if (b <= a) return { problem: 'empty' };
  return { window: { symbol, timeframe, fromUtc: from, toExclusiveUtc: to } };
}

/** True when the reservation is on the window's market and its dates overlap (half-open intervals, as the engine). */
export function reservationOverlaps(h: ResearchHoldout, w: RevisionHoldoutWindow): boolean {
  if (h.symbol.toUpperCase() !== w.symbol.toUpperCase() || h.timeframe !== w.timeframe)
    return false;
  const hFrom = engineUtcMs(h.holdoutFromUtc);
  const hTo = engineUtcMs(h.holdoutToExclusiveUtc);
  const wFrom = engineUtcMs(w.fromUtc);
  const wTo = engineUtcMs(w.toExclusiveUtc);
  if (hFrom == null || hTo == null || wFrom == null || wTo == null) return false;
  return hFrom < wTo && wFrom < hTo;
}

/** Reserved / Running: the window is being spent (irreversibly) right now. */
export function reservationInProgress(h: ResearchHoldout): boolean {
  return h.status === 'Reserved' || h.status === 'Running';
}

/**
 * The reservation that spends the window — the EARLIEST overlapping one, as the engine's refusal names it — or null when
 * the window is unspent.
 */
export function blockingReservation(
  holdouts: readonly ResearchHoldout[],
  w: RevisionHoldoutWindow,
): ResearchHoldout | null {
  const hits = holdouts.filter((h) => reservationOverlaps(h, w));
  if (!hits.length) return null;
  const at = (h: ResearchHoldout) => engineUtcMs(h.createdAtUtc) ?? Number.POSITIVE_INFINITY;
  return [...hits].sort((a, b) => at(a) - at(b) || a.id - b.id)[0];
}

export type FinalEvaluationState =
  /** The revision's document or the family's reservations are still being read: no action yet. */
  | { kind: 'loading'; what: 'revision' | 'holdouts' }
  /** The reservations could not be read: never offer an irreversible action blind. */
  | { kind: 'holdoutsError'; message: string }
  | { kind: 'revisionError'; message: string }
  | { kind: 'noWindow'; problem: RevisionWindowProblem }
  /** Spent (Completed / Failed) or being spent (Reserved / Running): shown, NO evaluate action. */
  | {
      kind: 'spent';
      window: RevisionHoldoutWindow;
      reservation: ResearchHoldout;
      inProgress: boolean;
    }
  /** Unspent: the two-step confirm path is offered. */
  | { kind: 'open'; window: RevisionHoldoutWindow };

export interface FinalEvaluationInputs {
  /** The selected revision's frozen document; undefined while loading, null when it could not be read. */
  revisionJson: string | null | undefined;
  revisionError?: string | null;
  holdouts: readonly ResearchHoldout[];
  holdoutsState: 'loading' | 'ready' | 'error';
  holdoutsError?: string | null;
}

export function finalEvaluationState(i: FinalEvaluationInputs): FinalEvaluationState {
  if (i.revisionJson === undefined) return { kind: 'loading', what: 'revision' };
  if (i.revisionJson === null)
    return {
      kind: 'revisionError',
      message: i.revisionError || 'The revision could not be read.',
    };
  const r = revisionHoldoutWindow(i.revisionJson);
  if ('problem' in r) return { kind: 'noWindow', problem: r.problem };
  if (i.holdoutsState === 'loading') return { kind: 'loading', what: 'holdouts' };
  if (i.holdoutsState === 'error')
    return {
      kind: 'holdoutsError',
      message: i.holdoutsError || 'The study family’s holdout reservations could not be read.',
    };
  const blocking = blockingReservation(i.holdouts, r.window);
  if (blocking)
    return {
      kind: 'spent',
      window: r.window,
      reservation: blocking,
      inProgress: reservationInProgress(blocking),
    };
  return { kind: 'open', window: r.window };
}

export const NO_WINDOW_TEXT: Readonly<Record<RevisionWindowProblem, string>> = {
  noHoldout:
    'This revision reserves no holdout (validation.holdoutFromUtc), so there is nothing to evaluate on.',
  empty: 'The holdout window is empty (it starts at or after the dataset’s end).',
  unreadable:
    'The revision’s holdout window could not be read from its document (dataset symbol, timeframe, end or validation.holdoutFromUtc).',
};

/** Where a reservation came from, in words: this study's revision, or another study of the family. */
export function reservationOrigin(h: ResearchHoldout, thisStudyId: number): string {
  const own = h.isThisStudy ?? h.studyId === thisStudyId;
  return own
    ? `revision ${h.revisionNumber} of this study`
    : `revision ${h.revisionNumber} of study #${h.studyId} (another study of this family)`;
}
