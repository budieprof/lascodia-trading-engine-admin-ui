/**
 * Validators for the three optional people's writes that close the I3 route-coverage gap: `POST registrations`,
 * `POST exposure` (both intel.register) and `POST questions` (intel.review). They MIRROR the engine's
 * `CreateResearchTrialRegistrationCommandValidator`, `DeclareResearchExposureCommandValidator` and
 * `CreateResearchQuestionCommandValidator` — keep them in step. Pure.
 */
import {
  DECISION_RULE_OPS,
  OUTCOME_FAMILIES_V1,
  type CreateQuestionRequest,
  type CreateRegistrationRequest,
  type DeclareExposureRequest,
} from '../types/ri.types';

/** `OutcomeFamilies.BarLength`: the timeframes the ledger knows. */
export const LEDGER_TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'] as const;
export const LINKED_RUN_KINDS = ['backtest', 'walk-forward', 'optimization', 'studio-run'] as const;

const time = (s: string | null | undefined): number => (s ? Date.parse(s) : NaN);
const family = (f: string) =>
  (OUTCOME_FAMILIES_V1 as readonly string[]).includes(f.trim().toLowerCase());
const tf = (t: string) =>
  (LEDGER_TIMEFRAMES as readonly string[]).includes(t.trim().toUpperCase()) ||
  t.trim().toUpperCase() === 'MN';

export function registrationProblems(r: CreateRegistrationRequest): string[] {
  const out: string[] = [];
  const h = r.hypothesis.trim();
  if (!h) out.push('State the hypothesis.');
  else if (h.length > 2000) out.push('The hypothesis is at most 2000 characters.');
  if (!family(r.family)) out.push(`family is one of: ${OUTCOME_FAMILIES_V1.join(', ')}.`);
  if (!r.symbol.trim() || r.symbol.trim().length > 20)
    out.push('Give the symbol (at most 20 characters).');
  if (!tf(r.timeframe)) out.push('timeframe is M1…MN1.');
  const from = time(r.fromUtc);
  const to = time(r.toUtc);
  if (Number.isNaN(from)) out.push('Give the window start.');
  if (Number.isNaN(to) || (!Number.isNaN(from) && to <= from))
    out.push('toUtc must be after fromUtc.');
  if (r.purpose !== 'Development' && r.purpose !== 'Confirmation')
    out.push('purpose is Development or Confirmation.');
  if (!Number.isInteger(r.plannedTrials) || r.plannedTrials < 1 || r.plannedTrials > 1_000_000)
    out.push('Planned trials: a whole number from 1 to 1,000,000.');
  if (r.design != null && (typeof r.design !== 'object' || Array.isArray(r.design)))
    out.push('design is a JSON object.');
  else if (r.design != null && JSON.stringify(r.design).length > 64_000)
    out.push('design is at most 64 KB.');
  if ((r.externalRef ?? '').length > 200)
    out.push('The external reference is at most 200 characters.');
  if ((r.idempotencyKey ?? '').length > 100)
    out.push('The idempotency key is at most 100 characters.');
  return out;
}

/** Parses the optional design text: '' → null; JSON object → value; anything else → an error string. */
export function parseDesign(text: string): {
  value: Record<string, unknown> | null;
  error: string | null;
} {
  const t = text.trim();
  if (!t) return { value: null, error: null };
  try {
    const v = JSON.parse(t) as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v))
      return { value: null, error: 'design is a JSON object.' };
    return { value: v as Record<string, unknown>, error: null };
  } catch {
    return { value: null, error: 'design is not valid JSON.' };
  }
}

export function exposureProblems(r: DeclareExposureRequest): string[] {
  const out: string[] = [];
  const key = r.producerKey.trim();
  if (!key || key.length > 150 || !/^[A-Za-z0-9._:/@-]+$/.test(key))
    out.push('producerKey is 1–150 characters of letters, digits and . _ : / @ -.');
  if (!r.symbol.trim() || r.symbol.trim().length > 20)
    out.push('Give the symbol (at most 20 characters).');
  if (!tf(r.timeframe)) out.push('timeframe is M1…MN1.');
  const from = time(r.fromUtc);
  const to = time(r.toUtc);
  if (Number.isNaN(from)) out.push('Give the window start.');
  if (Number.isNaN(to) || (!Number.isNaN(from) && to < from))
    out.push('toUtc must not be before fromUtc.');
  if (!family(r.family)) out.push('Unknown outcome family.');
  if (!Number.isInteger(r.trialCount) || r.trialCount < 0 || r.trialCount > 1_000_000)
    out.push('Trials: a whole number from 0 to 1,000,000.');
  if (!['Development', 'Confirmation', 'Monitoring'].includes(r.purpose))
    out.push('purpose is Development, Confirmation or Monitoring.');
  if (r.linkedRunKind && !(LINKED_RUN_KINDS as readonly string[]).includes(r.linkedRunKind))
    out.push(`linkedRunKind is one of: ${LINKED_RUN_KINDS.join(', ')}.`);
  if (r.linkedRunKind && !(Number.isInteger(r.linkedRunId) && (r.linkedRunId ?? 0) > 0))
    out.push('linkedRunId is required with linkedRunKind.');
  if ((r.notes ?? '').length > 2000) out.push('Notes are at most 2000 characters.');
  return out;
}

export function questionProblems(r: CreateQuestionRequest): string[] {
  const out: string[] = [];
  const t = r.title.trim();
  if (!t) out.push('Give the question a title.');
  else if (t.length > 400) out.push('The title is at most 400 characters.');
  const d = r.decision.trim();
  if (!d) out.push('Say which decision the question serves.');
  else if (d.length > 4000) out.push('The decision is at most 4000 characters.');
  if ((r.decisionOwner ?? '').length > 128)
    out.push('The decision owner is at most 128 characters.');
  if ((r.stopRule ?? '').length > 2000) out.push('The stop rule is at most 2000 characters.');
  if (!Number.isInteger(r.priority) || r.priority < -100 || r.priority > 100)
    out.push('Priority: a whole number from −100 to 100.');
  const ce = r.competingExplanations ?? [];
  if (ce.length > 20 || ce.some((c) => c.length > 1000))
    out.push('At most 20 competing explanations of 1000 characters.');
  const keys = r.identityKeys ?? [];
  if (keys.length > 50 || keys.some((k) => k.length > 100))
    out.push('At most 50 identity keys of 100 characters.');
  const rule = r.decisionRule;
  if (rule) {
    const ok =
      rule.criteria.length > 0 &&
      rule.criteria.length <= 20 &&
      rule.criteria.every(
        (c) =>
          (DECISION_RULE_OPS as readonly string[]).includes(c.op) &&
          !!c.label.trim() &&
          Number.isFinite(c.threshold),
      ) &&
      (rule.combine === 'all' || rule.combine === 'any');
    if (!ok)
      out.push(
        'A decision rule needs 1–20 criteria (op >=, >, <=, <, ==, intervalAbove, intervalBelow; a label; a finite threshold) and combine all|any.',
      );
  }
  return out;
}

/** One item per non-blank line (competing explanations), or per whitespace-separated token (identity keys). */
export function lines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

export function tokens(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** A `yyyy-MM-ddTHH:mm` (datetime-local, read as UTC) or date as an ISO UTC string; '' → null. */
export function utcOf(local: string): string | null {
  const t = local.trim();
  if (!t) return null;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(t)
    ? `${t}T00:00:00Z`
    : /(Z|[+-]\d{2}:\d{2})$/.test(t)
      ? t
      : `${t}Z`;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}
