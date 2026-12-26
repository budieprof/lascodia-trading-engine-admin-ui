import { appStorage } from '@core/storage/app-storage';

import { readDeviceSizes, withDeviceSizes, withoutDeviceSizes } from '../device-sizes';
import { isWorkspaceState, type ChartWorkspaceState } from '../workspace-state';

/**
 * C15 · "Restore previous version". The engine keeps only a layout's latest state (`chart/layouts/{id}` has no
 * history read — engine gap), so this browser keeps a few copies of each layout from before it was replaced: before a
 * reset, before a restore, both sides of a conflict, and the state a session started from. Copies are per layout:
 * keeping, restoring or forgetting one layout's copies never touches another's.
 *
 * Copies hold the shared layout only (device sizes stripped); a restore puts THIS device's sizes back, so device-local
 * sizes stay device-local either way.
 */
export type VersionReason =
  'session' | 'unconfirmed' | 'deleted' | 'reset' | 'restore' | 'conflict-mine' | 'conflict-theirs';

export interface LayoutVersionCopy {
  /** The engine version the copy was of (0 = never confirmed by the engine). */
  version: number;
  keptAt: number;
  reason: VersionReason;
  state: ChartWorkspaceState;
}

export const MAX_COPIES = 5;
/** Per layout. A long unsaved Pine buffer can reach the size limit before the count limit. */
export const MAX_BYTES = 400_000;
/** A 'session' copy is kept only when the newest copy is older than this: ordinary saves do not churn the list. */
export const SESSION_GAP_MS = 30 * 60_000;

export const versionsKey = (layoutId: number) => `lascodia.chart.layoutVersions.v1.${layoutId}`;

export const REASON_TEXT: Record<VersionReason, string> = {
  session: 'as it was when you opened it',
  unconfirmed: 'your edit when another layout opened, before the save was confirmed',
  deleted: 'your edit when the layout was deleted elsewhere',
  reset: 'before it was reset',
  restore: 'before an earlier version was restored',
  'conflict-mine': 'your edit, before the other change was taken',
  'conflict-theirs': 'the other change, before your edit replaced it',
};

function read(layoutId: number): LayoutVersionCopy[] {
  try {
    const raw = JSON.parse(appStorage.getItem(versionsKey(layoutId)) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (c): c is LayoutVersionCopy =>
        !!c &&
        typeof c === 'object' &&
        typeof (c as LayoutVersionCopy).keptAt === 'number' &&
        typeof (c as LayoutVersionCopy).version === 'number' &&
        typeof (c as LayoutVersionCopy).reason === 'string' &&
        isWorkspaceState((c as LayoutVersionCopy).state),
    );
  } catch {
    return [];
  }
}

function write(layoutId: number, list: LayoutVersionCopy[]): boolean {
  const json = JSON.stringify(list);
  // The state can fit on its own while its version and timestamp put it over
  // the limit. Refuse that copy without removing the existing history.
  if (list.length > MAX_COPIES || json.length > MAX_BYTES) return false;
  const key = versionsKey(layoutId);
  try {
    if (!list.length) {
      appStorage.removeItem(key);
      return appStorage.getItem(key) === null;
    }
    appStorage.setItem(key, json);
    // With storage unavailable a write can return normally without saving.
    return appStorage.getItem(key) === json;
  } catch {
    return false;
  }
}

/** Newest first. */
export function listVersions(layoutId: number | null): LayoutVersionCopy[] {
  return layoutId === null ? [] : read(layoutId).sort((a, b) => b.keptAt - a.keptAt);
}

export function previousVersion(layoutId: number | null): LayoutVersionCopy | null {
  return listVersions(layoutId)[0] ?? null;
}

/**
 * Keep a copy of a layout's state. An identical copy is not kept twice (the newer stamp wins); a 'session' copy is
 * skipped when one was kept within {@link SESSION_GAP_MS}. Returns whether a copy is now held for this state.
 */
