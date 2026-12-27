import type { UndoEntry, UndoTimeline } from '../undo-history';

/**
 * C13: the chart's undo history as a visible list (TradingView's History panel). Row 0 is the chart before the first
 * step still kept; row k is the chart after step k. The chart stands on the last DONE row; the rows after it are
 * undone steps Redo can bring back. Clicking a row takes Undo or Redo as many times as it is away — the one undo
 * stack's own semantics, nothing new.
 */
export interface UndoListRow {
  /** 0 = before the first kept step; k = after step k. */
  position: number;
  label: string;
  /** `current` = where the chart stands now; `done` = before it (Undo goes back to it); `undone` = Redo can bring it. */
  state: 'done' | 'current' | 'undone';
  /** Drawing step or study / script / settings step (an icon and a word, not colour alone). */
  kind: 'start' | 'drawing' | 'chart';
}

export interface UndoListView {
  /** Display order only. The jump positions always follow the timeline. */
  newestFirst?: boolean;
  rows: UndoListRow[];
  /** The row the chart stands on. */
  current: number;
  /** Steps of other symbols, not listed: they wait for their chart. */
  waiting: number;
}

/** "add RSI" → "Add RSI". */
export function sentenceCase(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** A step's words in the list. */
export function entryLabel(e: UndoEntry): string {
  return e.kind === 'drawing' ? `Drawing on ${e.symbol}` : sentenceCase(e.label);
}

/** The list rows for a timeline; `startLabel` names row 0. */
export function buildUndoList(t: UndoTimeline, startLabel = 'Start of history'): UndoListView {
  const current = t.done.length;
  const rows: UndoListRow[] = [
    {
      position: 0,
      label: startLabel,
      state: current === 0 ? 'current' : 'done',
      kind: 'start',
    },
  ];
  t.done.forEach((e, i) =>
    rows.push({
      position: i + 1,
      label: entryLabel(e),
      state: i + 1 === current ? 'current' : 'done',
      kind: e.kind,
    }),
  );
  t.undone.forEach((e, i) =>
    rows.push({ position: current + i + 1, label: entryLabel(e), state: 'undone', kind: e.kind }),
  );
  return { rows, current, waiting: t.waiting };
}

/**
 * What jumping to `target` takes from `current`: `undo` n times (back) or `redo` n times (forward), or nothing.
 * `rows` bounds it — a row that is not in the list (gone since it was drawn) is nothing.
 */
export function jumpPlan(
  current: number,
  target: number,
  rows: number,
): { op: 'undo' | 'redo'; times: number } | null {
  if (!Number.isInteger(target) || target < 0 || target >= rows || target === current) return null;
  return target < current
    ? { op: 'undo', times: current - target }
    : { op: 'redo', times: target - current };
}
