/**
 * The study's audit history (engine W2 append-only `ResearchStudyEvent`, read by cursor) and what each event
 * means for the open editor. Realtime pushes (`researchStudioActivity`) are only tickles: the rows are read by
 * cursor, so a missed push delays the view and never loses an event, and a reconnect resumes from the last id.
 */
import type { ResearchStudioActivity, ResearchStudyEvent } from '../research-studio.types';

export const MAX_EVENTS_KEPT = 5000;

/** Adds `incoming` to `existing`: deduplicated by id, in id order, bounded (oldest dropped). */
export function mergeEvents(
  existing: readonly ResearchStudyEvent[],
  incoming: readonly ResearchStudyEvent[],
): ResearchStudyEvent[] {
  if (!incoming.length) return existing as ResearchStudyEvent[];
  const byId = new Map<number, ResearchStudyEvent>();
  for (const e of existing) byId.set(e.id, e);
  for (const e of incoming) byId.set(e.id, e);
  const all = [...byId.values()].sort((a, b) => a.id - b.id);
  return all.length > MAX_EVENTS_KEPT ? all.slice(all.length - MAX_EVENTS_KEPT) : all;
}

/** The cursor to continue from: the highest id seen. */
export function cursorOf(events: readonly ResearchStudyEvent[], fallback = 0): number {
  return events.length ? Math.max(fallback, events[events.length - 1].id) : fallback;
}

export type EventGroup =
  'edit' | 'run' | 'holdout' | 'data' | 'release' | 'notebook' | 'ledger' | 'other';

const KIND_LABELS: Record<string, string> = {
  'study.created': 'Study created',
  'study.draftSaved': 'Draft saved',
  'revision.frozen': 'Revision frozen',
  'study.forked': 'Forked',
  'study.archived': 'Archived',
  'study.restored': 'Restored',
  'run.queued': 'Run queued',
  'run.started': 'Run started',
  'run.completed': 'Run completed',
  'run.failed': 'Run failed',
  'run.cancelRequested': 'Cancel requested',
  'run.cancelled': 'Run cancelled',
  'holdout.reserved': 'Holdout spent',
  'holdout.read': 'Holdout read',
  'holdout.completed': 'Final evaluation completed',
  'holdout.failed': 'Final evaluation failed',
  'data.exported': 'Exported',
  'release.created': 'Release created',
  'release.built': 'Release built',
  'release.transitioned': 'Release moved',
  'release.rolledBack': 'Release rolled back',
  'ledger.imported': 'Ledger imported',
  'notebook.requested': 'Notebook requested',
  'notebook.started': 'Notebook started',
  'notebook.stopRequested': 'Notebook stop requested',
  'notebook.ended': 'Notebook ended',
};

export function eventLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind;
}

export function eventGroup(kind: string): EventGroup {
  if (kind.startsWith('study.') || kind.startsWith('revision.')) return 'edit';
  if (kind.startsWith('run.')) return 'run';
  if (kind.startsWith('holdout.')) return 'holdout';
  if (kind.startsWith('data.')) return 'data';
  if (kind.startsWith('release.')) return 'release';
  if (kind.startsWith('notebook.')) return 'notebook';
  if (kind.startsWith('ledger.')) return 'ledger';
  return 'other';
}

export function eventTone(kind: string): 'ok' | 'bad' | 'warn' | 'info' {
  if (/failed$/.test(kind)) return 'bad';
  if (/completed$|built$/.test(kind)) return 'ok';
  if (/cancel|rolledBack|archived|holdout\.(reserved|read)|exported/.test(kind)) return 'warn';
  return 'info';
}

export const EVENT_GROUP_LABELS: Record<EventGroup, string> = {
  edit: 'Edits',
  run: 'Runs',
  holdout: 'Holdout',
  data: 'Data access',
  release: 'Releases',
  notebook: 'Notebooks',
  ledger: 'Ledgers',
  other: 'Other',
};

/** What the open editor should reload when an event about its study arrives. */
export interface EventEffects {
  runs: boolean;
  study: boolean;
  releases: boolean;
  holdouts: boolean;
  /** The draft was saved (possibly elsewhere): compare versions. */
  draftSaved: boolean;
}

