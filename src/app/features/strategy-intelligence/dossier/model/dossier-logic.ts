/**
 * SX-4 strategy dossier decisions, pure (specs drive them). The engine decides every diagnosis and eligibility; the console
 * only reads the stored documents defensively and words them. SMX PROPOSES, the lifecycle applies: nothing here — and no
 * route the engine serves — pauses, resumes, retires or reactivates a strategy. A rehabilitation is a NEW paused draft.
 */
import { rkHiddenMessage, rkWithHidden } from '@shared/components/research-kit/rk-state-alias';
import {
  PREMISE_CHANGES,
  type ProposeRehabilitationRequest,
  type StrategyAdmission,
  type StrategyDiscoveryLink,
  type StrategyRehabilitation,
  type StrategyRetirement,
} from '../types/dossier.types';
import type { PanelState } from '@features/research-studio/model/panel-state';
import { spaced, type RkState, type RkTone } from '@shared/components/research-kit/rk-states';
import { num as kitNum, utcStamp } from '@shared/components/research-kit/rk-format';

/** The research kit's tones (docs/design/research-ui-kit.md §5) — the area's old `muted` is the kit's `neutral`. */
export type Tone = RkTone;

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
  // Kit verdicts: insufficient evidence is "needs a look" (warn) — never a failure, never a retirement claim.
  InsufficientEvidence: 'warn',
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
  // A refusal is the engine's RESULT (every eligibility check recorded): information, never red.
  Refused: 'info',
  CandidateCreated: 'info',
  EvidenceQueued: 'info',
  Qualified: 'ok',
  GatesFailed: 'bad',
  Abandoned: 'neutral',
};

export const CLAIM_TONE: Record<string, Tone> = {
  Failed: 'bad',
  Survived: 'ok',
  Untested: 'warn',
  NotApplicable: 'neutral',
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
  /** The numbers as labelled figures with units (`checkFigures`). */
  figures: Figure[];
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
    figures: checkFigures(c['numbers'], c['units']),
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

/**
 * The trades an admission's envelope rests on and, when unknown, the ENGINE's reason (`evidenceTrades` / `evidenceTradesReason`,
 * UX gaps 2026-12-23). A payload from before the field falls back to the envelope's own count with no reason of the console's.
 */
export function evidenceTradesOf(a: StrategyAdmission): {
  value: number | null;
  reason: string | null;
} {
  if (a.evidenceTrades !== undefined || a.evidenceTradesReason !== undefined)
    return {
      value: a.evidenceTrades ?? null,
      reason: a.evidenceTrades == null ? (a.evidenceTradesReason ?? null) : null,
    };
  return { value: envelopeOf(a)?.evidenceTrades ?? null, reason: null };
}

/** The lineage's trial count and, when unknown, the engine's reason (`lineageTrialCountReason`). */
export function lineageTrialsOf(a: StrategyAdmission): {
  value: number | null;
  reason: string | null;
} {
  const v = a.lineageTrialCount ?? null;
  return { value: v, reason: v === null ? (a.lineageTrialCountReason ?? null) : null };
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

/** A candidate override: keep the retired strategy's value, replace it, or remove it (gates only). */
export type OverrideMode = 'inherit' | 'replace' | 'remove';

/** `MarketRegime` names (engine `Domain/Enums/MarketRegime.cs`; `RegimeGateRules` matches them case-insensitively). */
export const REGIME_NAMES = [
  'Trending',
  'Ranging',
  'HighVolatility',
  'LowVolatility',
  'Crisis',
  'Breakout',
] as const;

const REGIME_GATE_KEYS = ['allowedRegimes'];
const SESSION_FILTER_KEYS = [
  'sessionStartUtc',
  'sessionEndUtc',
  'tradeWeekends',
  'newsEmbargoMinutesBefore',
  'newsEmbargoMinutesAfter',
];

/** Strips `//` and `/* *\/` comments and trailing commas (the engine reads both: `GateConfigJson.Options`). */
function lenientJson(raw: string): unknown {
  const noComments = raw.replace(
    /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (m, str) => str ?? '',
  );
  return JSON.parse(noComments.replace(/,(\s*[}\]])/g, '$1'));
}

