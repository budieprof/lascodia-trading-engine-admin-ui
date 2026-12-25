/**
 * RI-10 stopping, reopening, decision summaries and the timeline — pure (specs drive them). The engine decides every
 * classification; the console only presents it, keeping the SCIENTIFIC conclusion apart from the OPERATIONAL reason the
 * work stopped (an operational stop is always "not assessed": a timeout is never a rejection).
 */
import { entriesOf } from './ri-design';
import type {
  PostReopenEvent,
  ResearchDecisionSummary,
  ResearchStopSummary,
  TimelineEntry,
} from '../types/ri-stopping.types';
import { REOPEN_EVENT_KINDS } from '../types/ri-stopping.types';

type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';

export const STOP_STATUS_TONE: Record<string, Tone> = {
  Active: 'info',
  Reopened: 'ok',
  Superseded: 'muted',
  Invalidated: 'bad',
};

export const REOPEN_DECISION_TONE: Record<string, Tone> = {
  Reopened: 'ok',
  Progress: 'info',
  NotMatching: 'muted',
  OutOfScope: 'muted',
  NoAuthority: 'warn',
  Invalidated: 'bad',
};

/** Words for an enum name: `AdoptionRuleFailed` → "adoption rule failed". */
export function words(name: string | null | undefined): string {
  if (!name) return '—';
  return name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
}

export interface ConclusionView {
  /** The scientific conclusion: "not assessed" for an operational stop, never a rejection. */
  scientific: string;
  /** The narrowest conclusion the evidence supports (engine text); null when not assessed. */
  narrowest: string | null;
  /** Why the work stopped, separately; null for a scientific stop. */
  operational: string | null;
  notAssessed: boolean;
}

export function conclusionView(
  s: Pick<ResearchStopSummary, 'conclusion' | 'conclusionText' | 'operationalReason'>,
): ConclusionView {
  const notAssessed = s.conclusion === 'NotAssessed';
  return {
    scientific: notAssessed ? 'not assessed' : words(String(s.conclusion)),
    narrowest: notAssessed ? null : s.conclusionText || null,
    operational:
      s.operationalReason && s.operationalReason !== 'None'
        ? words(String(s.operationalReason))
        : null,
    notAssessed,
  };
}

/** A `ri-reopen/1` document (or progress / authority / facts) as label → text rows; nested values as compact JSON. */
export function documentRows(v: unknown): { key: string; value: string }[] {
  return entriesOf(v);
}

export interface TimelineRow {
  entry: TimelineEntry;
  /** Corrections of this entry, shown BESIDE it (a `finding.correction` naming it in `concerns`). */
  corrections: TimelineEntry[];
  /** A short label for the entry kind. */
  label: string;
  tone: Tone;
}

const KIND_LABEL: Record<string, [string, Tone]> = {
  investigation: ['Question', 'info'],
  history: ['Event', 'muted'],
  design: ['Design', 'info'],
  'design.amendment': ['Amendment', 'warn'],
  execution: ['Execution', 'info'],
  deliverable: ['Deliverable', 'muted'],
  finding: ['Finding', 'info'],
  'finding.correction': ['Correction', 'bad'],
  'critic.pass': ['Critic pass', 'muted'],
  objection: ['Objection', 'warn'],
  'objection.resolved': ['Resolution', 'ok'],
  'critic.resolution': ['Critique resolved', 'ok'],
  stop: ['Stop', 'bad'],
  'stop.event': ['Stop event', 'muted'],
  summary: ['Decision summary', 'info'],
};

/**
 * The timeline as the engine ordered it (amendment before the execution it changed, objection before its resolution — the
 * order is the engine's, never re-sorted). A correction of a finding is moved BESIDE that finding; a correction whose
 * finding is not on the timeline stays where it is.
 */
export function timelineRows(entries: readonly TimelineEntry[]): TimelineRow[] {
  const refs = new Set(entries.map((e) => e.ref));
  const beside = new Map<string, TimelineEntry[]>();
  for (const e of entries)
    if (e.kind === 'finding.correction' && e.concerns && refs.has(e.concerns)) {
      const list = beside.get(e.concerns) ?? [];
      list.push(e);
      beside.set(e.concerns, list);
    }
  return entries
    .filter((e) => !(e.kind === 'finding.correction' && e.concerns && refs.has(e.concerns)))
    .map((entry) => {
      const [label, tone] = KIND_LABEL[entry.kind] ?? [words(entry.kind), 'muted' as Tone];
      return { entry, corrections: beside.get(entry.ref) ?? [], label, tone };
    });
}

/** Where a timeline / stop ref points in the console (null = no page for it). */
export function refRoute(ref: string | null | undefined): (string | number)[] | null {
  if (!ref) return null;
  const INTEL = '/research-studio/intelligence';
  const m =
    /^(investigation|finding|design|critique|critic-pass|critic-resolution|stop|question|summary):([^:]+)/.exec(
      ref,
    );
  if (!m) return null;
  const id = m[2];
  const num = /^\d+$/.test(id) ? Number(id) : null;
  switch (m[1]) {
    case 'investigation':
      return num ? [INTEL, 'investigations', num] : null;
    case 'finding':
      return num ? [INTEL, 'findings', num] : null;
    case 'question':
      return num ? [INTEL, 'questions', num] : null;
    case 'design':
      return num ? [INTEL, 'designs', num] : null;
    case 'critic-pass':
      return num ? [INTEL, 'critic-passes', num] : null;
    case 'critic-resolution':
      return num ? [INTEL, 'critic-resolutions', num] : null;
    case 'stop':
      return num ? [INTEL, 'stops', num] : null;
    default:
      return null;
  }
}

