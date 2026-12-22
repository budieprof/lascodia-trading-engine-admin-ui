/**
 * Portfolio Intelligence PI-4 "Investigate" decisions, pure (specs drive them directly). Every payload is the engine's;
 * nothing here computes a quantity, a verdict or a decision. A payload that is not the expected shape is unavailable.
 */
import type {
  CommissionAlternativePayload,
  CommissionFirstTestPayload,
  CommissionForecastPayload,
  CommissionMemoryCheckPayload,
  CommissionObservationPayload,
  CommissionReturnPathPayload,
  CommissionReturnVerdictPayload,
  CommissionStoppingOutcomePayload,
  CommissionStoppingRulePayload,
  PortfolioCommissionDto,
  PortfolioJudgmentMetricsPayload,
  PortfolioProposalDto,
  ProposalCritiquePayload,
} from '../types/pi-investigate.types';

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const obj = <T>(v: unknown): T | null => (isObj(v) ? (v as T) : null);

export function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}
export function ids(v: unknown): number[] {
  return Array.isArray(v)
    ? v.filter((x): x is number => typeof x === 'number' && Number.isFinite(x))
    : [];
}

/** The commission's payloads, read defensively (null = the engine sent none / an unreadable one). */
export interface CommissionView {
  observation: CommissionObservationPayload | null;
  evidenceRefs: string[];
  rivals: string[];
  alternatives: CommissionAlternativePayload[];
  firstTest: CommissionFirstTestPayload | null;
  stoppingRule: CommissionStoppingRulePayload | null;
  returnPath: CommissionReturnPathPayload | null;
  forecast: CommissionForecastPayload | null;
  memoryCheck: CommissionMemoryCheckPayload | null;
  returnVerdict: CommissionReturnVerdictPayload | null;
  stoppingOutcome: CommissionStoppingOutcomePayload | null;
  subjects: number[];
}

/** The words for a payload field the engine left out: never a zero. */
export const NOT_RECORDED_TEXT = 'not recorded';

/** A count / amount from a JSON payload with its unit, or "not recorded" (a missing field is not 0). */
export function recorded(v: unknown, unit: string): string {
  return typeof v === 'number' && Number.isFinite(v)
    ? `${v} ${unit}`
    : `${unit}: ${NOT_RECORDED_TEXT}`;
}

/** A probability (0..1) from a payload as a percentage, or "not recorded". */
export function probabilityText(v: unknown): string {
  return typeof v === 'number' && Number.isFinite(v)
    ? `${(v * 100).toFixed(0)} %`
    : NOT_RECORDED_TEXT;
}

export function commissionView(c: PortfolioCommissionDto): CommissionView {
  return {
    observation: obj(c.observation),
    evidenceRefs: strings(c.evidenceRefs),
    rivals: strings(c.rivals),
    alternatives: Array.isArray(c.alternatives)
      ? (c.alternatives.filter(
          (a) => isObj(a) && typeof a['key'] === 'string',
        ) as CommissionAlternativePayload[])
      : [],
    firstTest: obj(c.firstTest),
    stoppingRule: obj(c.stoppingRule),
    returnPath: obj(c.returnPath),
    forecast: obj(c.forecast),
    memoryCheck: obj(c.memoryCheck),
    returnVerdict: obj(c.returnVerdict),
    stoppingOutcome: obj(c.stoppingOutcome),
    subjects: ids(c.subjectStrategyIds),
  };
}

export const ROLE_LABEL: Record<string, string> = {
  keep: 'Keep (the incumbent)',
  'reduce-control': 'Reduce-only control',
  proposal: 'Proposal',
  'research-candidate': 'Research candidate (competes only once the research names one)',
};

export type OutcomeKind =
  'replay' | 'answerFromMemory' | 'duplicateRefused' | 'loopRefused' | 'commissioned' | 'reopened';

export const OUTCOME_LABEL: Record<OutcomeKind, string> = {
  replay: 'Replay (the same observation, counted — no new row)',
  answerFromMemory: 'Answered from memory',
  duplicateRefused: 'Duplicate refused',
  loopRefused: 'Loop refused',
  commissioned: 'Commissioned',
  reopened: 'Reopened (the evidence grew)',
};