/** Mirrors `GateConfigJson.TryReadObject`: an object, and — when it has keys — at least one the gate reads. */
function gateObject(
  raw: string,
  label: string,
  known: string[],
): { obj: Record<string, unknown> | null; problems: string[] } {
  let v: unknown;
  try {
    v = lenientJson(raw);
  } catch (e) {
    return { obj: null, problems: [`${label} is not valid JSON (${(e as Error).message}).`] };
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v))
    return { obj: null, problems: [`${label} must be a JSON object ({ … }).`] };
  const o = v as Record<string, unknown>;
  const names = Object.keys(o);
  const lower = known.map((k) => k.toLowerCase());
  if (names.length && !names.some((n) => lower.includes(n.toLowerCase())))
    return {
      obj: null,
      problems: [
        `${label} has none of the keys it reads (${known.join(', ')}); found: ${names.join(', ')}.`,
      ],
    };
  return { obj: o, problems: [] };
}

const field = (o: Record<string, unknown>, key: string): unknown => {
  const k = Object.keys(o).find((n) => n.toLowerCase() === key.toLowerCase());
  return k === undefined ? undefined : o[k];
};

/** Mirrors `RegimeGateRules.ValidateJson`: `{"allowedRegimes": [names…]}`; an empty list is no gate. */
export function regimeGateProblems(raw: string): string[] {
  if (!raw.trim()) return ['Give the regime gate to send, or choose Inherited / Remove.'];
  const { obj, problems } = gateObject(raw, 'The regime gate', REGIME_GATE_KEYS);
  if (!obj) return problems;
  const list = field(obj, 'allowedRegimes');
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) return ['allowedRegimes must be a list of regime names.'];
  const names = REGIME_NAMES.map((n) => n.toLowerCase());
  return list
    .filter(
      (n) => typeof n !== 'string' || !names.includes(n.trim().toLowerCase()) || n.trim() !== n,
    )
    .map((n) => `allowedRegimes entry '${String(n)}' is not one of ${REGIME_NAMES.join(', ')}.`);
}

/** A UTC time of day `HH:mm` in [00:00, 24:00) — `SessionFilterRules.TryParseTimeOfDay` (needs a colon, no days). */
function timeOfDay(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const m = /^\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/.exec(v);
  if (!m) return null;
  const [h, min, sec] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  if (h > 23 || min > 59 || sec > 59) return null;
  return h * 3600 + min * 60 + sec;
}

/** Mirrors `SessionFilterRules.ValidateJson`: both window ends or neither, distinct UTC times, embargo minutes ≥ 0. */
export function sessionFilterProblems(raw: string): string[] {
  if (!raw.trim()) return ['Give the session filter to send, or choose Inherited / Remove.'];
  const { obj, problems } = gateObject(raw, 'The session filter', SESSION_FILTER_KEYS);
  if (!obj) return problems;
  const p: string[] = [];
  const start = field(obj, 'sessionStartUtc');
  const end = field(obj, 'sessionEndUtc');
  const has = (v: unknown) => typeof v === 'string' && v.trim() !== '';
  if (has(start) !== has(end))
    p.push('A session window needs both sessionStartUtc and sessionEndUtc.');
  else if (has(start)) {
    const s = timeOfDay(start);
    const e = timeOfDay(end);
    if (s === null) p.push(`sessionStartUtc '${String(start)}' is not a UTC time of day (HH:mm).`);
    if (e === null) p.push(`sessionEndUtc '${String(end)}' is not a UTC time of day (HH:mm).`);
    if (s !== null && e !== null && s === e)
      p.push(`sessionStartUtc equals sessionEndUtc (${String(start)}) — the window is empty.`);
  }
  for (const k of ['newsEmbargoMinutesBefore', 'newsEmbargoMinutesAfter']) {
    const v = field(obj, k);
    if (v === undefined || v === null) continue;
    if (typeof v !== 'number' || !Number.isInteger(v))
      p.push(`${k} must be a whole number of minutes.`);
    else if (v < 0) p.push(`${k} ${v} is negative.`);
  }
  return p;
}