export function effectsOf(kind: string): EventEffects {
  return {
    runs: kind.startsWith('run.') || kind === 'holdout.reserved' || kind.startsWith('holdout.'),
    study:
      kind === 'revision.frozen' ||
      kind === 'study.archived' ||
      kind === 'study.restored' ||
      kind === 'study.draftSaved',
    releases: kind.startsWith('release.'),
    holdouts: kind.startsWith('holdout.'),
    draftSaved: kind === 'study.draftSaved',
  };
}

/** Folds the effects of several events (a catch-up page) into one reload plan. */
export function combinedEffects(kinds: readonly string[]): EventEffects {
  const e: EventEffects = {
    runs: false,
    study: false,
    releases: false,
    holdouts: false,
    draftSaved: false,
  };
  for (const k of kinds) {
    const x = effectsOf(k);
    e.runs ||= x.runs;
    e.study ||= x.study;
    e.releases ||= x.releases;
    e.holdouts ||= x.holdouts;
    e.draftSaved ||= x.draftSaved;
  }
  return e;
}

/** Whether a realtime tickle concerns this study (an organisation-wide push reaches every study's page). */
export function concernsStudy(
  a: Pick<ResearchStudioActivity, 'studyId'> | null | undefined,
  studyId: number,
): boolean {
  return !!a && a.studyId === studyId;
}

export function isActivityPayload(v: unknown): v is ResearchStudioActivity {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o['eventId'] === 'number' && typeof o['kind'] === 'string';
}

/**
 * The draft version a `study.draftSaved` event recorded (details, else the summary "Draft saved (version N)"). Since roadmap
 * S1 the summary ends with its impact — "Draft saved (version 9): target changed against revision 3 (fits needed)" — so the
 * fallback reads ONLY the parenthesised "(version N)", never a number in the impact text.
 */
export function savedDraftVersion(
  e: Pick<ResearchStudyEvent, 'kind' | 'details' | 'summary'>,
): number | null {
  if (e.kind !== 'study.draftSaved') return null;
  const d = e.details?.['draftVersion'];
  if (typeof d === 'number') return d;
  const m = /\(version (\d+)\)/i.exec(e.summary ?? '');
  return m ? Number(m[1]) : null;
}

/** Where an event's subject lives in the editor (tab + id to select), for "open". */
export function eventTarget(
  e: Pick<ResearchStudyEvent, 'subjectType' | 'subjectId' | 'kind'>,
): { tab: string; id: number | null } | null {
  switch (e.subjectType) {
    case 'run':
      return { tab: 'results', id: e.subjectId };
    case 'release':
      return { tab: 'releases', id: e.subjectId };
    case 'revision':
      return { tab: 'history', id: e.subjectId };
    case 'holdout':
      return { tab: 'final', id: e.subjectId };
    case 'study':
      return e.kind === 'revision.frozen' ? { tab: 'history', id: null } : null;
    default:
      return null;
  }
}

export type FeedMode = 'live' | 'polling' | 'offline';

/** How the feed keeps up: live (SignalR) with a slow safety poll, or polling when the hub is down. */
export function pollIntervalMs(mode: FeedMode, hidden: boolean): number | null {
  if (hidden) return null;
  if (mode === 'live') return 60_000;
  if (mode === 'polling') return 10_000;
  return 30_000;
}

/** Run attempts from a run's own events (`run.started` carries the attempt). */
export function runAttempts(
  events: readonly ResearchStudyEvent[],
): { attempt: number; startedAtUtc: string; actor: string }[] {
  return events
    .filter((e) => e.kind === 'run.started')
    .map((e, i) => ({
      attempt:
        typeof e.details?.['attempt'] === 'number' ? (e.details['attempt'] as number) : i + 1,
      startedAtUtc: e.atUtc,
      actor: e.actor,
    }));
}

/** Free-text + group filter for the history list. */
export function filterEvents(
  events: readonly ResearchStudyEvent[],
  groups: ReadonlySet<EventGroup>,
  text: string,
): ResearchStudyEvent[] {
  const q = text.trim().toLowerCase();
  return events.filter(
    (e) =>
      (groups.size === 0 || groups.has(eventGroup(e.kind))) &&
      (!q || `${e.summary} ${e.actor} ${e.kind} ${eventLabel(e.kind)}`.toLowerCase().includes(q)),
  );
}
