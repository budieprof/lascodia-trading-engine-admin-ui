/**
 * Portfolio Intelligence PI-4 "Investigate" decisions, pure (specs drive them directly). Every payload is the engine's;
 * nothing here computes a quantity, a verdict or a decision. A payload that is not the expected shape is unavailable.
 */
import { num, signed, type RkState, type RkTone } from '@shared/components/research-kit';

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

// ── Research kit v2 (PI-4 pages, 22 Dec 2026): human labels and state chips — pure, words only ──

/** The observation kinds in plain words (the engine's enum NAME stays visible as the chip's hint). */
export const OBSERVATION_KIND_LABEL: Record<string, string> = {
  ContributionFell: 'Contribution fell',
  DrawdownImprovedAfterAdmission: 'Drawdown improved after admission',
  DeteriorateTogether: 'Members deteriorate together',
  LittleCapital: 'Little capital reaches a member',
  AllocationKeepsChanging: 'Allocation keeps changing',
  SharedExposureConcentration: 'Shared exposure concentration',
  InsufficientEvidence: 'Insufficient evidence',
};

/** "Little capital reaches a member"; an unknown kind keeps the engine's name. */
export function kindLabel(kind: string | null | undefined): string {
  if (!kind) return 'Unknown kind';
  return OBSERVATION_KIND_LABEL[kind] ?? kind;
}

/** The commission statuses in plain words. */
export const COMMISSION_STATUS_LABEL: Record<string, string> = {
  Commissioned: 'Commissioned',
  Returning: 'Returning',
  AnsweredFromMemory: 'Answered from memory',
  RefusedDuplicate: 'Refused (duplicate)',
  RefusedLoop: 'Refused (loop)',
  Settled: 'Settled',
  Stopped: 'Stopped',
  Declined: 'Declined',
};

export const PROPOSAL_STATUS_LABEL: Record<string, string> = {
  AwaitingCritique: 'Awaiting critique',
  Cleared: 'Cleared',
  Held: 'Held',
  Lapsed: 'Lapsed',
};

const TONE_OF: Record<'ok' | 'warn' | 'bad' | 'info' | 'muted', RkTone> = {
  ok: 'ok',
  warn: 'warn',
  bad: 'bad',
  info: 'info',
  muted: 'neutral',
};

/** A commission status as a kit state chip (same tones as `statusTone`). */
export function commissionStatusState(s: string | null | undefined): RkState {
  const v = s ?? '';
  return { tone: TONE_OF[statusTone(v)], label: COMMISSION_STATUS_LABEL[v] ?? (v || 'Unknown') };
}

/**
 * ONE chip for a stored commission's outcome AND its status (brief B2: "Loop refused" beside `RefusedLoop` said the same
 * twice). The label is the outcome kind; the status goes in the hint (and is read after the label by screen readers).
 */
export function commissionOutcomeState(c: PortfolioCommissionDto): RkState {
  const kind = outcomeOfCommission(c);
  const status = COMMISSION_STATUS_LABEL[c.status] ?? c.status;
  const tone: RkTone =
    kind === 'duplicateRefused' || kind === 'loopRefused'
      ? 'warn'
      : kind === 'answerFromMemory'
        ? 'neutral'
        : TONE_OF[statusTone(c.status)];
  const label =
    kind === 'commissioned' || kind === 'reopened'
      ? `${kind === 'reopened' ? 'Reopened' : 'Commissioned'} · ${status}`
      : OUTCOME_LABEL[kind];
  return { tone, label, hint: `Status: ${status}. ${c.statusReason ?? ''}`.trim() };
}

/** The pre-registration as a state chip (available / none / unavailable / not sent). */
export function preRegistrationState(v: PreRegistrationView): RkState {
  switch (v.state) {
    case 'available':
      return { tone: 'ok', label: 'Available', hint: v.decision ?? undefined };
    case 'none':
      return { tone: 'neutral', label: 'None', hint: v.text };
    case 'unavailable':
      return { tone: 'hidden', label: 'Unavailable to you', hint: v.text };
    default:
      return { tone: 'neutral', label: 'Not sent', hint: v.text };
  }
}

