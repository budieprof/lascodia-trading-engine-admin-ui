/**
 * W4 target editor model (engine `Core/StudyTargets.cs` `StudyTargetCatalog`, `Core/TargetExpression.cs`): the
 * target family and task type, its parameters, a custom expression, a binary class map and the value threshold of
 * value tasks. Byte-preserving edits over the study text; the catalogue (`GET target-catalog`) is the source of the
 * families, parameters and expression vocabulary. Client checks only mirror the engine — `validate` and
 * `target-preview` remain authoritative.
 */
import { removeJsonValue, setJsonValue } from './json-source';
import { docValue } from './data-edits';
import type { StudyTargetDoc, TargetCatalog, TargetFamily, TaskType } from '../types/data.types';

/** Target members a family can name in its `parameters` (atrPeriod/horizonBars are kept for every family). */
export const TARGET_PARAM_KEYS = [
  'profitAtr',
  'stopAtr',
  'returnAtr',
  'expression',
  'classMap',
  'side',
] as const;
export const DEFAULT_EXPRESSION = 'fwd_close(1) > close';

export function readTarget(text: string): StudyTargetDoc {
  const t = (docValue(text, ['target']) ?? {}) as Record<string, unknown>;
  const n = (k: string) =>
    typeof t[k] === 'number' && Number.isFinite(t[k]) ? (t[k] as number) : undefined;
  const s = (k: string) => (typeof t[k] === 'string' ? (t[k] as string) : null);
  const cm = t['classMap'];
  return {
    type: s('type') ?? 'longBarrierFirst',
    returnAtr: n('returnAtr') ?? null,
    atrPeriod: n('atrPeriod'),
    profitAtr: n('profitAtr'),
    stopAtr: n('stopAtr'),
    horizonBars: n('horizonBars'),
    taskType: s('taskType'),
    expression: s('expression'),
    classMap:
      cm && typeof cm === 'object' && !Array.isArray(cm)
        ? (Object.fromEntries(
            Object.entries(cm as Record<string, unknown>).filter(([, v]) => typeof v === 'string'),
          ) as Record<string, string>)
        : null,
    side: s('side'),
  };
}