/** Script inputs: `{ inputId: value }` (the engine stores the text; a non-object cannot be applied). */
export function scriptInputsProblems(raw: string): string[] {
  if (!raw.trim()) return [];
  try {
    const v = JSON.parse(raw);
    return v !== null && typeof v === 'object' && !Array.isArray(v)
      ? []
      : ['Script inputs must be a JSON object ({ "inputId": value }) — or empty: inherited.'];
  } catch {
    return ['Script inputs must be valid JSON (or empty: inherited).'];
  }
}

export interface RehabilitationDraft {
  retirementRecordId: string;
  premise: string;
  changes: string[];
  symbol: string;
  timeframe: string;
  parametersJson: string;
  /** Script override: `inherit` (null — the retired strategy's script) or `replace` (send `scriptSource`). */
  scriptMode: OverrideMode;
  scriptSource: string;
  /** `{ inputId: value }` overrides of the script's inputs; empty = inherited. */
  scriptInputsJson: string;
  /** Regime gate override: inherit (null), replace (send the JSON) or remove (`{}` — no gate). */
  regimeMode: OverrideMode;
  regimeGateJson: string;
  /** Session filter override: inherit (null), replace (send the JSON) or remove (`{}` — no filter). */
  sessionMode: OverrideMode;
  sessionFilterJson: string;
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
    scriptMode: 'inherit',
    scriptSource: '',
    scriptInputsJson: '',
    regimeMode: 'inherit',
    regimeGateJson: '',
    sessionMode: 'inherit',
    sessionFilterJson: '',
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
  if (d.scriptMode === 'replace' && !d.scriptSource.trim())
    p.push('Give the new script source, or keep the script inherited.');
  p.push(...scriptInputsProblems(d.scriptInputsJson));
  if (d.regimeMode === 'replace') p.push(...regimeGateProblems(d.regimeGateJson));
  if (d.sessionMode === 'replace') p.push(...sessionFilterProblems(d.sessionFilterJson));
  if (d.idempotencyKey.trim().length > 100)
    p.push('The idempotency key is at most 100 characters.');
  return p;
}

/**
 * A gate override as the engine reads it (`cfg.X ?? retired.X`): null inherits — so an EMPTY string must never be sent
 * (it would replace the gate with nothing) —, `{}` is "no gate" (valid in `RegimeGateRules` / `SessionFilterRules`).
 */
export function gateOverride(mode: OverrideMode, raw: string): string | null {
  if (mode === 'remove') return '{}';
  if (mode === 'replace') return raw.trim() || null;
  return null;
}

const optId = (v: string) => (v.trim() ? Number(v.trim()) : null);
const optText = (v: string) => (v.trim() ? v.trim() : null);

