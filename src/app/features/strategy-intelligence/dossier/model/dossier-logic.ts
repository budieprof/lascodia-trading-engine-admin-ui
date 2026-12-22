/**
 * SX-4 strategy dossier decisions, pure (specs drive them). The engine decides every diagnosis and eligibility; the console
 * only reads the stored documents defensively and words them. SMX PROPOSES, the lifecycle applies: nothing here — and no
 * route the engine serves — pauses, resumes, retires or reactivates a strategy. A rehabilitation is a NEW paused draft.
 */
import {
  PREMISE_CHANGES,
  type ProposeRehabilitationRequest,
  type StrategyAdmission,
  type StrategyRehabilitation,
  type StrategyRetirement,
} from '../types/dossier.types';
import type { PanelState } from '@features/research-studio/model/panel-state';

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';

/** The console area (`/strategy-intelligence/dossier`). */
export const DOSSIER_AREA = '/strategy-intelligence/dossier';
/** RI-10 stop pages (a reopen trigger's research stop). */
export const RI_STOP = '/research-studio/intelligence/stops';
export const EXECUTION_AREA = '/strategy-intelligence/execution';

export const PROPOSE_CONFIRM_WORD = 'PROPOSE';
export const MIN_PREMISE_LENGTH = 30;
export const MAX_PREMISE_LENGTH = 4000;
const TIMEFRAMES = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObj) : []);

/** A stored `string[]` document (evidence gaps, data limits, premise changes, admission reopen conditions). */
export function stringsOf(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))) : [];
}

/** A stored `number[]` document (research stop ids). */
export function idsOf(v: unknown): number[] {
  return Array.isArray(v)
    ? v.filter((x): x is number => typeof x === 'number' && Number.isInteger(x) && x > 0)
    : [];
}

// ── situations, responses, states ──

export const SITUATION_TEXT: Record<string, string> = {
  WithinRegisteredRange: 'Within the registered range',
  FeedCorrection: 'Feed correction',
  ExecutionDeterioration: 'Execution deterioration',
  BetterUseOfCapacity: 'Better use of capacity',
  MechanismFailed: 'Mechanism failed',
  InsufficientEvidence: 'Insufficient evidence',
};

export const SITUATION_MEANING: Record<string, string> = {
  WithinRegisteredRange:
    'The live result is inside what the admission registered: noise, not a failure.',
  FeedCorrection:
    'The inputs were wrong: corrected data must be reconstructed before anything else is judged.',
  ExecutionDeterioration:
    'The forecast holds apart from execution; realised costs moved (SX-5’s verdict).',
  BetterUseOfCapacity:
    'The strategy still works, but an account comparison found a better use of the same capacity.',
  MechanismFailed:
    'The mechanism the strategy was admitted on failed, repeatedly, on clean data and clean execution.',
  InsufficientEvidence: 'Not enough usable evidence to say — never a retirement claim.',
};

export const SITUATION_TONE: Record<string, Tone> = {
  WithinRegisteredRange: 'ok',
  FeedCorrection: 'warn',
  ExecutionDeterioration: 'warn',
  BetterUseOfCapacity: 'info',
  MechanismFailed: 'bad',
  InsufficientEvidence: 'muted',
};

export const RESPONSE_TEXT: Record<string, string> = {
  ContinueMonitoring: 'Continue monitoring',
  QuarantineAndTrace: 'Quarantine and trace the data',
  InvestigateExecution: 'Investigate execution',
  ReconsiderMembership: 'Reconsider account membership',
  FollowRetirementRules: 'Follow the retirement rules',
  DeferForObservation: 'Defer for observation',
};

export const REHAB_STATE_TONE: Record<string, Tone> = {
  Refused: 'bad',
  CandidateCreated: 'info',
  EvidenceQueued: 'info',
  Qualified: 'ok',
  GatesFailed: 'bad',
  Abandoned: 'muted',
};

export const CLAIM_TONE: Record<string, Tone> = {
  Failed: 'bad',
  Survived: 'ok',
  Untested: 'warn',
  NotApplicable: 'muted',
};

/** Words for an enum name: `AwaitingMandatoryResponse` → "awaiting mandatory response". */
export function words(name: string | null | undefined): string {
  if (!name) return '—';
  return name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
}

export function situationText(s: string | null | undefined): string {
  return s ? (SITUATION_TEXT[s] ?? words(s)) : 'not diagnosed yet';
}

/** A review is awaiting when its protection is not yet in effect, or its diagnosis was not known at `asOf`. */
export function isAwaiting(r: Pick<StrategyRetirement, 'state'>): boolean {
  return r.state === 'AwaitingMandatoryResponse';
}