export function readValueThreshold(text: string): number | null {
  const v = docValue(text, ['evaluation', 'valueThreshold']);
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function familyOf(catalog: TargetCatalog | null, type: string): TargetFamily | null {
  return catalog?.families.find((f) => f.type === type) ?? null;
}

/** The task a target runs as: declared, else the first task its family serves (engine `StudyTaskTypes.Of`). */
export function effectiveTask(target: StudyTargetDoc, family: TargetFamily | null): TaskType {
  const declared = target.taskType;
  if (declared === 'binary' || declared === 'regression' || declared === 'ranking') return declared;
  const first = family?.taskTypes[0];
  return first === 'regression' || first === 'ranking' ? first : 'binary';
}

export function familiesForTask(
  catalog: TargetCatalog | null,
  task: TaskType | null,
): TargetFamily[] {
  const all = catalog?.families ?? [];
  return task ? all.filter((f) => f.taskTypes.includes(task)) : [...all];
}

/** Whether the target member `key` applies to `family` (barrier distances, return threshold, expression, …). */
export function paramApplies(family: TargetFamily | null, key: string): boolean {
  if (key === 'atrPeriod' || key === 'horizonBars') return true;
  if (!family) return key !== 'expression' && key !== 'classMap';
  return family.parameters.includes(key);
}

/**
 * Changes the target type: members the new family does not take are removed (the engine would refuse or ignore them),
 * a declared task type the family does not serve is replaced by its first one, a custom expression gets a starting
 * expression, and a binary-only value threshold is dropped.
 */
export function changeTargetType(text: string, family: TargetFamily): string {
  let out = setJsonValue(text, ['target', 'type'], family.type);
  for (const k of TARGET_PARAM_KEYS)
    if (!paramApplies(family, k)) out = removeJsonValue(out, ['target', k]);
  const t = readTarget(out);
  if (t.taskType && !family.taskTypes.includes(t.taskType))
    out = setJsonValue(out, ['target', 'taskType'], family.taskTypes[0]);
  if (family.type === 'customExpression' && !t.expression)
    out = setJsonValue(out, ['target', 'expression'], DEFAULT_EXPRESSION);
  if (effectiveTask(readTarget(out), family) === 'binary')
    out = removeJsonValue(out, ['evaluation', 'valueThreshold']);
  return out;
}

/** Declares the task type (null returns it to the family's default) and drops what the task cannot take. */
export function setTaskType(
  text: string,
  task: TaskType | null,
  family: TargetFamily | null,
): string {
  let out = task
    ? setJsonValue(text, ['target', 'taskType'], task)
    : removeJsonValue(text, ['target', 'taskType']);
  const eff = effectiveTask(readTarget(out), family);
  if (eff !== 'binary') out = removeJsonValue(out, ['target', 'classMap']);
  else out = removeJsonValue(out, ['evaluation', 'valueThreshold']);
  return out;
}

export function setTargetField(
  text: string,
  key: 'atrPeriod' | 'profitAtr' | 'stopAtr' | 'horizonBars' | 'returnAtr' | 'expression' | 'side',
  value: number | string | null,
): string {
  if (value === null || value === '') return removeJsonValue(text, ['target', key]);
  return setJsonValue(text, ['target', key], value);
}

export function setClassMap(text: string, map: Record<string, string> | null): string {
  if (!map) return removeJsonValue(text, ['target', 'classMap']);
  return setJsonValue(text, ['target', 'classMap'], { '0': map['0'] ?? '', '1': map['1'] ?? '' });
}

export function setValueThreshold(text: string, v: number | null): string {
  if (v === null) return removeJsonValue(text, ['evaluation', 'valueThreshold']);
  return setJsonValue(text, ['evaluation', 'valueThreshold'], v);
}

export function classMapProblems(map: Record<string, string> | null, task: TaskType): string[] {
  if (!map) return [];
  const p: string[] = [];
  if (task !== 'binary') p.push('A class map applies to binary tasks only.');
  const keys = Object.keys(map).sort();
  if (keys.join(',') !== '0,1')
    p.push('A binary class map has exactly the keys "0" and "1" (1 = the declared event).');
  const names = Object.values(map);
  if (names.some((n) => n.length < 1 || n.length > 40) || new Set(names).size !== names.length)
    p.push('Class names are 1–40 characters and distinct.');
  return p;
}

export function valueThresholdProblems(v: number | null, task: TaskType): string[] {
  if (v === null) return [];
  const p: string[] = [];
  if (!Number.isFinite(v) || Math.abs(v) > 1000)
    p.push('valueThreshold must be a finite number within ±1000.');
  if (task === 'binary')
    p.push(
      'valueThreshold applies to regression and ranking tasks; a binary task uses decisionThreshold.',
    );
  return p;
}

export interface ExpressionHint {
  severity: 'error' | 'warning';
  message: string;
}

/**
 * A quick lint of a custom target expression against the catalogue vocabulary (the engine's compiler decides): a name
 * that is not a built-in is an error — a target can never read a feature output — and every `fwd_*` call's last
 * argument must be a literal offset 1…horizon.
 */
export function lintExpression(
  expression: string,
  catalog: TargetCatalog | null,
  horizon: number,
  featureOutputs: readonly string[] = [],
): ExpressionHint[] {
  const out: ExpressionHint[] = [];
  const expr = expression.trim();
  if (!expr) return [{ severity: 'error', message: 'A custom target needs an expression.' }];
  if (!catalog) return out;
  const known = new Set([
    ...Object.keys(catalog.expressionIdentifiers),
    ...Object.keys(catalog.expressionFutureOperators),
    ...Object.keys(catalog.expressionFunctions),
    'true',
    'false',
    'and',
    'or',
    'not',
  ]);
  const seen = new Set<string>();
  for (const m of expr.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
    const name = m[0];
    if (known.has(name) || seen.has(name)) continue;
    seen.add(name);
    out.push({
      severity: 'error',
      message: featureOutputs.includes(name)
        ? `'${name}' is a feature output: a target can never read a feature (that would leak the label into the inputs).`
        : `'${name}' is not a target-language name (see the catalogue below).`,
    });
  }
  for (const m of expr.matchAll(/\b(fwd_[a-z_]+)\s*\(([^()]*)\)/g)) {
    const args = m[2].split(',').map((a) => a.trim());
    const last = args[args.length - 1];
    if (!/^\d+$/.test(last))
      out.push({
        severity: 'error',
        message: `${m[1]}: the offset must be a literal number 1…${horizon}.`,
      });
    else if (Number(last) < 1 || Number(last) > horizon)
      out.push({
        severity: 'error',
        message: `${m[1]}(…, ${last}) reads past the horizon: offsets are 1…${horizon}.`,
      });
  }
  let depth = 0;
  for (const ch of expr) {
    if (ch === '(') depth++;
    else if (ch === ')' && --depth < 0) break;
  }
  if (depth !== 0) out.push({ severity: 'error', message: 'Unbalanced parentheses.' });
  return out;
}

// ── Working copy (the editor stages a target, then applies it to the draft or saves it alone) ──────────────────

/** Target members the editor writes (entry / simultaneous / timeout are fixed by schema v1 and never touched). */
export const WRITTEN_TARGET_KEYS = [
  'type',
  'taskType',
  'atrPeriod',
  'profitAtr',
  'stopAtr',
  'horizonBars',
  'returnAtr',
  'expression',
  'classMap',
  'side',
] as const;

/** The staged target after a family change (members the family does not take are dropped). */
export function withFamily(t: StudyTargetDoc, family: TargetFamily): StudyTargetDoc {
  const next: StudyTargetDoc = { ...t, type: family.type };
  for (const k of TARGET_PARAM_KEYS) if (!paramApplies(family, k)) next[k] = null;
  if (next.taskType && !family.taskTypes.includes(next.taskType))
    next.taskType = family.taskTypes[0] ?? null;
  if (family.type === 'customExpression' && !next.expression) next.expression = DEFAULT_EXPRESSION;
  if (paramApplies(family, 'side') && family.type === 'crossSectionalRank' && !next.side)
    next.side = 'long';
  return next;
}

export function withTask(
  t: StudyTargetDoc,
  task: TaskType | null,
  family: TargetFamily | null,
): StudyTargetDoc {
  const next: StudyTargetDoc = { ...t, taskType: task };
  if (effectiveTask(next, family) !== 'binary') next.classMap = null;
  return next;
}

/**
 * Writes the staged target into the study text, member by member (unchanged members keep their bytes). `keep` names
 * members written in a form the editor cannot show (source-only): they are left exactly as written, never removed.
 */
export function writeTarget(
  text: string,
  t: StudyTargetDoc,
  keep: ReadonlySet<string> = new Set(),
): string {
  let out = text;
  for (const k of WRITTEN_TARGET_KEYS) {
    if (keep.has(k)) continue;
    const v = t[k];
    const empty = v === null || v === undefined || v === '';
    if (k === 'type') {
      if (!empty) out = setJsonValue(out, ['target', 'type'], v);
      continue;
    }
    out = empty ? removeJsonValue(out, ['target', k]) : setJsonValue(out, ['target', k], v);
  }
  return out;
}

/** The staged target as `PUT draft/target` sends it: absent members take the engine defaults. */
export function targetForSave(t: StudyTargetDoc): StudyTargetDoc {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t)) if (v !== null && v !== undefined && v !== '') out[k] = v;
  return out as unknown as StudyTargetDoc;
}

/** Same staged target as the document's (ignoring absent vs null). */
export function sameTarget(a: StudyTargetDoc, b: StudyTargetDoc): boolean {
  const norm = (t: StudyTargetDoc) => {
    const o = targetForSave(t) as unknown as Record<string, unknown>;
    return JSON.stringify(
      Object.keys(o)
        .sort()
        .map((k) => [k, o[k]]),
    );
  };
  return norm(a) === norm(b);
}
