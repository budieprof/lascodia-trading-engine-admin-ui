/**
 * W4 feature-studio document edits: `features.metadata.<output>` (type, unit, range, on-violation, id, description,
 * dependencies) and `features.ablation` (base set + learners). Byte-preserving span edits over the one study text.
 * Type/unit/min/max/onViolation join the features stage hash (a unit or type change means no fit is reused); the
 * description does not.
 */
import { removeJsonValue, setJsonValue } from './json-source';
import { docValue, isStudyIdentifier } from './data-edits';

export const FEATURE_TYPES = ['float', 'int', 'bool', 'category'] as const;
export const ON_VIOLATION = ['report', 'exclude'] as const;
export const MAX_METADATA = 256;

export interface FeatureMeta {
  id: string | null;
  description: string | null;
  type: string | null;
  unit: string | null;
  min: number | null;
  max: number | null;
  onViolation: string | null;
  dependsOn: string[];
  /** Set by a mined-feature copy; shown, never edited here. */
  provenance: Record<string, unknown> | null;
}

/** Metadata keys whose change invalidates reuse (they join the features stage hash). */
export const HASHED_META_KEYS = ['type', 'unit', 'min', 'max', 'onViolation'] as const;

export function readMetadata(text: string): Record<string, FeatureMeta> {
  const m = docValue(text, ['features', 'metadata']);
  if (!m || typeof m !== 'object' || Array.isArray(m)) return {};
  const out: Record<string, FeatureMeta> = {};
  for (const [name, raw] of Object.entries(m as Record<string, unknown>)) {
    const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const str = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : null);
    const n = (k: string) =>
      typeof v[k] === 'number' && Number.isFinite(v[k]) ? (v[k] as number) : null;
    out[name] = {
      id: str('id'),
      description: str('description'),
      type: str('type'),
      unit: str('unit'),
      min: n('min'),
      max: n('max'),
      onViolation: str('onViolation'),
      dependsOn: Array.isArray(v['dependsOn'])
        ? (v['dependsOn'] as unknown[]).filter((x): x is string => typeof x === 'string')
        : [],
      provenance:
        v['provenance'] && typeof v['provenance'] === 'object'
          ? (v['provenance'] as Record<string, unknown>)
          : null,
    };
  }
  return out;
}

export type MetaKey =
  | 'id'
  | 'description'
  | 'type'
  | 'unit'
  | 'min'
  | 'max'
  | 'onViolation'
  | 'dependsOn';

/**
 * Sets one metadata field of an output (null / '' / [] removes it). An entry left empty is removed, and an empty
 * `features.metadata` too, so a cleared form leaves the document as it was.
 */
export function setMetaField(text: string, output: string, key: MetaKey, value: unknown): string {
  const path = ['features', 'metadata', output, key];
  const empty =
    value === null ||
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && value.length === 0);
  let out = empty ? removeJsonValue(text, path) : setJsonValue(text, path, value);
  const entry = docValue(out, ['features', 'metadata', output]);
  if (entry && typeof entry === 'object' && Object.keys(entry).length === 0)
    out = removeJsonValue(out, ['features', 'metadata', output]);
  const all = docValue(out, ['features', 'metadata']);
  if (all && typeof all === 'object' && Object.keys(all).length === 0)
    out = removeJsonValue(out, ['features', 'metadata']);
  return out;
}

/** Whether changing `key` makes earlier fits non-reusable. */
export function invalidatesReuse(key: MetaKey): boolean {
  return (HASHED_META_KEYS as readonly string[]).includes(key);
}