// ── stored documents ──

export interface CheckRow {
  id: string;
  question: string;
  outcome: string;
  numbers: { key: string; value: string }[];
  detail: string;
}

/** `DiagnosisCheck[]` in the contract's order (data correction first … "repeatedly" last) — never re-sorted. */
export function checksOf(v: unknown): CheckRow[] {
  return rows(v).map((c) => ({
    id: String(c['id'] ?? '—'),
    question: String(c['question'] ?? ''),
    outcome: String(c['outcome'] ?? '—'),
    numbers: isObj(c['numbers'])
      ? Object.entries(c['numbers']).map(([key, x]) => ({
          key,
          value: num(x) === null ? 'unknown' : String(x),
        }))
      : [],
    detail: String(c['detail'] ?? ''),
  }));
}

export interface ClaimRow {
  claim: string;
  status: string;
  evidence: string;
}

/** `ClaimVerdict[]` (FR-X16): each admission claim and what the review found. */
export function claimsOf(v: unknown): ClaimRow[] {
  return rows(v).map((c) => ({
    claim: String(c['claim'] ?? ''),
    status: String(c['status'] ?? '—'),
    evidence: String(c['evidence'] ?? ''),
  }));
}

export interface ReopenRow {
  text: string;
  /** The `ri-reopen/1` trigger's kind. */
  kind: string | null;
  subjects: string[];
  /** The trigger document, as label → text (schema and kind first). */
  trigger: { key: string; value: string }[];
  /** The RI-10 stop whose own conclusion and trigger apply. */
  stopRecordId: number | null;
}

const show = (x: unknown): string => (typeof x === 'string' ? x : JSON.stringify(x));

/** A retirement's reopen conditions: text, the machine-readable RI-10 trigger, and its stop (when a research stop applies). */
export function reopenOf(v: unknown): ReopenRow[] {
  return rows(v).map((r) => {
    const t = isObj(r['trigger']) ? r['trigger'] : {};
    return {
      text: String(r['text'] ?? ''),
      kind: str(t['kind']),
      subjects: stringsOf(t['subjects']),
      trigger: Object.entries(t)
        .filter(([, x]) => x !== null && x !== undefined)
        .map(([key, x]) => ({ key, value: show(x) })),
      stopRecordId: num(r['stopRecordId']),
    };
  });
}

export interface EligibilityRow {
  id: string;
  question: string;
  passed: boolean;
  detail: string;
}

/** `EligibilityCheck[]`: every check a rehabilitation proposal was decided on (a refusal records them too). */
export function eligibilityOf(v: unknown): EligibilityRow[] {
  return rows(v).map((c) => ({
    id: String(c['id'] ?? '—'),
    question: String(c['question'] ?? ''),
    passed: c['passed'] === true,
    detail: String(c['detail'] ?? ''),
  }));
}

export interface EnvelopeView {
  basis: string;
  expectedNetRPerTrade: number | null;
  perTradeSdR: number | null;
  registeredLow: number | null;
  registeredHigh: number | null;
  maxDrawdownR: number | null;
  minTradesToJudge: number | null;
  tradesPerMonth: number | null;
  evidenceTrades: number | null;
  source: string;
  usable: boolean;
}

/**
 * The admission's behaviour envelope. Enums always arrive as NAMES (engine CG-X7, feat/ri 16180fd31: older rows are
 * rewritten on read), so `basis` is shown as given; the record's own `envelopeBasis` wins when given. Without a usable
 * envelope a review can only say "insufficient evidence".
 */
export function envelopeOf(
  a: Pick<StrategyAdmission, 'envelope' | 'envelopeBasis'>,
): EnvelopeView | null {
  const e = a.envelope;
  if (!isObj(e)) return null;
  const basis =
    a.envelopeBasis || (typeof e['basis'] === 'string' ? (e['basis'] as string) : 'None');
  const mu = num(e['expectedNetRPerTrade']);
  const sd = num(e['perTradeSdR']);
  const lo = num(e['registeredLow']);
  const hi = num(e['registeredHigh']);
  return {
    basis,
    expectedNetRPerTrade: mu,
    perTradeSdR: sd,
    registeredLow: lo,
    registeredHigh: hi,
    maxDrawdownR: num(e['maxDrawdownR']),
    minTradesToJudge: num(e['minTradesToJudge']),
    tradesPerMonth: num(e['tradesPerMonth']),
    evidenceTrades: num(e['evidenceTrades']),
    source: String(e['source'] ?? ''),
    usable:
      basis !== 'None' && ((lo !== null && hi !== null) || (mu !== null && sd !== null && sd > 0)),
  };
}

