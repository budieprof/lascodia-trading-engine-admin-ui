/**
 * The visual editor's writes. Each function takes the current source text and returns the new text,
 * touching only the span it changes (`json-source.ts`): comments, layout, unknown nodes and every value it
 * does not edit stay byte for byte. Cross-references are kept consistent — renaming a feature set or a
 * learner also renames it where ensembles name it — and a learner type change drops only the parameters the
 * new type cannot take (the engine would refuse them).
 */
import {
  appendJsonItem,
  nodeAt,
  nodeValue,
  parseJsonSource,
  removeJsonValue,
  renameJsonKey,
  setJsonValue,
  swapJsonItems,
  type JsonPath,
} from './json-source';
import {
  FALLBACK_LEARNERS,
  LEARNER_PARAMS,
  type FieldSpec,
  canonicalUtc,
  isIsoDate,
  isoToUtcMillis,
} from './study-schema';
import type { SearchState, StudyModel } from './study-model';
import type { LearnerSpec } from '../research-studio.types';

function valueAt(text: string, path: JsonPath): unknown {
  const n = nodeAt(parseJsonSource(text).root, path);
  return n ? nodeValue(n) : undefined;
}

/**
 * Sets (or with `undefined`, removes) a scalar field. Removing returns the field to the engine default; the
 * schema's required fields are never removed. A date is written as canonical UTC unless the text already
 * names the same instant (then nothing changes).
 */
export function setField(text: string, spec: FieldSpec, value: unknown): string {
  if (spec.locked) return text;
  if (value === undefined) return spec.required ? text : removeJsonValue(text, spec.path);
  if (spec.kind === 'date' && typeof value === 'string') {
    const current = valueAt(text, spec.path);
    if (
      typeof current === 'string' &&
      isIsoDate(current) &&
      isIsoDate(value) &&
      isoToUtcMillis(current) === isoToUtcMillis(value)
    )
      return text;
    if (isIsoDate(value)) value = canonicalUtc(isoToUtcMillis(value));
  }
  return setJsonValue(text, spec.path, value);
}

// ── Feature sets ─────────────────────────────────────────────────────────────

export function addFeatureSet(text: string, name: string, outputs: readonly string[]): string {
  return setJsonValue(text, ['features', 'sets', name], [...outputs]);
}

export function setFeatureSetOutputs(
  text: string,
  name: string,
  outputs: readonly string[],
): string {
  return setJsonValue(text, ['features', 'sets', name], [...outputs]);
}

export function removeFeatureSet(text: string, name: string): string {
  return removeJsonValue(text, ['features', 'sets', name]);
}

/** Renames a set in place and in every ensemble that names it. */
export function renameFeatureSet(
  text: string,
  from: string,
  to: string,
  model: StudyModel,
): string {
  let out = renameJsonKey(text, ['features', 'sets'], from, to);
  for (const e of model.ensembles)
    if (e.representable && e.featureSet === from)
      out = setJsonValue(out, [...e.path, 'featureSet'], to);
  return out;
}

// ── Learners ─────────────────────────────────────────────────────────────────

export function addLearner(text: string, learner: { id: string; type: string }): string {
  return appendJsonItem(text, ['learners'], { id: learner.id, type: learner.type });
}

export function removeLearner(text: string, index: number): string {
  return removeJsonValue(text, ['learners', index]);
}

/** Moves a learner up (-1) or down (+1): the two entries exchange their exact text. */
export function moveLearner(text: string, index: number, direction: -1 | 1): string {
  const arr = valueAt(text, ['learners']);
  const to = index + direction;
  if (!Array.isArray(arr) || to < 0 || to >= arr.length) return text;
  return swapJsonItems(text, ['learners'], index, to);
}

/** Renames a learner and every ensemble member that names it (including searched variants `id.k`). */
export function renameLearner(text: string, index: number, to: string, model: StudyModel): string {
  const from = model.learners[index]?.learnerId;
  let out = setJsonValue(text, ['learners', index, 'id'], to);
  if (!from || from === to) return out;
  for (const e of model.ensembles) {
    if (!e.representable) continue;
    const next = e.members.map((m) =>
      m === from ? to : m.startsWith(`${from}.`) ? `${to}${m.slice(from.length)}` : m,
    );
    if (next.some((m, i) => m !== e.members[i]))
      out = setJsonValue(out, [...e.path, 'members'], next);
  }
  return out;
}

/** Sets an explicit parameter (`undefined` = inherit the learner default again). */
export function setLearnerParam(
  text: string,
  index: number,
  param: (typeof LEARNER_PARAMS)[number],
  value: number | undefined,
): string {
  return value === undefined
    ? removeJsonValue(text, ['learners', index, param])
    : setJsonValue(text, ['learners', index, param], value);
}

/**
 * Changes a learner's type. Explicit parameters and search dimensions the new type does not take are removed
 * (listed in `dropped` so the editor can say what went); everything else on the learner is kept.
 */