export function rehabilitationBody(d: RehabilitationDraft): ProposeRehabilitationRequest {
  const candidate = {
    symbol: optText(d.symbol)?.toUpperCase() ?? null,
    timeframe: optText(d.timeframe)?.toUpperCase() ?? null,
    parametersJson: optText(d.parametersJson),
    scriptSource: d.scriptMode === 'replace' && d.scriptSource.trim() ? d.scriptSource : null,
    scriptInputsJson: optText(d.scriptInputsJson),
    regimeGateJson: gateOverride(d.regimeMode, d.regimeGateJson),
    sessionFilterJson: gateOverride(d.sessionMode, d.sessionFilterJson),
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
  /** created (a NEW paused draft) · pending (sent for approval) · refused (-11, a result) · hidden (-14) · failed. */
  kind: 'created' | 'pending' | 'refused' | 'hidden' | 'failed';
  tone: 'ok' | 'warn' | 'info' | 'hidden' | 'bad';
  text: string;
  /** The stored row (created, or refused with every eligibility check); null for -14 / validation / transport. */
  row: StrategyRehabilitation | null;
}

/**
 * The answer to `POST rehabilitations`: `00` = a NEW Draft + Paused candidate (the full gate stack decides; the retired
 * strategy is unchanged) or "already proposed with this key"; a refusal is `-11` WITH the refused row (its eligibility
 * checks), or `-11` without one — a RESULT (info, never red); `-14` is hidden from you or does not exist; `-202-approval`
 * is pending. Anything else failed.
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
      kind: 'created',
      tone: 'ok',
      text: m || 'Rehabilitation proposed: a new paused draft was created.',
      row,
    };
  if (r?.responseCode === '-202-approval')
    return { kind: 'pending', tone: 'warn', text: m || 'Sent for approval.', row: null };
  if (r?.responseCode === '-14')
    return { kind: 'hidden', tone: 'hidden', text: HIDDEN_OR_MISSING, row: null };
  if (r?.responseCode === '-11')
    return { kind: 'refused', tone: 'info', text: m || 'The engine refused the proposal.', row };
  return { kind: 'failed', tone: 'bad', text: m || 'The engine refused the proposal.', row };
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
  return rkHiddenMessage(what); // kit v4: the shared wording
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
  return rkWithHidden(s, what); // kit v4: the shared alias
}

// ── research kit v2 presentation (docs/design/research-ui-kit.md): states, words, units, links ──

export const RI_QUESTION = '/research-studio/intelligence/questions';
export const RI_INVESTIGATION = '/research-studio/intelligence/investigations';
export const INVESTIGATIONS_AREA = '/strategy-intelligence/investigations';
export const DISCOVERY_AREA = '/strategy-intelligence/discovery';
export const RI_DEPLOYMENT = '/research-studio/intelligence/deployment';

export interface DiscoveryLinkRow {
  kind: string;
  label: string;
  route: (string | number)[];
  queryParams?: Record<string, string | number>;
}

/**
 * The SX-1 record of the research a strategy came from (engine `discovery`, UX gaps 2026-12-23) as links: the discovery admission,
 * the outcome (the outcomes list filtered to its investigation), the RI investigation and question, and the handoff (RI-7's
 * deployment page — the console has no page per handoff). Ids come from the engine, never parsed out of `sourceDetail`.
 */
export function discoveryLinks(d: StrategyDiscoveryLink | null | undefined): DiscoveryLinkRow[] {
  if (!d) return [];
  const out: DiscoveryLinkRow[] = [];
  if (d.admissionId)
    out.push({
      kind: 'Discovery admission',
      label: `#${d.admissionId}${d.admissionDecision ? ' · ' + words(d.admissionDecision) : ''} (${words(d.queue)} queue)`,
      route: [DISCOVERY_AREA, 'admissions', d.admissionId],
    });
  out.push({
    kind: 'Discovery outcome',
    label: `#${d.outcomeId} · ${words(d.outcomeKind)}`,
    route: [DISCOVERY_AREA, 'outcomes'],
    queryParams: { investigationId: d.investigationId },
  });
  out.push({
    kind: 'RI investigation',
    label: `#${d.investigationId}`,
    route: [RI_INVESTIGATION, d.investigationId],
  });
  if (d.questionId)
    out.push({
      kind: 'RI question',
      label: `#${d.questionId}`,
      route: [RI_QUESTION, d.questionId],
    });
  if (d.handoffId)
    out.push({ kind: 'Research handoff', label: `#${d.handoffId}`, route: [RI_DEPLOYMENT] });
  return out;
}

/** A situation as a kit state: within range ok · feed / execution warn · capacity info · mechanism bad · insufficient warn. */
export function situationState(s: string | null | undefined): RkState {
  if (!s) return { tone: 'neutral', label: 'Not diagnosed yet' };
  return {
    tone: SITUATION_TONE[s] ?? 'neutral',
    label: SITUATION_TEXT[s] ?? spaced(s),
    hint: SITUATION_MEANING[s],
  };
}

/** A review's headline state: awaiting its mandatory response (warn), else its situation. */
export function reviewState(r: Pick<StrategyRetirement, 'state' | 'situation'>): RkState {
  return isAwaiting(r)
    ? {
        tone: 'warn',
        label: 'Awaiting the mandatory response',
        hint: 'Diagnosed only once the lifecycle’s own protection is in effect.',
      }
    : situationState(r.situation);
}

export const MANDATORY_TEXT: Record<string, string> = {
  Applied: 'Protection applied',
  Pending: 'Protection pending',
  NotRequired: 'No protection required',
};

/** The lifecycle's own protection (it acts FIRST): applied ok · pending warn · not required neutral. */
export function mandatoryState(m: string | null | undefined): RkState {
  const label = m ? (MANDATORY_TEXT[m] ?? spaced(m)) : 'Not recorded';
  switch (m) {
    case 'Applied':
      return { tone: 'ok', label };
    case 'Pending':
      return {
        tone: 'warn',
        label,
        hint: 'Nothing is diagnosed until the protection is in effect.',
      };
    default:
      return { tone: 'neutral', label };
  }
}

export function rehabState(s: string | null | undefined): RkState {
  return { tone: (s && REHAB_STATE_TONE[s]) || 'neutral', label: s ? spaced(s) : 'Unknown' };
}

export function claimState(s: string | null | undefined): RkState {
  return { tone: (s && CLAIM_TONE[s]) || 'neutral', label: s ? spaced(s) : 'Not assessed' };
}

/** A diagnosis check's outcome: passed ok · failed bad · untested warn · not applicable neutral. */
export function checkOutcomeState(o: string | null | undefined): RkState {
  const k = (o ?? '').toLowerCase().replace(/[\s_-]/g, '');
  if (k === 'passed' || k === 'pass') return { tone: 'ok', label: 'Passed' };
  if (k === 'failed' || k === 'fail') return { tone: 'bad', label: 'Failed' };
  if (k === 'untested') return { tone: 'warn', label: 'Untested' };
  if (k === 'notapplicable' || k === 'na') return { tone: 'neutral', label: 'Not applicable' };
  return { tone: 'neutral', label: o && o !== '—' ? spaced(o) : 'Not assessed' };
}

export function eligibilityState(passed: boolean): RkState {
  return passed ? { tone: 'ok', label: 'Passed' } : { tone: 'bad', label: 'Failed' };
}

export const PREMISE_TEXT: Record<string, string> = {
  Mechanism: 'Mechanism',
  Scope: 'Scope',
  CorrectedData: 'Corrected data',
  ExecutionAssumptions: 'Execution assumptions',
  AccountContext: 'Account context',
};

/** What evidence each premise change needs (engine `RehabilitationEligibility`). */
export const PREMISE_EVIDENCE: Record<string, string> = {
  Mechanism: 'A different mechanism than the one the review found failed.',
  Scope: 'A narrower or different scope (symbol, session, regime) than the retired one traded.',
  CorrectedData: 'Needs a reconstruction backtest run on the corrected data.',
  ExecutionAssumptions:
    'Needs a prospective backtest run on another cost model, run after the diagnosis.',
  AccountContext: 'Needs a trading account whose objective is newer than the diagnosis.',
};

export function premiseText(c: string): string {
  return PREMISE_TEXT[c] ?? spaced(c);
}

export function responseText(r: string | null | undefined): string {
  return r ? (RESPONSE_TEXT[r] ?? spaced(r)) : 'none named';
}

export function triggerText(t: string | null | undefined): string {
  return t ? spaced(t) : 'unknown trigger';
}

/** Raw enum names inside an engine title ("MechanismFailed → FollowRetirementRules") read as words. */
export function readableTitle(t: string | null | undefined): string {
  if (!t) return '—';
  return t.replace(/\b[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+\b/g, (w) => spaced(w));
}

export const TIMELINE_KIND_TEXT: Record<string, string> = {
  admission: 'Admission',
  trigger: 'Trigger',
  diagnosis: 'Diagnosis',
  rehabilitation: 'Rehabilitation',
  'rehabilitation-of': 'Rehabilitation of',
};

/** The record a dossier timeline entry names. */
export function timelineRoute(e: { kind: string; id: number }): (string | number)[] | null {
  if (!Number.isInteger(e.id) || e.id <= 0) return null;
  switch (e.kind) {
    case 'admission':
      return [DOSSIER_AREA, 'admissions', e.id];
    case 'trigger':
    case 'diagnosis':
      return [DOSSIER_AREA, 'retirements', e.id];
    case 'rehabilitation':
    case 'rehabilitation-of':
      return [DOSSIER_AREA, 'rehabilitations', e.id];
    default:
      return null;
  }
}

export interface ClaimCounts {
  failed: number;
  survived: number;
  untested: number;
  other: number;
  total: number;
}

/** Claims by verdict (counted from the claims the engine sent — never from withheld ones). */
export function claimCounts(v: unknown): ClaimCounts {
  const c = claimsOf(v);
  const n = (s: string) => c.filter((x) => x.status === s).length;
  const failed = n('Failed');
  const survived = n('Survived');
  const untested = n('Untested');
  return {
    failed,
    survived,
    untested,
    other: c.length - failed - survived - untested,
    total: c.length,
  };
}

/** A number for reading: grouped, whole counts without decimals, a true minus. */
export function figure(v: number): string {
  return v < 0 ? `−${kitNum(-v)}` : kitNum(v);
}

/** An R figure with its unit: "−0.04 R"; null reads "unknown". */
export function rFig(v: number | null | undefined, unit = 'R'): string {
  return v === null || v === undefined || !Number.isFinite(v) ? 'unknown' : `${figure(v)} ${unit}`;
}

export interface Figure {
  label: string;
  value: string;
}

const NUMBER_LABEL: Record<string, [string, string]> = {
  corrections: ['Feed corrections', 'corrections'],
  trades: ['Trades', 'trades'],
  minimum: ['Minimum to judge', 'trades'],
  mean: ['Mean net', 'R/trade'],
  low: ['Registered low', 'R/trade'],
  high: ['Registered high', 'R/trade'],
  sd: ['Spread of results (SD)', 'R/trade'],
  excessRatio: ['Excess cost ratio', '×'],
  breaches: ['Independent breaches', 'breaches'],
  drawdownR: ['Drawdown', 'R'],
  maxDrawdownR: ['Drawdown bound', 'R'],
};

/**
 * A check's `numbers` as labelled figures WITH units ("Trades 80 of a minimum 60 trades", "Mean net −0.04 R/trade vs
 * registered 0.02 … 0.1 R/trade"); a key the console does not know keeps its own (spaced) name and no unit; null is
 * "unknown".
 */
export function checkFigures(numbers: unknown, units?: unknown): Figure[] {
  if (!isObj(numbers)) return [];
  // UX gaps 2026-12-23: the engine sends each number's unit (`units`, beside `numbers`); the console's table is the fallback
  // for a row written without it.
  const sent = isObj(units) ? units : null;
  const n = (k: string) => num(numbers[k]);
  const used = new Set<string>();
  const out: Figure[] = [];
  if (n('trades') !== null && n('minimum') !== null) {
    out.push({
      label: 'Trades',
      value: `${figure(n('trades')!)} of a minimum ${figure(n('minimum')!)} trades`,
    });
    used.add('trades').add('minimum');
  }
  if (n('mean') !== null && n('low') !== null && n('high') !== null) {
    out.push({
      label: 'Mean net',
      value: `${figure(n('mean')!)} R/trade vs registered ${figure(n('low')!)} … ${figure(n('high')!)} R/trade`,
    });
    used.add('mean').add('low').add('high');
  }
  for (const [key, raw] of Object.entries(numbers)) {
    if (used.has(key)) continue;
    const [label, fallback] = NUMBER_LABEL[key] ?? [spaced(key), ''];
    const engineUnit = sent && typeof sent[key] === 'string' ? (sent[key] as string) : null;
    const v = num(raw);
    out.push({
      label,
      value:
        v === null
          ? 'unknown'
          : engineUnit !== null
            ? unitFigure(v, engineUnit)
            : fallback
              ? `${figure(v)} ${fallback}`
              : figure(v),
    });
  }
  return out;
}

/**
 * A number in the engine's unit (`DiagnosisCheckUnits`): `R`, `trades`, `days`, `fills`, `sessions`, `pips` as words after the
 * figure; `ratio` as a percentage; `count` bare; `id` as "#n" (a record id, not a quantity).
 */
export function unitFigure(v: number, unit: string): string {
  switch (unit) {
    case 'ratio':
      return `${figure(Math.round(v * 1000) / 10)} %`;
    case 'count':
      return figure(v);
    case 'id':
      return `#${v}`;
    default:
      return `${figure(v)} ${unit}`;
  }
}

/** A strategy as the engine names it: "EURUSD trend (EURUSD)"; a missing name reads "#id (not found)" — never a guessed "Strategy #id". */
export function strategyLabel(
  id: number | null | undefined,
  name: string | null | undefined,
  symbol: string | null | undefined,
  state?: string | null,
): string {
  if (id === null || id === undefined) return '—';
  if (name) return symbol ? `${name} (${symbol})` : name;
  if (state === 'notFound') return `#${id} (not found)`;
  return `strategy #${id}`;
}

export interface KvLink {
  label: string;
  route: (string | number)[];
}
export interface KvRow {
  label: string;
  text: string;
  links: KvLink[];
}

const ID_LINKS: Record<string, [string, string]> = {
  backtestRunId: ['/backtests', 'Backtest run'],
  evidenceBacktestRunId: ['/backtests', 'Backtest run'],
  reconstructionBacktestRunId: ['/backtests', 'Reconstruction run'],
  prospectiveBacktestRunId: ['/backtests', 'Prospective run'],
  tradingAccountId: ['/trading-accounts', 'Account'],
  accountId: ['/trading-accounts', 'Account'],
  strategyId: ['/strategies', 'Strategy'],
  lineageRootStrategyId: ['/strategies', 'Strategy'],
  candidateStrategyId: ['/strategies', 'Strategy'],
  questionId: [RI_QUESTION, 'RI question'],
  stopRecordId: [RI_STOP, 'RI-10 stop'],
  investigationId: [RI_INVESTIGATION, 'RI investigation'],
};
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function textOf(v: unknown): string {
  if (v === null || v === undefined) return 'not recorded';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'number') return Number.isFinite(v) ? figure(v) : 'unknown';
  if (typeof v === 'string') return ISO.test(v) ? utcStamp(v) : v;
  if (Array.isArray(v)) return v.length ? v.map(textOf).join('; ') : 'none';
  if (isObj(v))
    return Object.entries(v)
      .map(([k, x]) => `${spaced(k).toLowerCase()} ${textOf(x)}`)
      .join(' · ');
  return String(v);
}

function linksOf(key: string, v: unknown, out: KvLink[]): void {
  const l = ID_LINKS[key];
  if (l && typeof v === 'number' && Number.isInteger(v) && v > 0) {
    out.push({ label: `${l[1]} #${v}`, route: [l[0], v] });
    return;
  }
  if (Array.isArray(v)) for (const x of v) linksOf(key, x, out);
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) linksOf(k, x, out);
}