export function metaProblems(
  meta: Readonly<Record<string, FeatureMeta>>,
  outputs: readonly string[],
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const ids = Object.values(meta)
    .map((m) => m.id)
    .filter((x): x is string => !!x);
  for (const [name, m] of Object.entries(meta)) {
    const p: string[] = [];
    if (outputs.length && !outputs.includes(name) && !m.provenance)
      p.push(`'${name}' is not an output of the feature program.`);
    if (m.id !== null && !isStudyIdentifier(m.id)) p.push('A feature id is a short identifier.');
    if (m.id !== null && ids.filter((x) => x === m.id).length > 1)
      p.push('Two features declare the same stable id.');
    if (m.description !== null && m.description.length > 2000)
      p.push('description is at most 2000 characters.');
    if (m.type !== null && !(FEATURE_TYPES as readonly string[]).includes(m.type))
      p.push(`type must be one of ${FEATURE_TYPES.join(' ')}.`);
    if (m.unit !== null && !/^[A-Za-z0-9_\-/%.]{1,32}$/.test(m.unit))
      p.push('unit is a short token (letters, digits, _ - / % .), e.g. "pips", "atr", "%".');
    if (m.min !== null && m.max !== null && m.min > m.max) p.push('min must not exceed max.');
    if (m.onViolation !== null && !(ON_VIOLATION as readonly string[]).includes(m.onViolation))
      p.push('onViolation must be report or exclude.');
    if (m.dependsOn.length > 64) p.push('At most 64 dependencies.');
    if (p.length) out[name] = p;
  }
  return out;
}

// ── Ablation ───────────────────────────────────────────────────────────────────────────────────────────

export interface AblationSpec {
  base: string;
  learners: string[] | null;
}

export function readAblation(text: string): AblationSpec | null {
  const a = docValue(text, ['features', 'ablation']) as Record<string, unknown> | undefined;
  if (!a || typeof a !== 'object') return null;
  return {
    base: typeof a['base'] === 'string' ? a['base'] : '',
    learners: Array.isArray(a['learners'])
      ? (a['learners'] as unknown[]).filter((x): x is string => typeof x === 'string')
      : null,
  };
}

export function setAblation(text: string, spec: AblationSpec | null): string {
  if (!spec) return removeJsonValue(text, ['features', 'ablation']);
  const v: Record<string, unknown> = { base: spec.base };
  if (spec.learners?.length) v['learners'] = spec.learners;
  return setJsonValue(text, ['features', 'ablation'], v);
}

/** The variant sets an ablation adds (`<base>-minus-<col>`), so the person sees the trial count before running. */
export function ablationVariants(
  base: string,
  sets: Readonly<Record<string, readonly string[]>>,
): string[] {
  return (sets[base] ?? []).map((c) => `${base}-minus-${c}`);
}

export function ablationProblems(
  spec: AblationSpec,
  sets: Readonly<Record<string, readonly string[]>>,
  learnerIds: readonly string[],
): string[] {
  const p: string[] = [];
  if (!(spec.base in sets)) p.push(`ablation.base '${spec.base}' is not a declared feature set.`);
  else if ((sets[spec.base] ?? []).length < 2)
    p.push('Ablation needs a base set with at least two features (each variant drops one).');
  if (spec.learners && spec.learners.length === 0)
    p.push('ablation.learners lists at least one learner id (or is omitted).');
  for (const l of spec.learners ?? [])
    if (!learnerIds.includes(l)) p.push(`'${l}' is not a declared learner.`);
  for (const v of ablationVariants(spec.base, sets))
    if (v in sets) p.push(`The ablation variant '${v}' collides with a declared set.`);
  return p;
}

/** Feature sets and learner ids of the study text (for the ablation pickers). */
export function setsAndLearners(text: string): {
  sets: Record<string, string[]>;
  learners: string[];
} {
  const s = docValue(text, ['features', 'sets']);
  const sets: Record<string, string[]> = {};
  if (s && typeof s === 'object' && !Array.isArray(s))
    for (const [k, v] of Object.entries(s as Record<string, unknown>))
      sets[k] = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  const l = docValue(text, ['learners']);
  const learners = Array.isArray(l)
    ? l
        .map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>)['id'] : null))
        .filter((x): x is string => typeof x === 'string')
    : [];
  return { sets, learners };
}