/**
 * A count the record may not carry: null is UNKNOWN, never 0 (the area's contract). `what` names the count
 * ("evidence trades"); `reason` is the record's own reason when it gives one.
 */
export function countText(
  n: number | null | undefined,
  what: string,
  reason?: string | null,
): string {
  if (typeof n === 'number' && Number.isFinite(n)) return `${n} ${what}`;
  return `${what} unknown — ${reason?.trim() || 'not recorded'}`;
}

/** A free-form stored object (affected, mandatory detail, gates, funding, evidence) as label → text rows. */
export function entriesOf(v: unknown): { key: string; value: string }[] {
  if (Array.isArray(v)) return v.map((x, i) => ({ key: String(i + 1), value: show(x) }));
  if (isObj(v))
    return Object.entries(v).map(([key, x]) => ({ key, value: x === null ? '—' : show(x) }));
  return [];
}

/** Admission record versions of one strategy, newest first. */
export function admissionVersions(list: readonly StrategyAdmission[]): StrategyAdmission[] {
  return [...list].sort((a, b) => b.version - a.version || b.id - a.id);
}

// ── realtime ──

export const DOSSIER_VIEWS = [
  'status',
  'dossier',
  'admissions',
  'retirements',
  'rehabilitations',
] as const;
export type DossierView = (typeof DOSSIER_VIEWS)[number];

/** `smxStrategyActivity` carries the `strategy.*` kinds. */
export function isStrategyKind(kind: string | null | undefined): boolean {
  return !!kind && kind.startsWith('strategy.');
}

/** The views a `strategy.*` kind concerns (unknown kinds refresh every view — safe). */
export function dossierViewsOf(kind: string | null | undefined): DossierView[] {
  switch (kind) {
    case 'strategy.admissionRecorded':
      return ['status', 'dossier', 'admissions'];
    case 'strategy.retirementDiagnosed':
      return ['status', 'dossier', 'retirements'];
    case 'strategy.rehabilitationProposed':
    case 'strategy.rehabilitationProgressed':
      return ['status', 'dossier', 'rehabilitations'];
    default:
      return [...DOSSIER_VIEWS];
  }
}

// ── propose a rehabilitation (mirrors ProposeStrategyRehabilitationCommandValidator) ──

export interface RehabilitationDraft {
  retirementRecordId: string;
  premise: string;
  changes: string[];
  symbol: string;
  timeframe: string;
  parametersJson: string;
  reconstructionBacktestRunId: string;
  prospectiveBacktestRunId: string;
  tradingAccountId: string;
  idempotencyKey: string;
}

export function emptyRehabilitation(retirementRecordId = ''): RehabilitationDraft {
  return {
    retirementRecordId,
    premise: '',
    changes: [],
    symbol: '',
    timeframe: '',
    parametersJson: '',
    reconstructionBacktestRunId: '',
    prospectiveBacktestRunId: '',
    tradingAccountId: '',
    idempotencyKey: '',
  };
}

const POSITIVE = /^[1-9]\d*$/;

export function rehabilitationProblems(d: RehabilitationDraft): string[] {
  const p: string[] = [];
  if (!POSITIVE.test(d.retirementRecordId.trim()))
    p.push('Name the diagnosed retirement review (a positive id).');
  const premise = d.premise.trim();
  if (premise.length < MIN_PREMISE_LENGTH)
    p.push(`State the new premise in at least ${MIN_PREMISE_LENGTH} characters.`);
  if (d.premise.length > MAX_PREMISE_LENGTH)
    p.push(`The premise is at most ${MAX_PREMISE_LENGTH} characters.`);
  if (!d.changes.length)
    p.push(
      'Name what the premise changes (Mechanism, Scope, CorrectedData, ExecutionAssumptions, AccountContext).',
    );
  if (d.changes.some((c) => !(PREMISE_CHANGES as readonly string[]).includes(c)))
    p.push('Unknown premise change.');
  if (d.timeframe.trim() && !TIMEFRAMES.includes(d.timeframe.trim().toUpperCase()))
    p.push('Timeframe must be M1, M5, M15, H1, H4 or D1.');
  if (d.symbol.trim().length > 10) p.push('The symbol is at most 10 characters.');
  for (const [v, label] of [
    [d.reconstructionBacktestRunId, 'Reconstruction backtest run'],
    [d.prospectiveBacktestRunId, 'Prospective backtest run'],
    [d.tradingAccountId, 'Trading account'],
  ] as const)
    if (v.trim() && !POSITIVE.test(v.trim())) p.push(`${label} id is a positive whole number.`);
  if (d.parametersJson.trim()) {
    try {
      JSON.parse(d.parametersJson);
    } catch {
      p.push('Parameters must be valid JSON (or empty: inherited).');
    }
  }
  if (d.idempotencyKey.trim().length > 100)
    p.push('The idempotency key is at most 100 characters.');
  return p;
}