/** The outcome of one `POST commissions` (`CommissionOutcome.action`). */
export function outcomeOfAction(action: string): OutcomeKind | null {
  switch (action) {
    case 'Replay':
      return 'replay';
    case 'AnswerFromMemory':
      return 'answerFromMemory';
    case 'RefuseDuplicate':
      return 'duplicateRefused';
    case 'RefuseLoop':
      return 'loopRefused';
    case 'Commission':
      return 'commissioned';
    case 'CommissionReopen':
      return 'reopened';
    default:
      return null;
  }
}

/**
 * A stored commission's outcome kind, from the engine's own fields: the refusal / memory statuses; a reopen = a
 * commission the engine wrote with a reopen rule (`stoppingOutcome.reopenRule`) against an earlier one. Replays are
 * counted on the row (`replayCount`), shown beside it.
 */
export function outcomeOfCommission(c: PortfolioCommissionDto): OutcomeKind {
  if (c.status === 'AnsweredFromMemory') return 'answerFromMemory';
  if (c.status === 'RefusedDuplicate') return 'duplicateRefused';
  if (c.status === 'RefusedLoop') return 'loopRefused';
  const so = obj<CommissionStoppingOutcomePayload>(c.stoppingOutcome);
  if (c.relatedCommissionId && so?.reopenRule && so.reopenRule !== 'none') return 'reopened';
  return 'commissioned';
}

export function statusTone(s: string): 'ok' | 'warn' | 'bad' | 'info' | 'muted' {
  switch (s) {
    case 'Settled':
      return 'ok';
    case 'Commissioned':
    case 'Returning':
      return 'info';
    case 'AnsweredFromMemory':
      return 'muted';
    case 'RefusedDuplicate':
    case 'RefusedLoop':
    case 'Declined':
      return 'warn';
    case 'Stopped':
      return 'bad';
    default:
      return 'muted';
  }
}

/** The engine's "RI-10 pending" note, when it wrote one (never invented). */
export function ri10Note(v: CommissionView): string | null {
  const so = v.stoppingOutcome;
  if (!so) return null;
  if (so.note) return so.note;
  if (so.ri10 === 'pending')
    return 'RI-10 (scoped stopping) is not installed: the reopening rule is the interim evidence-growth rule.';
  return null;
}

/** The returned comparison's verdict: never applied (P1 applies nothing) — the console states it from the engine's flag. */
export function appliedText(v: CommissionReturnVerdictPayload | null): string {
  if (!v) return '';
  return v.applied === false
    ? 'Not applied (applied: false) — the verdict is recorded; nothing changed on the account.'
    : 'The engine did not state applied: false for this verdict.';
}

export function critiqueOf(p: PortfolioProposalDto): ProposalCritiquePayload | null {
  if (!p.critiqueJson) return null;
  try {
    const v = JSON.parse(p.critiqueJson) as unknown;
    return isObj(v) ? (v as ProposalCritiquePayload) : null;
  } catch {
    return null;
  }
}

export interface BlockingEntry {
  id: string;
  kind: string;
  summary: string;
}

/** The objection-register entries holding a proposal (a held proposal's `critiqueJson.blocking[]`). */
export function blockingEntries(c: ProposalCritiquePayload | null): BlockingEntry[] {
  if (!c || !Array.isArray(c.blocking)) return [];
  return c.blocking.filter(isObj).map((b) => ({
    id: String(b['id'] ?? '—'),
    kind: String(b['kind'] ?? '—'),
    summary: String(b['summary'] ?? ''),
  }));
}

export function proposalTone(s: string): 'ok' | 'warn' | 'bad' | 'info' | 'muted' {
  return s === 'Cleared'
    ? 'ok'
    : s === 'Held'
      ? 'bad'
      : s === 'AwaitingCritique'
        ? 'info'
        : 'muted';
}

/** Words that state a proposal is never applied here (Held keeps Keep/Defer; Cleared is a recommendation only). */
export function proposalAppliedText(p: PortfolioProposalDto): string {
  if (p.status === 'Held')
    return `Held at ${p.effectiveDisposition} by a blocking objection — nothing is applied.`;
  if (p.status === 'AwaitingCritique')
    return 'Awaiting the Critic — the effective disposition stays as shown; nothing is applied.';
  if (p.status === 'Lapsed')
    return 'Lapsed — the investigation ended before a review; nothing is applied.';
  return 'Cleared by the Critic — a recommendation only; nothing is applied at this level.';
}

