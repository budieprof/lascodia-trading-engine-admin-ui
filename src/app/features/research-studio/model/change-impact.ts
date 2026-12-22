/**
 * Roadmap S1 "what this change affects" and "the save names its impact" — pure (specs drive them). The engine computes the
 * impact from stored rows; the console only groups and words it. A binding is ALWAYS untouched by a save: the panel says so
 * for every binding the engine lists, whatever else changed.
 */
import type {
  DraftSavedImpact,
  StudyChangeImpact,
  StudyImpactRun,
  StudyImpactTrial,
} from '../types/impact.types';

type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';

export const EFFECTS = ['unchanged', 'rescore', 'mayRefit', 'refit', 'removed'] as const;

export const EFFECT_TEXT: Record<string, string> = {
  unchanged: 'unchanged',
  rescore: 'rescore only',
  mayRefit: 'may refit',
  refit: 'refit',
  removed: 'removed',
};

export const EFFECT_TONE: Record<string, Tone> = {
  unchanged: 'ok',
  rescore: 'info',
  mayRefit: 'warn',
  refit: 'bad',
  removed: 'bad',
};

export function effectText(effect: string): string {
  return EFFECT_TEXT[effect] ?? effect;
}

/** How many trials (across every run) have each effect, in the engine's order; zero counts dropped. */
export function effectCounts(runs: readonly StudyImpactRun[]): { effect: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of runs)
    for (const t of r.trials) counts.set(String(t.effect), (counts.get(String(t.effect)) ?? 0) + 1);
  const known = EFFECTS.filter((e) => counts.has(e)).map((e) => ({
    effect: e as string,
    count: counts.get(e)!,
  }));
  const other = [...counts.entries()]
    .filter(([e]) => !(EFFECTS as readonly string[]).includes(e))
    .map(([effect, count]) => ({ effect, count }));
  return [...known, ...other];
}

/** The trials a change affects (anything not `unchanged`). */
export function affectedTrials(
  runs: readonly StudyImpactRun[],
): (StudyImpactTrial & { runId: number })[] {
  return runs.flatMap((r) =>
    r.trials.filter((t) => t.effect !== 'unchanged').map((t) => ({ ...t, runId: r.runId })),
  );
}

/** A side of the comparison in words: "revision 3" or "the current draft (version 9)". */
export function sideText(s: StudyChangeImpact['to'] | null): string {
  if (!s) return '—';
  if (s.kind === 'draft')
    return `the current draft${s.draftVersion != null ? ` (version ${s.draftVersion})` : ''}`;
  return `revision ${s.revisionNumber ?? s.revisionId ?? '?'}`;
}

/** Comparison target from the picker: `draft` or a revision id. */
export type ImpactTarget = 'draft' | number;

export function impactQuery(
  from: number | null,
  to: ImpactTarget,
): { fromRevisionId: number | null; toRevisionId: number | null } {
  return { fromRevisionId: from, toRevisionId: to === 'draft' ? null : to };
}

/** Comparing a revision with itself says nothing: refused before the call. */
export function impactProblem(from: number | null, to: ImpactTarget): string | null {
  return from !== null && to !== 'draft' && from === to
    ? 'Pick two different revisions (or the current draft).'
    : null;
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/**
 * A `study.draftSaved` event's `details.impact` (engine S1): the stages changed against the latest revision, what
 * recomputes, whether fits are needed and `bindingsTouched` (always 0). Null for a save recorded before the field.
 */
export function draftSavedImpact(
  details: Record<string, unknown> | null | undefined,
): DraftSavedImpact | null {
  const i = details?.['impact'];
  if (!i || typeof i !== 'object' || Array.isArray(i)) return null;
  const o = i as Record<string, unknown>;
  return {
    againstRevisionId:
      typeof o['againstRevisionId'] === 'number' ? (o['againstRevisionId'] as number) : null,
    changedStages: strings(o['changedStages']),
    recompute: strings(o['recompute']),
    requiresFits: o['requiresFits'] === true,
    bindingsTouched:
      typeof o['bindingsTouched'] === 'number' ? (o['bindingsTouched'] as number) : 0,
  };
}

/**
 * The answer to a holdout reservation, in the engine's words as returned — success or refusal. A shared-window refusal
 * (roadmap S2: two studies racing for one instrument and window; exactly one claim wins) ends with "Another study's claim on
 * this window committed first." and is shown verbatim, never rewritten.
 */
export function holdoutAnswer(
  r: { status?: boolean; message?: string | null } | null | undefined,
): {
  kind: 'error' | 'info';
  text: string;
} {
  const m = (r?.message ?? '').trim();
  return r?.status
    ? { kind: 'info', text: m || 'The holdout was reserved.' }
    : { kind: 'error', text: m || 'The holdout was not reserved.' };
}