/**
 * A stored JSON document (evidence, gates, funding, affected, mandatory-response detail) as labelled rows: plain-word
 * labels, values formatted (UTC instants, grouped numbers, yes/no), record ids recognised by key turned into links
 * (backtest run → `/backtests/:id`, account → `/trading-accounts/:id`, …). Raw JSON stays behind "Machine-readable".
 */
export function kvRows(v: unknown): KvRow[] {
  const entries: [string, unknown][] = Array.isArray(v)
    ? v.map((x, i) => [String(i + 1), x] as [string, unknown])
    : isObj(v)
      ? Object.entries(v)
      : [];
  return entries.map(([key, x]) => {
    const links: KvLink[] = [];
    linksOf(key, x, links);
    return { label: /^\d+$/.test(key) ? key : spaced(key), text: textOf(x), links };
  });
}

/** Pretty JSON for the "Machine-readable" toggle. */
export function machineJson(v: unknown): string {
  try {
    return JSON.stringify(v, null, 2) ?? 'null';
  } catch {
    return String(v);
  }
}

/** A reopen trigger subject (`question:41`, `strategy:42`) as a link where the console has a page for it. */
export function subjectLink(s: string): { label: string; route: (string | number)[] | null } {
  const m = /^([a-z-]+):(\d+)$/i.exec(s.trim());
  if (!m) return { label: s, route: null };
  const id = Number(m[2]);
  switch (m[1].toLowerCase()) {
    case 'question':
      return { label: `RI question #${id}`, route: [RI_QUESTION, id] };
    case 'strategy':
      return { label: `Strategy #${id} dossier`, route: [`${DOSSIER_AREA}/strategies`, id] };
    case 'investigation':
      return { label: `RI investigation #${id}`, route: [RI_INVESTIGATION, id] };
    case 'stop':
      return { label: `RI-10 stop #${id}`, route: [RI_STOP, id] };
    default:
      return { label: s, route: null };
  }
}