// ── Pre-registration (engine 87d57c2fd) ──

export interface PreRegistrationView {
  state: 'available' | 'none' | 'unavailable' | 'notSent';
  text: string;
  researchQuestionId: number | null;
  decision: string | null;
  criteria: { metric: string; op: string; threshold: string; description: string | null }[];
  combine: string | null;
  declaredBeforeResults: boolean | null;
  source: string | null;
  declaredAtUtc: string | null;
  sealed: boolean;
}

/** The commission's own pre-registration projection, shown as sent (an older engine without it says so — never a fallback). */
export function preRegistrationView(c: PortfolioCommissionDto): PreRegistrationView {
  const p = c.preRegistration;
  const base = {
    researchQuestionId: p?.researchQuestionId ?? null,
    decision: null,
    criteria: [],
    combine: null,
    declaredBeforeResults: null,
    source: null,
    declaredAtUtc: null,
    sealed: false,
  };
  if (!p)
    return {
      ...base,
      state: 'notSent',
      text: 'The engine did not send the pre-registration for this commission.',
    };
  if (p.state === 'none')
    return {
      ...base,
      state: 'none',
      text: 'None: no research question was created for this outcome.',
    };
  if (p.state !== 'available')
    return {
      ...base,
      state: 'unavailable',
      text: 'Unavailable to you: the question is private, sealed for evaluation, or gone.',
    };
  const rule = isObj(p.decisionRule) ? p.decisionRule : null;
  const criteria = Array.isArray(rule?.['criteria'])
    ? (rule!['criteria'] as unknown[]).filter(isObj).map((x) => ({
        metric: String(x['metric'] ?? x['label'] ?? '—'),
        op: String(x['op'] ?? '?'),
        threshold: String(x['threshold'] ?? '—'),
        description: typeof x['description'] === 'string' ? (x['description'] as string) : null,
      }))
    : [];
  return {
    state: 'available',
    text: p.decision ?? '',
    researchQuestionId: p.researchQuestionId,
    decision: p.decision,
    criteria,
    combine: typeof rule?.['combine'] === 'string' ? (rule['combine'] as string) : null,
    declaredBeforeResults:
      typeof rule?.['declaredBeforeResults'] === 'boolean'
        ? (rule['declaredBeforeResults'] as boolean)
        : null,
    source: typeof rule?.['source'] === 'string' ? (rule['source'] as string) : null,
    declaredAtUtc: p.declaredAtUtc,
    sealed: !!p.sealed,
  };
}

// ── Benchmark ──

/** The PI-4 benchmark bar: a PLAN DEFAULT (§17.2), not an original exit clause — labelled as such wherever it is shown. */
export const PASS_RATE_TARGET = 0.9;
export const PASS_RATE_LABEL = '≥ 90 % of scored cases (plan default §17.2, PI-4)';

export function metricsOf(v: unknown): PortfolioJudgmentMetricsPayload | null {
  return obj(v);
}

export interface FamilyScore {
  family: string;
  passed: number | null;
  scored: number | null;
  raw: string;
}

/** `byFamily` "passed/scored" strings with their denominators (an unparsable one keeps its text, numbers null). */
export function familyScores(m: PortfolioJudgmentMetricsPayload | null): FamilyScore[] {
  return Object.entries(m?.byFamily ?? {})
    .map(([family, raw]) => {
      const x = /^(\d+)\/(\d+)$/.exec(String(raw));
      return {
        family,
        passed: x ? Number(x[1]) : null,
        scored: x ? Number(x[2]) : null,
        raw: String(raw),
      };
    })
    .sort((a, b) => a.family.localeCompare(b.family));
}

/** "5 / 6" with the share; "no cases" for 0/0 (never 0 %). */
export function ratioText(n: number | null | undefined, d: number | null | undefined): string {
  if (n == null || d == null) return '—';
  if (d === 0) return 'no cases';
  return `${n} / ${d} (${((n / d) * 100).toFixed(1)} %)`;
}

export function benchmarkTone(status: string): 'ok' | 'warn' | 'bad' | 'info' {
  return status === 'Completed'
    ? 'ok'
    : status === 'Running'
      ? 'info'
      : status === 'Failed' || status === 'Refused'
        ? 'bad'
        : 'warn';
}

export const BENCHMARK_CONFIRM_WORD = 'RUN';