export function proposalState(s: string | null | undefined): RkState {
  const v = s ?? '';
  return { tone: TONE_OF[proposalTone(v)], label: PROPOSAL_STATUS_LABEL[v] ?? (v || 'Unknown') };
}

/** A benchmark run status as a kit state chip. */
export function benchmarkState(s: string | null | undefined): RkState {
  const v = s ?? '';
  return { tone: benchmarkTone(v), label: v || 'Unknown' };
}

/** The run's pass rate as text: "92.3 %", or "not scored" when the engine sent none (never 0 %, never "below"). */
export function passRateText(m: PortfolioJudgmentMetricsPayload | null | undefined): string {
  const p = m?.passRate;
  return typeof p === 'number' && Number.isFinite(p) ? `${(p * 100).toFixed(1)} %` : 'not scored';
}

/** The pass rate against the PLAN-DEFAULT bar: at or above (ok) / below (bad) / not scored (neutral — no claim). */
export function passRateState(m: PortfolioJudgmentMetricsPayload | null | undefined): RkState {
  const p = m?.passRate;
  if (typeof p !== 'number' || !Number.isFinite(p))
    return {
      tone: 'neutral',
      label: 'Not scored',
      hint: 'The engine sent no pass rate for this run.',
    };
  return p >= PASS_RATE_TARGET
    ? { tone: 'ok', label: 'At or above the bar' }
    : { tone: 'bad', label: 'Below the bar' };
}

/** The share 0..100 of a pass rate for an inline bar (null = not scored: no bar). */
export function passRatePct(m: PortfolioJudgmentMetricsPayload | null | undefined): number | null {
  const p = m?.passRate;
  return typeof p === 'number' && Number.isFinite(p) ? Math.max(0, Math.min(100, p * 100)) : null;
}

/** Counts over the observations the engine sent (derived from those rows only). */
export interface ObservationCounts {
  total: number;
  blocking: number;
  commissioned: number;
  supported: number;
  inconclusive: number;
}

export function observationCounts(
  rows: readonly {
    blocksReallocation: boolean;
    commissionId: number | null;
    commissionLink?: string;
    supported: string | null;
  }[],
): ObservationCounts {
  return {
    total: rows.length,
    blocking: rows.filter((r) => r.blocksReallocation).length,
    commissioned: rows.filter((r) => r.commissionId !== null || r.commissionLink === 'withheld')
      .length,
    supported: rows.filter((r) => r.supported !== null && r.supported !== '').length,
    inconclusive: rows.filter((r) => r.supported === null || r.supported === '').length,
  };
}

/** Commission statuses still researching / refused or answered without new research (the KPIs' engine-total groups). */
export const COMMISSION_OPEN_STATUSES = ['Commissioned', 'Returning'] as const;
export const COMMISSION_REFUSED_STATUSES = [
  'RefusedDuplicate',
  'RefusedLoop',
  'AnsweredFromMemory',
  'Declined',
] as const;

/** The returned verdict of a list row (the list carries `returnVerdict`), or null. */
export function returnVerdictOf(c: PortfolioCommissionDto): CommissionReturnVerdictPayload | null {
  return obj<CommissionReturnVerdictPayload>(c.returnVerdict);
}

/** The count of blocking objection-register entries of a proposal (the number form or the list), or null (not reviewed). */
export function blockingCount(p: PortfolioProposalDto): number | null {
  const c = critiqueOf(p);
  if (!c) return null;
  if (typeof c.blocking === 'number') return c.blocking;
  if (Array.isArray(c.blocking)) return c.blocking.length;
  return c.reviewed ? 0 : null;
}

