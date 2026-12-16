/**
 * Agent activity and import-queue decisions, pure (specs drive them directly): the import candidate's failed checks,
 * a step's own actions, the editable import record and the checks the engine's `OverrideResearchImportCommandValidator`
 * makes (statement 1–4000, ≤ 200 numbers, note 1–2000).
 */
import type {
  ImportExtraction,
  ResearchAgentAction,
  ResearchImportCandidate,
} from '../types/ri.types';

export interface ImportCheckRow {
  kind: string;
  field: string;
  detail: string;
}

/** `check` as rows when it is an array of `{kind, field, detail}`; null otherwise (shown as JSON). */
export function importChecks(check: unknown): ImportCheckRow[] | null {
  if (!Array.isArray(check)) return null;
  const rows: ImportCheckRow[] = [];
  for (const c of check) {
    if (!c || typeof c !== 'object') return null;
    const o = c as Record<string, unknown>;
    rows.push({
      kind: String(o['kind'] ?? ''),
      field: String(o['field'] ?? ''),
      detail: String(o['detail'] ?? ''),
    });
  }
  return rows;
}

/** The actions recorded for one step, in call order. */
export function stepActions(
  actions: readonly ResearchAgentAction[],
  stepId: number,
): ResearchAgentAction[] {
  return actions.filter((a) => a.agentStepId === stepId).sort((a, b) => a.callIndex - b.callIndex);
}

/** An editable copy of a candidate's proposed record (a blank record of its kind when it proposed none). */
export function editableExtraction(
  c: Pick<ResearchImportCandidate, 'proposed' | 'recordKind'>,
): ImportExtraction {
  const p = c.proposed;
  return {
    recordKind: p?.recordKind ?? c.recordKind ?? 'finding',
    trialId: p?.trialId ?? null,
    title: p?.title ?? '',
    hypothesis: p?.hypothesis ?? null,
    statement: p?.statement ?? '',
    statementQuote: p?.statementQuote ?? '',
    outcome: p?.outcome ?? '',
    outcomeQuote: p?.outcomeQuote ?? '',
    ruleDeclaredBeforeResults: p?.ruleDeclaredBeforeResults ?? false,
    criteria: (p?.criteria ?? []).map((x) => ({ ...x })),
    stages: (p?.stages ?? []).map((x) => ({ ...x })),
    executedImplementation: p?.executedImplementation ?? null,
    numbers: (p?.numbers ?? []).map((x) => ({ ...x })),
    references: [...(p?.references ?? [])],
    limits: p?.limits ?? null,
  };
}

export const IMPORT_NOTE_MAX = 2000;
export const IMPORT_STATEMENT_MAX = 4000;
export const IMPORT_NUMBERS_MAX = 200;

/** Problems of an edited record (mirror of the engine validator). */
export function extractionProblems(r: ImportExtraction): string[] {
  const p: string[] = [];
  if (!r.statement.trim()) p.push('The statement is required.');
  if (r.statement.length > IMPORT_STATEMENT_MAX)
    p.push(`The statement is longer than ${IMPORT_STATEMENT_MAX} characters.`);
  if (r.numbers.length > IMPORT_NUMBERS_MAX) p.push(`At most ${IMPORT_NUMBERS_MAX} numbers.`);
  r.numbers.forEach((n, i) => {
    if (!n.label.trim()) p.push(`Number ${i + 1} needs a label.`);
    if (!Number.isFinite(n.value)) p.push(`Number ${i + 1} needs a numeric value.`);
  });
  return p;
}

/** The record as sent: trimmed text, empty optional text as null, references without blanks. */
export function cleanExtraction(r: ImportExtraction): ImportExtraction {
  const opt = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
  return {
    ...r,
    title: r.title.trim(),
    hypothesis: opt(r.hypothesis),
    statement: r.statement.trim(),
    statementQuote: r.statementQuote.trim(),
    outcome: r.outcome.trim(),
    outcomeQuote: r.outcomeQuote.trim(),
    limits: opt(r.limits),
    references: r.references.map((x) => x.trim()).filter(Boolean),
    numbers: r.numbers.map((n) => ({
      label: n.label.trim(),
      value: Number(n.value),
      unit: opt(n.unit),
      population: opt(n.population),
      quote: n.quote.trim(),
    })),
  };
}