/** Derived (not sent): how many months the envelope needs to judge = minTradesToJudge ÷ tradesPerMonth, 1 decimal. */
export function monthsToJudge(
  e: Pick<EnvelopeView, 'minTradesToJudge' | 'tradesPerMonth'>,
): number | null {
  if (e.minTradesToJudge === null || e.tradesPerMonth === null || e.tradesPerMonth <= 0)
    return null;
  return Math.round((e.minTradesToJudge / e.tradesPerMonth) * 10) / 10;
}

export interface ConfigDiffRow {
  field: string;
  candidate: string;
  inherited: string;
}

const configValue = (v: unknown): string => {
  if (v === undefined) return 'inherited';
  if (v === null) return 'inherited';
  if (typeof v === 'string') {
    try {
      const parsed: unknown = JSON.parse(v);
      if (parsed && typeof parsed === 'object') return JSON.stringify(parsed);
    } catch {
      /* plain text */
    }
    return v;
  }
  return typeof v === 'object' ? JSON.stringify(v) : textOf(v);
};

/** What the candidate changes against what it inherits, field by field (the union of both documents' keys). */
export function configDiff(candidate: unknown, inherited: unknown): ConfigDiffRow[] {
  const c = isObj(candidate) ? candidate : {};
  const h = isObj(inherited) ? inherited : {};
  const keys = [...new Set([...Object.keys(c), ...Object.keys(h)])];
  return keys.map((k) => ({
    field: spaced(k.replace(/Json$/, '')),
    candidate: k in c ? configValue(c[k]) : 'inherited',
    inherited: k in h ? configValue(h[k]) : 'not recorded',
  }));
}

/** One line of a long text ("…" after `n` characters) for a table cell; the full text stays in the title. */
export function excerpt(s: string | null | undefined, n = 120): string {
  if (!s) return '';
  return s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`;
}

/** The query params a link out of an as-of view carries. */
export function asOfParams(asOf: string | null | undefined): Record<string, string> {
  return asOf ? { asOf } : {};
}