/** A family key ("commission-from-memory") in words ("Commission from memory"). */
export function familyLabel(key: string): string {
  const s = key.replace(/[-_]/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : key;
}

/** A known numbers key in words ("belowMinLot" → "Below min lot"); the engine key stays shown beside it. */
export function numberLabel(key: string): string {
  const s = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_.]/g, ' ');
  const lower = s.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** One observation number in words: its value formatted for its unit, the unit, and the engine's note on a sentinel. */
export interface ObservationNumber {
  value: string;
  unit: string;
  /** The engine's `numberNotes[key]` (e.g. "−1 = no control available"), or null. */
  note: string | null;
  /** True when the engine named a unit (`numberUnits[key]`, not `unspecified`). */
  known: boolean;
}

const COUNT_UNITS: Record<string, string> = {
  opportunities: 'opportunities',
  decisions: 'decisions',
  strategies: 'strategies',
  days: 'days',
  episodes: 'episodes',
  events: 'events',
  groups: 'groups',
};

/**
 * An observation number with the unit the engine names (contract §5 `numberUnits`): money in the scope's currency (else
 * "account currency"), `share` (0..1) and `fractionChange` (−0.1 = −10 %) as %, `percent` as already ×100, counts with
 * their noun, `flag` as yes / no, `turnover` as Σ|Δ multiplier|. A missing / `unspecified` unit shows the bare number and
 * says the engine names none. A sentinel note (`numberNotes`) is carried beside — never applied to the value.
 */
export function observationNumber(
  key: string,
  value: number,
  units: Record<string, string> | null | undefined,
  notes: Record<string, string> | null | undefined,
  currency: string | null | undefined,
): ObservationNumber {
  const unit = units?.[key] ?? null;
  const note = notes?.[key]?.trim() || null;
  const ccy = currency || 'account currency';
  switch (unit) {
    case 'accountCurrency':
      return { value: num(value, 2), unit: ccy, note, known: true };
    case 'accountCurrencyPerTrade':
      return { value: num(value, 2), unit: `${ccy} per trade`, note, known: true };
    case 'R':
      return { value: num(value, 2), unit: 'R', note, known: true };
    case 'share':
      return { value: num(value * 100, 1), unit: '%', note, known: true };
    case 'fractionChange':
      return { value: signed(value * 100, '', 1), unit: '%', note, known: true };
    case 'percent':
      return { value: num(value, 2), unit: '%', note, known: true };
    case 'turnover':
      return { value: num(value, 2), unit: 'turnover (Σ |Δ multiplier|)', note, known: true };
    case 'flag':
      return {
        value: value === 1 ? 'yes' : value === 0 ? 'no' : num(value),
        unit: '',
        note,
        known: true,
      };
    default:
      if (unit && COUNT_UNITS[unit])
        return { value: num(value), unit: COUNT_UNITS[unit], note, known: true };
      return { value: num(value), unit: '', note, known: false };
  }
}

/**
 * An evidence reference the engine writes as `<kind>:<id>` → the record's route, for the kinds the console has a page
 * for; anything else stays text (never parsed into a guessed link).
 */
export function evidenceRefRoute(ref: string): (string | number)[] | null {
  const m =
    /^(comparison|decision|application|policy|commission|proposal|strategy|stress-run|statistic):(\d+)$/i.exec(
      ref.trim(),
    );
  if (!m) return null;
  const id = Number(m[2]);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const PI = '/portfolio-intelligence';
  switch (m[1].toLowerCase()) {
    case 'comparison':
      return [PI, 'comparisons', id];
    case 'decision':
      return [PI, 'decisions', id];
    case 'application':
      return [PI, 'applications', id];
    case 'policy':
      return [PI, 'policies', id];
    case 'commission':
      return [PI, 'commissions', id];
    case 'proposal':
      return [PI, 'proposals', id];
    case 'stress-run':
      return [PI, 'stress-runs', id];
    case 'statistic':
      return [PI, 'statistics', id];
    default:
      return ['/strategies', id];
  }
}
