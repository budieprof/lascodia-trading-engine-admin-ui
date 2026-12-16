/**
 * Programmes & mandates console decisions, pure: the mandate form (text fields ⇄ `MandateSpec`), which lifecycle
 * actions a status allows (mirror of the engine's state machine), the levels a policy permits and one-line summaries.
 */
import {
  AUTONOMY_LEVELS,
  type AutonomyLevel,
  type MandateSpec,
  type ResearchMandate,
} from '../types/ri.types';
import {
  budgetRows,
  compactNumber,
  formatSeconds,
  levelIndex,
  splitIds,
  splitList,
} from './ri-logic';

/** The mandate form as text, the way the inputs hold it. Expiry is shown and entered in UTC. */
export interface MandateForm {
  title: string;
  level: AutonomyLevel;
  /** '' = any role. */
  agentRole: string;
  budgetComputeSeconds: number;
  budgetLlmTokens: number;
  budgetTrials: number;
  budgetExposureBuckets: number;
  /** `YYYY-MM-DDTHH:mm` in UTC (a `datetime-local` value). */
  expiresUtc: string;
  eligibleInstruments: string;
  eligibleFamilies: string;
  eligibleStudies: string;
  agentCreatedStudies: boolean;
  protectedStudies: string;
  protectedStrategies: string;
  protectedInstruments: string;
  allowedTools: string;
  /** '' = the policy's cap. */
  maxToolCallsPerStep: string;
  maxStepsPerRun: string;
  rationale: string;
  /** Kept as is (not edited by the form). */
  programmeId: number | null;
  questionId: number | null;
}

/** An ISO timestamp as a UTC `datetime-local` value (minutes). */
export function toUtcInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 16);
}

