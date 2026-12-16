/**
 * Draft recovery (plan §1 "Keep invalid edits in a recoverable draft", §9 "draft recovery", T02 "recovery
 * restores the last draft and excludes stale previews").
 *
 * Unsaved edits are written to the person's own browser storage (`appStorage`, namespaced per person and
 * organisation) as they type. On the next visit the editor compares them with the server draft and offers to
 * restore, compare or discard. Only the authored content is kept — never a preview, a validation or any
 * result, so a restored draft cannot show a stale chart.
 *
 * Conflict copies: when two editors collide (multi-tab or two people), both versions are kept here until the
 * person has chosen, so neither edit is lost.
 */
import type { DraftSnapshot } from './editor-history';

export const RECOVERY_VERSION = 1;
export const RECOVERY_TTL_MS = 30 * 24 * 3600 * 1000;
export const MAX_CONFLICT_COPIES = 10;

export interface RecoveredDraft extends DraftSnapshot {
  v: number;
  studyId: number;
  /** The server draft version these edits started from. */
  baseDraftVersion: number;
  savedAtUtc: string;
  /** The tab that wrote it. */
  tabId: string;
}

export interface ConflictCopy extends DraftSnapshot {
  id: string;
  studyId: number;
  /** Whose edit this is: this browser's, or the draft that was saved elsewhere. */
  side: 'mine' | 'theirs';
  draftVersion: number | null;
  keptAtUtc: string;
  note: string;
}

/** Minimal storage surface (`appStorage` implements it; specs pass a Map-backed fake). */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const draftKey = (studyId: number) => `lascodia.researchStudio.draft.${studyId}`;
export const conflictsKey = (studyId: number) => `lascodia.researchStudio.conflicts.${studyId}`;

export function saveRecovery(store: KeyValueStore, draft: Omit<RecoveredDraft, 'v'>): boolean {
  try {
    store.setItem(draftKey(draft.studyId), JSON.stringify({ v: RECOVERY_VERSION, ...draft }));
    return true;
  } catch {
    return false; // quota or storage blocked: recovery is best-effort, the server draft is the record
  }
}

export function readRecovery(
  store: KeyValueStore,
  studyId: number,
  now = Date.now(),
): RecoveredDraft | null {
  let raw: string | null;
  try {
    raw = store.getItem(draftKey(studyId));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<RecoveredDraft>;
    if (
      d.v !== RECOVERY_VERSION ||
      d.studyId !== studyId ||
      typeof d.studyJson !== 'string' ||
      typeof d.featureSource !== 'string' ||
      typeof d.name !== 'string' ||
      typeof d.baseDraftVersion !== 'number' ||
      typeof d.savedAtUtc !== 'string'
    ) {
      clearRecovery(store, studyId);
      return null;
    }
    if (now - Date.parse(d.savedAtUtc) > RECOVERY_TTL_MS) {
      clearRecovery(store, studyId);
      return null;
    }
    return d as RecoveredDraft;
  } catch {
    clearRecovery(store, studyId);
    return null;
  }
}

export function clearRecovery(store: KeyValueStore, studyId: number): void {
  try {
    store.removeItem(draftKey(studyId));
  } catch {
    /* nothing to clear */
  }
}

export type RecoveryOffer =
  | { kind: 'none' }
  /** Local edits on top of the draft that is still current: restoring is safe. */
  | { kind: 'restore'; draft: RecoveredDraft }
  /** Local edits started from an older draft that was saved since (elsewhere): restoring needs a comparison. */
  | { kind: 'conflict'; draft: RecoveredDraft; serverDraftVersion: number };

/** What to offer on opening a study, given the server's draft. Identical content offers nothing (and is cleared). */
export function recoveryOffer(
  local: RecoveredDraft | null,
  server: DraftSnapshot & { draftVersion: number },
): RecoveryOffer {
  if (!local) return { kind: 'none' };
  const same =
    local.studyJson === server.studyJson &&
    local.featureSource === server.featureSource &&
    local.name === server.name;
  if (same) return { kind: 'none' };
  if (local.baseDraftVersion === server.draftVersion) return { kind: 'restore', draft: local };
  return { kind: 'conflict', draft: local, serverDraftVersion: server.draftVersion };
}

export function readConflictCopies(store: KeyValueStore, studyId: number): ConflictCopy[] {
  try {
    const raw = store.getItem(conflictsKey(studyId));
    const list = raw ? (JSON.parse(raw) as ConflictCopy[]) : [];
    return Array.isArray(list)
      ? list.filter((c) => c && c.studyId === studyId && typeof c.studyJson === 'string')
      : [];
  } catch {
    return [];
  }
}

/** Keeps a copy of one side of a conflict (newest first, at most `MAX_CONFLICT_COPIES`). */
export function keepConflictCopy(store: KeyValueStore, copy: ConflictCopy): ConflictCopy[] {
  const list = [
    copy,
    ...readConflictCopies(store, copy.studyId).filter((c) => c.id !== copy.id),
  ].slice(0, MAX_CONFLICT_COPIES);
  try {
    store.setItem(conflictsKey(copy.studyId), JSON.stringify(list));
  } catch {
    /* best-effort */
  }
  return list;
}

export function dropConflictCopy(
  store: KeyValueStore,
  studyId: number,
  id: string,
): ConflictCopy[] {
  const list = readConflictCopies(store, studyId).filter((c) => c.id !== id);
  try {
    if (list.length) store.setItem(conflictsKey(studyId), JSON.stringify(list));
    else store.removeItem(conflictsKey(studyId));
  } catch {
    /* best-effort */
  }
  return list;
}

/** A per-tab id (not persisted): tells this tab's own broadcasts and recovery writes from another tab's. */
export function newTabId(rand: () => number = Math.random): string {
  return `tab-${Date.now().toString(36)}-${Math.floor(rand() * 1e9).toString(36)}`;
}