export interface SummaryHistory {
  subjectKey: string;
  current: ResearchDecisionSummary | null;
  /** Every version, newest first. */
  versions: ResearchDecisionSummary[];
}

/** Decision summary versions grouped per subject, newest version first (the current one is the engine's `isCurrent`). */
export function summaryHistories(rows: readonly ResearchDecisionSummary[]): SummaryHistory[] {
  const by = new Map<string, ResearchDecisionSummary[]>();
  for (const r of rows) by.set(r.subjectKey, [...(by.get(r.subjectKey) ?? []), r]);
  return [...by.entries()].map(([subjectKey, versions]) => {
    const sorted = [...versions].sort((a, b) => b.version - a.version);
    return { subjectKey, current: sorted.find((v) => v.isCurrent) ?? null, versions: sorted };
  });
}

const CHANGE_MARK = ' What would change this decision: ';

/** A briefing "Decisions" item: the decision text and, apart, "what would change this decision". */
export function decisionItem(text: string): { decision: string; whatWouldChange: string | null } {
  const i = text.indexOf(CHANGE_MARK);
  if (i < 0) return { decision: text, whatWouldChange: null };
  return { decision: text.slice(0, i), whatWouldChange: text.slice(i + CHANGE_MARK.length) };
}

export interface ReopenEventDraft {
  key: string;
  kind: string;
  subjectRef: string;
  touches: string;
  materialDifference: string;
  mechanism: string;
  correctedEvidence: boolean;
  registrationId: string;
  assumption: string;
  newIndependentEvents: string;
  capability: string;
  succeeded: boolean;
  detail: string;
}

export function emptyEventDraft(): ReopenEventDraft {
  return {
    key: '',
    kind: 'AssumptionChanged',
    subjectRef: '',
    touches: '',
    materialDifference: '',
    mechanism: '',
    correctedEvidence: false,
    registrationId: '',
    assumption: '',
    newIndependentEvents: '',
    capability: '',
    succeeded: true,
    detail: '',
  };
}

const lines = (t: string) =>
  t
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

/** MIRRORS `PostResearchReopenEventCommandValidator` (the engine stays the authority). */
export function eventProblems(d: ReopenEventDraft): string[] {
  const p: string[] = [];
  if (!d.key.trim()) p.push('Key is required.');
  else if (d.key.trim().length > 200) p.push('Key is at most 200 characters.');
  if (!(REOPEN_EVENT_KINDS as readonly string[]).includes(d.kind))
    p.push('Kind is a reopen event kind.');
  if (!d.subjectRef.trim()) p.push('Subject ref is required.');
  else if (d.subjectRef.trim().length > 400) p.push('Subject ref is at most 400 characters.');
  const touches = lines(d.touches);
  if (touches.length > 50 || touches.some((t) => t.length > 400))
    p.push('Touches: at most 50 refs of ≤ 400 characters.');
  if (d.materialDifference.length > 2000) p.push('Material difference is at most 2000 characters.');
  if (d.mechanism.length > 1000) p.push('Mechanism is at most 1000 characters.');
  if (d.assumption.length > 400) p.push('Assumption is at most 400 characters.');
  if (d.capability.length > 120) p.push('Capability is at most 120 characters.');
  if (d.detail.length > 2000) p.push('Detail is at most 2000 characters.');
  if (d.registrationId.trim() && !/^[1-9]\d*$/.test(d.registrationId.trim()))
    p.push('Registration id is a positive whole number.');
  if (d.newIndependentEvents.trim() && !/^\d+$/.test(d.newIndependentEvents.trim()))
    p.push('New independent events is a whole number ≥ 0.');
  return p;
}

/** The reason bounds the engine takes on `POST stops/events` and `POST method-learning/comparisons` (gaps/ri validators). */
export const WRITE_REASON_MIN = 5;
export const WRITE_REASON_MAX = 1000;

/** Why a write reason is refused (null = acceptable) — MIRRORS the engine's `reason: at least 5 characters`, ≤ 1000. */
export function writeReasonProblem(reason: string): string | null {
  const t = reason.trim();
  if (t.length < WRITE_REASON_MIN)
    return `Give a reason of at least ${WRITE_REASON_MIN} characters.`;
  if (reason.length > WRITE_REASON_MAX)
    return `The reason is at most ${WRITE_REASON_MAX} characters.`;
  return null;
}

export function eventBody(d: ReopenEventDraft, reason?: string): PostReopenEvent {
  const opt = (s: string) => (s.trim() ? s.trim() : null);
  return {
    ...(reason !== undefined ? { reason: reason.trim() } : {}),
    key: d.key.trim(),
    kind: d.kind as PostReopenEvent['kind'],
    subjectRef: d.subjectRef.trim(),
    touches: lines(d.touches),
    materialDifference: opt(d.materialDifference),
    mechanism: opt(d.mechanism),
    correctedEvidence: d.correctedEvidence,
    registrationId: d.registrationId.trim() ? Number(d.registrationId.trim()) : null,
    assumption: opt(d.assumption),
    newIndependentEvents: d.newIndependentEvents.trim()
      ? Number(d.newIndependentEvents.trim())
      : null,
    capability: opt(d.capability),
    succeeded: d.succeeded,
    detail: opt(d.detail),
  };
}

/**
 * A link's state beside its id (engine 5381633de): the engine's `linked | withheld | none` when sent; from an older engine an id
 * is `linked` and a null id is `none` (it could not say more).
 */
export function linkOf(
  id: number | null | undefined,
  state: string | null | undefined,
): 'linked' | 'withheld' | 'none' {
  if (state === 'withheld') return 'withheld';
  if (state === 'none') return 'none';
  return id != null ? 'linked' : 'none';
}
