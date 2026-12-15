/**
 * One undo history for the whole draft (study document, feature program, name), shared by the visual editor,
 * the JSON source editor and the Pine editor, so "undo" means the same thing wherever the person is. Typing
 * is coalesced (consecutive edits of one origin within `coalesceMs` are one step); a visual action is always
 * its own step. Immutable and pure, so it is trivially testable and safe in signals.
 */
export interface DraftSnapshot {
  studyJson: string;
  featureSource: string;
  name: string;
}

export type EditOrigin =
  | 'visual'
  | 'source'
  | 'pine'
  | 'name'
  | 'load'
  | 'restore'
  | 'merge'
  | 'template'
  | 'revision';

export interface HistoryEntry {
  snapshot: DraftSnapshot;
  origin: EditOrigin;
  /** What the step did ("Horizon 24 → 48"), for the undo/redo button titles. */
  label: string;
  at: number;
}

export interface EditorHistory {
  past: readonly HistoryEntry[];
  present: HistoryEntry;
  future: readonly HistoryEntry[];
}

export const HISTORY_LIMIT = 200;
const TYPING_ORIGINS: readonly EditOrigin[] = ['source', 'pine', 'name'];

export function sameSnapshot(a: DraftSnapshot, b: DraftSnapshot): boolean {
  return a.studyJson === b.studyJson && a.featureSource === b.featureSource && a.name === b.name;
}

export function startHistory(snapshot: DraftSnapshot, at = Date.now()): EditorHistory {
  return { past: [], present: { snapshot, origin: 'load', label: 'Loaded', at }, future: [] };
}

/**
 * Records a new state. Typing of one origin within `coalesceMs` of the previous step replaces it (one undo
 * step per burst); an unchanged snapshot records nothing; a new step clears the redo stack.
 */
export function record(
  h: EditorHistory,
  snapshot: DraftSnapshot,
  origin: EditOrigin,
  label: string,
  at = Date.now(),
  coalesceMs = 1000,
): EditorHistory {
  if (sameSnapshot(h.present.snapshot, snapshot)) return h;
  const entry: HistoryEntry = { snapshot, origin, label, at };
  const coalesce =
    TYPING_ORIGINS.includes(origin) &&
    h.present.origin === origin &&
    at - h.present.at <= coalesceMs &&
    h.past.length > 0;
  if (coalesce) return { past: h.past, present: { ...entry, label: h.present.label }, future: [] };
  const past = [...h.past, h.present];
  return {
    past: past.length > HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT) : past,
    present: entry,
    future: [],
  };
}

export function canUndo(h: EditorHistory): boolean {
  return h.past.length > 0;
}

export function canRedo(h: EditorHistory): boolean {
  return h.future.length > 0;
}

export function undo(h: EditorHistory): EditorHistory {
  if (!h.past.length) return h;
  const prev = h.past[h.past.length - 1];
  return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] };
}

export function redo(h: EditorHistory): EditorHistory {
  if (!h.future.length) return h;
  const [next, ...rest] = h.future;
  return { past: [...h.past, h.present], present: next, future: rest };
}

/** "Undo: Horizon 24 → 48". */
export function undoLabel(h: EditorHistory): string | null {
  return h.past.length ? h.present.label : null;
}

export function redoLabel(h: EditorHistory): string | null {
  return h.future.length ? h.future[0].label : null;
}

/**
 * Marks the present as the saved baseline without losing the steps (a save is not an edit): later undo can
 * still go back past a save, which then shows as an unsaved change again.
 */
export function rebase(h: EditorHistory, snapshot: DraftSnapshot, at = Date.now()): EditorHistory {
  if (sameSnapshot(h.present.snapshot, snapshot)) return h;
  return record(h, snapshot, 'load', 'Reloaded', at, 0);
}