/** A UTC `datetime-local` value as an ISO timestamp ('' when unparsable). */
export function fromUtcInput(v: string | null | undefined): string {
  if (!v) return '';
  const d = new Date(`${v.length === 16 ? `${v}:00` : v}Z`);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

export function formFromSpec(s: MandateSpec): MandateForm {
  return {
    title: s.title,
    level: s.level,
    agentRole: s.agentRole ?? '',
    budgetComputeSeconds: s.budgetComputeSeconds,
    budgetLlmTokens: s.budgetLlmTokens,
    budgetTrials: s.budgetTrials,
    budgetExposureBuckets: s.budgetExposureBuckets,
    expiresUtc: toUtcInput(s.expiresAtUtc),
    eligibleInstruments: (s.eligibleMaterial?.instruments ?? []).join(', '),
    eligibleFamilies: (s.eligibleMaterial?.families ?? []).join(', '),
    eligibleStudies: (s.eligibleMaterial?.studies ?? []).join(', '),
    agentCreatedStudies: s.eligibleMaterial?.agentCreatedStudies ?? true,
    protectedStudies: (s.protectedMaterial?.studies ?? []).join(', '),
    protectedStrategies: (s.protectedMaterial?.strategies ?? []).join(', '),
    protectedInstruments: (s.protectedMaterial?.instruments ?? []).join(', '),
    allowedTools: (s.allowedTools ?? []).join(', '),
    maxToolCallsPerStep: s.maxToolCallsPerStep == null ? '' : String(s.maxToolCallsPerStep),
    maxStepsPerRun: s.maxStepsPerRun == null ? '' : String(s.maxStepsPerRun),
    rationale: s.rationale ?? '',
    programmeId: s.programmeId ?? null,
    questionId: s.questionId ?? null,
  };
}

function optInt(v: string): number | null {
  const t = `${v ?? ''}`.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

export function specFromForm(f: MandateForm): MandateSpec {
  return {
    title: f.title.trim(),
    programmeId: f.programmeId,
    questionId: f.questionId,
    agentRole: (f.agentRole || null) as MandateSpec['agentRole'],
    level: f.level,
    budgetComputeSeconds: num(f.budgetComputeSeconds),
    budgetLlmTokens: num(f.budgetLlmTokens),
    budgetTrials: num(f.budgetTrials),
    budgetExposureBuckets: num(f.budgetExposureBuckets),
    eligibleMaterial: {
      studies: splitIds(f.eligibleStudies),
      agentCreatedStudies: f.agentCreatedStudies,
      instruments: splitList(f.eligibleInstruments).map((s) => s.toUpperCase()),
      families: splitList(f.eligibleFamilies),
    },
    protectedMaterial: {
      studies: splitIds(f.protectedStudies),
      strategies: splitIds(f.protectedStrategies),
      instruments: splitList(f.protectedInstruments).map((s) => s.toUpperCase()),
    },
    allowedTools: splitList(f.allowedTools),
    maxToolCallsPerStep: optInt(f.maxToolCallsPerStep),
    maxStepsPerRun: optInt(f.maxStepsPerRun),
    expiresAtUtc: fromUtcInput(f.expiresUtc),
    rationale: f.rationale.trim() || null,
  };
}

/** Levels at or below the policy's maximum (L0 at least). */
export function allowedLevels(maxLevel: string | null | undefined): AutonomyLevel[] {
  const max = levelIndex(maxLevel);
  return AUTONOMY_LEVELS.filter((_, i) => i <= Math.max(0, max));
}

export type MandateAction = 'pause' | 'resume' | 'revoke';

/**
 * Mirror of `ResearchMandateLifecycle.CanMove`: Active → pause/revoke, Paused → resume/revoke, Exhausted → revoke (or
 * extend, which reopens it), Expired / Revoked → nothing.
 */
export function mandateActions(status: string): MandateAction[] {
  if (status === 'Active') return ['pause', 'revoke'];
  if (status === 'Paused') return ['resume', 'revoke'];
  if (status === 'Exhausted') return ['revoke'];
  return [];
}

/** Narrow / extend: refused on terminal mandates (`IsTerminal`: Expired, Revoked); narrowing an exhausted one is pointless. */
export function editModes(status: string): ('narrow' | 'extend')[] {
  if (status === 'Active' || status === 'Paused') return ['narrow', 'extend'];
  if (status === 'Exhausted') return ['extend'];
  return [];
}

/** Why a terminal mandate offers nothing. */
export function terminalReason(status: string): string | null {
  switch (status) {
    case 'Exhausted':
      return 'The mandate spent its budget. Extending it within policy reopens it; otherwise it stays closed.';
    case 'Expired':
      return 'The mandate expired; the Director issues a new one when the question still matters.';
    case 'Revoked':
      return 'The mandate was revoked; nothing can reopen it.';
    default:
      return null;
  }
}

/** Programme states: Active → pause (Dormant) / revoke (Closed); Dormant → resume / revoke; Closed → none. */
export function programmeActions(status: string): MandateAction[] {
  if (status === 'Active') return ['pause', 'revoke'];
  if (status === 'Dormant') return ['resume', 'revoke'];
  return [];
}

/** The tightest budget dimension, as one line for a list row. */
export function budgetSummary(m: Pick<ResearchMandate, 'budget' | 'spent' | 'reserved'>): {
  text: string;
  tone: string;
} {
  const rows = budgetRows(m).filter((r) => r.used !== null);
  if (!rows.length) return { text: 'no budget', tone: 'muted' };
  const worst = rows.reduce((a, b) => ((b.used ?? 0) > (a.used ?? 0) ? b : a));
  return { text: `${worst.label} ${Math.round((worst.used ?? 0) * 100)} % used`, tone: worst.tone };
}

/** The spec as readable lines (confirm dialogs). */
export function specSummary(s: MandateSpec): string {
  const parts = [
    `“${s.title}”`,
    `level ${s.level}`,
    s.agentRole ? `role ${s.agentRole}` : 'any role',
    `${formatSeconds(s.budgetComputeSeconds)} compute`,
    `${compactNumber(s.budgetLlmTokens)} tokens`,
    `${s.budgetTrials} trials`,
    `${s.budgetExposureBuckets} exposure buckets`,
    `until ${s.expiresAtUtc ? s.expiresAtUtc.replace('T', ' ').slice(0, 16) + ' UTC' : '?'}`,
  ];
  return parts.join(', ') + '.';
}