export function changeLearnerType(
  text: string,
  index: number,
  type: string,
  specs: readonly LearnerSpec[] = FALLBACK_LEARNERS,
): { text: string; dropped: string[] } {
  const spec = specs.find((s) => s.type === type);
  let out = setJsonValue(text, ['learners', index, 'type'], type);
  const dropped: string[] = [];
  const learner = valueAt(out, ['learners', index]) as Record<string, unknown> | undefined;
  if (!spec || !learner || typeof learner !== 'object') return { text: out, dropped };
  for (const p of LEARNER_PARAMS) {
    if (learner[p] !== undefined && !spec.parameters.some((sp) => sp.name === p)) {
      out = removeJsonValue(out, ['learners', index, p]);
      dropped.push(p);
    }
  }
  const space = (learner['search'] as Record<string, unknown> | undefined)?.['space'];
  if (space && typeof space === 'object' && !Array.isArray(space)) {
    for (const k of Object.keys(space)) {
      if (!spec.parameters.some((sp) => sp.name === k)) {
        out = removeJsonValue(out, ['learners', index, 'search', 'space', k]);
        dropped.push(`search ${k}`);
      }
    }
  }
  return { text: out, dropped };
}

/** Writes (or with `null`, removes) a learner's bounded search. */
export function setLearnerSearch(text: string, index: number, search: SearchState | null): string {
  if (!search) return removeJsonValue(text, ['learners', index, 'search']);
  const body: Record<string, unknown> = { mode: search.mode };
  if (search.budget != null) body['budget'] = search.budget;
  body['space'] = search.space;
  const current = valueAt(text, ['learners', index, 'search']);
  if (current && typeof current === 'object' && !Array.isArray(current)) {
    // Field by field, so an unchanged part keeps its bytes.
    let out = setJsonValue(text, ['learners', index, 'search', 'mode'], search.mode);
    out =
      search.budget != null
        ? setJsonValue(out, ['learners', index, 'search', 'budget'], search.budget)
        : removeJsonValue(out, ['learners', index, 'search', 'budget']);
    const curSpace = (current as Record<string, unknown>)['space'];
    if (curSpace && typeof curSpace === 'object' && !Array.isArray(curSpace)) {
      for (const k of Object.keys(curSpace))
        if (!(k in search.space))
          out = removeJsonValue(out, ['learners', index, 'search', 'space', k]);
      for (const [k, v] of Object.entries(search.space))
        out = setJsonValue(out, ['learners', index, 'search', 'space', k], v);
      return out;
    }
    return setJsonValue(out, ['learners', index, 'search', 'space'], search.space);
  }
  return setJsonValue(text, ['learners', index, 'search'], body);
}

// ── Ensembles and event studies ──────────────────────────────────────────────

export function addEnsemble(
  text: string,
  e: { id: string; featureSet: string; members: string[] },
): string {
  return appendJsonItem(text, ['ensembles'], {
    id: e.id,
    featureSet: e.featureSet,
    members: e.members,
  });
}

export function removeEnsemble(text: string, index: number): string {
  const out = removeJsonValue(text, ['ensembles', index]);
  const left = valueAt(out, ['ensembles']);
  return Array.isArray(left) && left.length === 0 ? removeJsonValue(out, ['ensembles']) : out;
}

export function setEnsembleField(
  text: string,
  index: number,
  key: 'id' | 'featureSet' | 'members' | 'weights',
  value: unknown,
): string {
  return value === undefined || value === null
    ? removeJsonValue(text, ['ensembles', index, key])
    : setJsonValue(text, ['ensembles', index, key], value);
}

export function addEventStudy(
  text: string,
  e: { id: string; event: string; side: string; horizons: number[] },
): string {
  return appendJsonItem(text, ['eventStudies'], {
    id: e.id,
    event: e.event,
    side: e.side,
    horizons: e.horizons,
  });
}

export function removeEventStudy(text: string, index: number): string {
  const out = removeJsonValue(text, ['eventStudies', index]);
  const left = valueAt(out, ['eventStudies']);
  return Array.isArray(left) && left.length === 0 ? removeJsonValue(out, ['eventStudies']) : out;
}

export function setEventStudyField(
  text: string,
  index: number,
  key: 'id' | 'event' | 'side' | 'horizons' | 'onset',
  value: unknown,
): string {
  return value === undefined || value === null
    ? removeJsonValue(text, ['eventStudies', index, key])
    : setJsonValue(text, ['eventStudies', index, key], value);
}

// ── Parsing helpers for form inputs ──────────────────────────────────────────

/** "1, 2.5,3" → [1, 2.5, 3]; null when any entry is not a number. */
export function parseNumberList(input: string): number[] | null {
  const parts = input.split(/[,\s]+/).filter(Boolean);
  const nums = parts.map(Number);
  return nums.every((n) => Number.isFinite(n)) ? nums : null;
}

/** "EURUSD, GBPUSD" → ["EURUSD", "GBPUSD"] (trimmed, empty entries dropped). */
export function parseStringList(input: string): string[] {
  return input
    .split(/[,\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** A fresh id not in `taken` (`base`, `base2`, `base3`…). */
export function uniqueId(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  for (let i = 2; ; i++) if (!taken.includes(`${base}${i}`)) return `${base}${i}`;
}