export function rememberVersion(
  layoutId: number | null,
  version: number,
  state: ChartWorkspaceState | null,
  reason: VersionReason,
  now = Date.now(),
  replace?: LayoutVersionCopy,
): boolean {
  if (layoutId === null || !state) return false;
  const copies = listVersions(layoutId);
  if (replace && !removeSelected(copies, replace)) return false;
  const next = planCopies(copies, version, state, reason, now);
  return !!next && write(layoutId, next);
}

function planCopies(
  copies: LayoutVersionCopy[],
  version: number,
  state: ChartWorkspaceState,
  reason: VersionReason,
  now: number,
): LayoutVersionCopy[] | null {
  const shared = withoutDeviceSizes(state);
  const json = JSON.stringify(shared);
  // Too large to keep on its own: keep the older copies rather than trimming them all away for it.
  if (json.length > MAX_BYTES) return null;
  if (reason === 'session' && copies[0] && now - copies[0].keptAt < SESSION_GAP_MS) return null;
  const rest = copies.filter((c) => JSON.stringify(c.state) !== json);
  if (reason === 'session' && rest.length !== copies.length) return null;
  const next = [{ version, keptAt: now, reason, state: shared }, ...rest];
  // Only an older session snapshot may make way automatically, even
  // when the user has confirmed a reset or restore.
  while (next.length > MAX_COPIES || JSON.stringify(next).length > MAX_BYTES) {
    const session = next.map((c) => c.reason).lastIndexOf('session');
    if (session <= 0) return null;
    next.splice(session, 1);
  }
  return next;
}

/** Offer only choices that would make enough room. A quota failure on a
 * write that already fits is never a reason to sacrifice a copy. */
export function replacementOptions(
  layoutId: number | null,
  version: number,
  state: ChartWorkspaceState,
  reason: VersionReason,
  now = Date.now(),
): LayoutVersionCopy[] {
  const copies = listVersions(layoutId);
  const fits = (list: LayoutVersionCopy[]) => planCopies(list, version, state, reason, now);
  if (fits(copies)) return [];
  return copies.filter((copy) => fits(copies.filter((other) => other !== copy)));
}

/** The copy as the page applies it: this device's sizes for the layout put back. */
export function restorableState(layoutId: number, copy: LayoutVersionCopy): ChartWorkspaceState {
  return withDeviceSizes(copy.state, readDeviceSizes(layoutId));
}

/** Recheck the actual selection. Another tab may have changed the list
 * while the confirmation was open. Two copies can share a millisecond. */
function removeSelected(
  copies: LayoutVersionCopy[],
  selected: LayoutVersionCopy | number,
): boolean {
  const index = copies.findIndex((c) =>
    typeof selected === 'number'
      ? c.keptAt === selected
      : JSON.stringify(c) === JSON.stringify(selected),
  );
  if (index < 0) return false;
  copies.splice(index, 1);
  return true;
}

export function dropVersion(layoutId: number, selected: LayoutVersionCopy | number): boolean {
  const copies = listVersions(layoutId);
  return removeSelected(copies, selected) && write(layoutId, copies);
}

/** A layout was deleted: its copies go, and only its. */
export function forgetVersions(layoutId: number): void {
  try {
    appStorage.removeItem(versionsKey(layoutId));
  } catch {
    // Nothing kept.
  }
}

/** "Kept 25 Dec 2026, 14:05 UTC · before it was reset". */
export function describeVersion(copy: LayoutVersionCopy): string {
  const d = new Date(copy.keptAt);
  const when = Number.isFinite(copy.keptAt)
    ? `${d.getUTCDate()} ${d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })} ${d.getUTCFullYear()}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`
    : 'at an unknown time';
  const ver =
    copy.version > 0 ? ` (engine version ${copy.version})` : ' (never saved to the engine)';
  return `Kept ${when}${ver} · ${REASON_TEXT[copy.reason] ?? 'reason not recorded'}`;
}
