/**
 * Build › Target (owner decision 2026-12-23: ONE target editor, the catalogue-driven one): what the Study tab's visual
 * Target form used to add, ported here — the schema's per-field defaults ("explicit" / "inherited: 14") with reset to
 * default, the schema's range checks, the engine's per-field diagnostics, source-only values ("edit it in the source")
 * that the form never overwrites, and the fixed entry / both-barriers / expiry rules shown read-only. Pure.
 */
import type { StudyDiagnostic } from '../research-studio.types';
import type { StudyTargetDoc } from '../types/data.types';
import { toEnginePath } from './json-source';
import { type FieldSpec, STUDY_SECTIONS, checkFieldValue } from './study-schema';
import type { FieldState, StudyModel } from './study-model';

/** The target members the schema describes (the visual form's fields). */
export const TARGET_FIELD_SPECS: readonly FieldSpec[] =
  STUDY_SECTIONS.find((s) => s.id === 'target')?.fields ?? [];

/** Schema v1 allows one value each: shown, never edited. */
export const LOCKED_TARGET_KEYS = ['entry', 'simultaneous', 'timeout'] as const;

/** The members the target editor writes and the schema bounds (numbers). */
export const RANGED_TARGET_KEYS = [
  'atrPeriod',
  'horizonBars',
  'profitAtr',
  'stopAtr',
  'returnAtr',
] as const;

export function targetSpec(key: string): FieldSpec | null {
  return TARGET_FIELD_SPECS.find((s) => s.path[1] === key) ?? null;
}

/** "14" for a member with a default, "none" for an optional one without, null when the schema names no default. */
export function inheritedText(key: string): string | null {
  const s = targetSpec(key);
  if (!s) return null;
  if (s.default === undefined || s.default === null) return s.nullable ? 'none' : null;
  return String(s.default);
}

/** Whether the STAGED target writes this member itself (else the engine default applies). */
export function isExplicit(t: StudyTargetDoc, key: string): boolean {
  const v = (t as unknown as Record<string, unknown>)[key];
  return v !== undefined && v !== null && v !== '';
}

/** A member can go back to its default when the schema has one (or it may be omitted) and it is not fixed. */
export function canReset(key: string): boolean {
  const s = targetSpec(key);
  return !!s && !s.locked && !s.required && (s.default !== undefined || !!s.nullable);
}

/** The schema's range check of one staged member (null = fine or not set). */
export function rangeProblem(t: StudyTargetDoc, key: string): string | null {
  const s = targetSpec(key);
  const v = (t as unknown as Record<string, unknown>)[key];
  if (!s || v === undefined || v === null || v === '') return null;
  return checkFieldValue(s, v);
}

/** Every range problem of the staged target (they block Apply and Save target only). */
export function rangeProblems(t: StudyTargetDoc): string[] {
  return RANGED_TARGET_KEYS.map((k) => rangeProblem(t, k)).filter((p): p is string => !!p);
}

/** The document's state of one target member (explicit / inherited / source-only), from the one typed model. */
export function targetField(model: StudyModel | null, key: string): FieldState | null {
  return model?.fields.find((f) => f.path[0] === 'target' && f.path[1] === key) ?? null;
}

/** A member written in a form the editor cannot show (wrong type …): source-only, never overwritten by the form. */
export function isSourceOnly(model: StudyModel | null, key: string): boolean {
  const f = targetField(model, key);
  return !!f && f.present && !f.representable;
}

/** The members the form must leave as written (source-only). */
export function sourceOnlyKeys(model: StudyModel | null): ReadonlySet<string> {
  return new Set(
    (model?.fields ?? [])
      .filter((f) => f.path[0] === 'target' && f.present && !f.representable)
      .map((f) => String(f.path[1])),
  );
}

/** The 1-based source line of a member (its source-only node), for "edit it in the source". */
export function sourceLineOf(model: StudyModel | null, key: string): number {
  const ep = toEnginePath(['target', key]);
  return model?.sourceOnly.find((n) => n.enginePath === ep)?.line ?? 1;
}

/** The engine's diagnostics of one target member (`$.target.<key>` and anything below it). */
export function diagnosticsOf(
  diagnostics: readonly StudyDiagnostic[],
  key: string,
): StudyDiagnostic[] {
  const ep = toEnginePath(['target', key]);
  return diagnostics.filter(
    (d) => d.path === ep || d.path.startsWith(`${ep}.`) || d.path.startsWith(`${ep}[`),
  );
}

/** Diagnostics of the target that name no member the form shows (shown once, above the form). */
export function otherTargetDiagnostics(
  diagnostics: readonly StudyDiagnostic[],
  shownKeys: readonly string[],
): StudyDiagnostic[] {
  const root = toEnginePath(['target']);
  return diagnostics.filter(
    (d) =>
      (d.path === root || d.path.startsWith(`${root}.`)) &&
      !shownKeys.some((k) => diagnosticsOf([d], k).length > 0),
  );
}

/** The fixed members as the document has them (else the schema's one value). */
export function lockedValue(model: StudyModel | null, key: string): string {
  const f = targetField(model, key);
  const v = f?.effective ?? targetSpec(key)?.default;
  return v === undefined || v === null ? 'not sent' : String(v);
}

/** The Study tab's read-only Target summary: label, effective value and whether it is written or inherited. */
export function targetSummary(
  model: StudyModel | null,
): { key: string; label: string; value: string; explicit: boolean; sourceOnly: boolean }[] {
  return TARGET_FIELD_SPECS.filter((s) => !s.appliesWhen || s.appliesWhen(model?.value ?? {})).map(
    (s) => {
      const key = String(s.path[1]);
      const f = targetField(model, key);
      const v = f?.effective ?? s.default;
      return {
        key,
        label: s.label,
        value: v === undefined || v === null ? (s.nullable ? 'none' : 'not set') : String(v),
        explicit: !!f?.present,
        sourceOnly: !!f && f.present && !f.representable,
      };
    },
  );
}