const optId = (v: string) => (v.trim() ? Number(v.trim()) : null);
const optText = (v: string) => (v.trim() ? v.trim() : null);

export function rehabilitationBody(d: RehabilitationDraft): ProposeRehabilitationRequest {
  const candidate = {
    symbol: optText(d.symbol)?.toUpperCase() ?? null,
    timeframe: optText(d.timeframe)?.toUpperCase() ?? null,
    parametersJson: optText(d.parametersJson),
  };
  const any = Object.values(candidate).some((v) => v !== null);
  return {
    retirementRecordId: Number(d.retirementRecordId.trim()),
    premise: d.premise.trim(),
    premiseChanges: [...new Set(d.changes)] as ProposeRehabilitationRequest['premiseChanges'],
    candidate: any ? candidate : null,
    reconstructionBacktestRunId: optId(d.reconstructionBacktestRunId),
    prospectiveBacktestRunId: optId(d.prospectiveBacktestRunId),
    tradingAccountId: optId(d.tradingAccountId),
    idempotencyKey: optText(d.idempotencyKey),
  };
}

export interface ProposalOutcome {
  tone: 'ok' | 'warn' | 'bad';
  text: string;
  /** The stored row (created, or refused with every eligibility check); null for -14 / validation / transport. */
  row: StrategyRehabilitation | null;
}

/**
 * The answer to `POST rehabilitations`: `00` = a NEW Draft + Paused candidate (the full gate stack decides; the retired
 * strategy is unchanged) or "already proposed with this key"; a refusal is `-11` WITH the refused row (its eligibility
 * checks), or `-11` / `-14` without one; `-202-approval` is pending.
 */
export function proposalOutcome(
  r:
    | {
        status?: boolean;
        responseCode?: string | null;
        message?: string | null;
        data?: StrategyRehabilitation | null;
      }
    | null
    | undefined,
): ProposalOutcome {
  const m = (r?.message ?? '').trim();
  const row = r?.data && typeof r.data === 'object' ? r.data : null;
  if (r?.status)
    return {
      tone: 'ok',
      text: m || 'Rehabilitation proposed: a new paused draft was created.',
      row,
    };
  if (r?.responseCode === '-202-approval')
    return { tone: 'warn', text: m || 'Sent for approval.', row: null };
  return { tone: 'bad', text: m || 'The engine refused the proposal.', row };
}

/** A retirement can be offered for rehabilitation once diagnosed (the engine still decides eligibility). */
export function canProposeFrom(r: Pick<StrategyRetirement, 'state' | 'situation'>): boolean {
  return (
    r.state === 'Diagnosed' &&
    !!r.situation &&
    r.situation !== 'InsufficientEvidence' &&
    r.situation !== 'WithinRegisteredRange'
  );
}

/** What a `-14` means since the visibility fix (CG-X6): a record of hidden research is withheld WHOLE, exactly like a missing one. */
export const HIDDEN_OR_MISSING = 'Hidden from you or does not exist.';

/** A not-found panel's message, worded for withheld records (`-14` is never "another organisation" only). */
export function hiddenMessage(what: string): string {
  return `This ${what} is hidden from you or does not exist.`;
}

/** The rehabilitation list filters: every id is a positive whole number or empty. */
export function rehabilitationFilterProblem(f: {
  strategy: string;
  retirement: string;
  candidate: string;
}): string | null {
  for (const [v, label] of [
    [f.strategy, 'retired strategy id'],
    [f.retirement, 'retirement review id'],
    [f.candidate, 'candidate strategy id'],
  ] as const)
    if (v.trim() && !/^[1-9]\d*$/.test(v.trim())) return `The ${label} is a positive whole number.`;
  return null;
}

/** A detail panel state: `-14` / 404 (notFound) reads "hidden from you or does not exist" (withheld whole, CG-X6). */
export function withHidden<T>(s: PanelState<T>, what: string): PanelState<T> {
  return s.status === 'notFound' ? { ...s, message: hiddenMessage(what) } : s;
}
