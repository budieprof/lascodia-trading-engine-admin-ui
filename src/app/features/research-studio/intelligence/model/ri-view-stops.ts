/**
 * View helpers for the RI-10 stopping pages (stops list, stop detail, decision summaries) — KPI figures are the ENGINE's
 * totals (gaps/ri), never counted here —, per-kind guidance for the reopening-event form, and the readable subject label of a decision
 * summary. Pure: `ri-view-stops.spec.ts` drives it.
 */
import type { RkTone } from '@shared/components/research-kit';

import type { ReopenEventDraft } from './ri-stopping';

/** The optional event fields, in form order. */
export type EventField =
  | 'materialDifference'
  | 'mechanism'
  | 'registrationId'
  | 'assumption'
  | 'newIndependentEvents'
  | 'capability'
  | 'correctedEvidence'
  | 'succeeded'
  | 'detail';

export const EVENT_FIELDS: readonly EventField[] = [
  'materialDifference',
  'mechanism',
  'registrationId',
  'assumption',
  'newIndependentEvents',
  'capability',
  'correctedEvidence',
  'succeeded',
  'detail',
];

/**
 * Which optional fields a reopening-event kind usually carries (guidance only: every field stays reachable under "Other
 * fields" and the engine's validator decides). Detail is always offered.
 */
const KIND_FIELDS: Record<string, readonly EventField[]> = {
  Proposal: ['materialDifference', 'mechanism', 'detail'],
  Registration: ['registrationId', 'materialDifference', 'detail'],
  AssumptionChanged: ['assumption', 'detail'],
  NewIndependentEvents: ['newIndependentEvents', 'detail'],
  DataCorrection: ['correctedEvidence', 'detail'],
  Repair: ['succeeded', 'detail'],
  Reproduction: ['succeeded', 'detail'],
  CapacityRestored: ['capability', 'detail'],
  ObservationAvailable: ['detail'],
  ControlRegistered: ['registrationId', 'detail'],
  DifferentQuestion: ['materialDifference', 'mechanism', 'detail'],
};

export function kindFields(kind: string): readonly EventField[] {
  return KIND_FIELDS[kind] ?? EVENT_FIELDS;
}

export function otherFields(kind: string): EventField[] {
  const k = kindFields(kind);
  return EVENT_FIELDS.filter((f) => !k.includes(f));
}

/** An "other" field that holds a value is shown, so nothing typed is ever hidden. */
export function fieldFilled(d: ReopenEventDraft, f: EventField): boolean {
  const v = d[f];
  if (typeof v === 'boolean') return f === 'correctedEvidence' ? v : !v;
  return String(v ?? '').trim() !== '';
}

/** The newest instant among the given ISO strings (null when none). */
export function newest(isos: readonly (string | null | undefined)[]): string | null {
  let best: string | null = null;
  let t = -Infinity;
  for (const s of isos) {
    if (!s) continue;
    const v = new Date(s).getTime();
    if (Number.isFinite(v) && v > t) {
      t = v;
      best = s;
    }
  }
  return best;
}

/** `investigation:21` → "Investigation #21"; an unknown shape stays verbatim. */
export function subjectLabel(subjectKey: string): string {
  const m = /^([a-z][a-z-]*):(\d+)$/i.exec(subjectKey);
  if (!m) return subjectKey;
  const kind = m[1].replace(/-/g, ' ');
  return `${kind.charAt(0).toUpperCase()}${kind.slice(1)} #${m[2]}`;
}

/** A tone for a count that signals attention. */
export function attention(n: number, tone: RkTone = 'warn'): RkTone | undefined {
  return n > 0 ? tone : undefined;
}
