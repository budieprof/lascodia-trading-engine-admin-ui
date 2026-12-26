/**
 * P2-E · "Record a design for this question" (RI design record, ri-design/1), pure logic.
 *
 * Engine (round 6, `wip/release/round6` b3f238bef, `ResearchIntelligenceDesignController.RecordDesign`):
 * `POST research-intelligence/designs` (`intel.register`, a person only) with `{ questionId, design }`. One call
 * records, judges and sets the status; nothing edits or deletes it afterwards. The checks here mirror the engine's
 * schema (`ResearchDesignDocument.JsonSchema`, `additionalProperties: false`), its rules (`ResearchDesignRules.Judge`)
 * and a person's extra requirements (`RecordResearchDesignCommandHandler.PersonRequirements`) so a person sees the
 * same refusals before sending. They are form validation, not evaluation: the engine still judges the record.
 */
import type { ChartSelection } from '../chart-lab.contracts';

/** The route, under the API base (`/api/v1/lascodia-trading-engine`). */
export const DESIGN_RECORD_PATH = '/research-intelligence/designs';
/** The permission the POST needs. */
export const DESIGN_RECORD_PERMISSION = 'intel.register';

/** Engine timeframes (`Timeframe` enum). */
export const ENGINE_TIMEFRAMES = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'] as const;

export const FEASIBILITY_KEYS = [
  'pointInTime',
  'data',
  'controls',
  'executionModel',
  'effectiveSample',
] as const;
export type FeasibilityKey = (typeof FEASIBILITY_KEYS)[number];

export const FEASIBILITY_LABELS: Record<FeasibilityKey, string> = {
  pointInTime: 'Point in time: could every input be observed at decision time?',
  data: 'Data',
  controls: 'Controls',
  executionModel: 'Execution model',
  effectiveSample: 'Effective sample',
};

export interface FeasibilityDraft {
  /** '' = not answered yet (the person must choose). */
  available: '' | 'yes' | 'no';
  note: string;
}

/** What the person types. Numbers are kept as text until sent. */
export interface DesignDraft {
  title: string;
  mechanism: string;
  decisionAction: string;
  currentDefault: string;
  precedentMode: 'none' | 'prior';
  precedentKey: string;
  precedentDescriptorId: string;
  smallestMaterialDifference: string;
  noPrecedentReason: string;
  rivals: { explanation: string; prediction: string }[];
  observation: string;
  falsifier: string;
  mechanismPrediction: string;
  cheapestControl: string;
  feasibility: Record<FeasibilityKey, FeasibilityDraft>;
  independentUnits: string;
  /** Capabilities waited for, comma separated. */
  requires: string;
  eligibleData: string;
  computeSeconds: string;
  llmTokens: string;
  exposureBuckets: string;
  cheaperFirst: string;
  primaryComparison: string;
  usefulEffect: string;
  uncertaintyMethod: string;
  searchAllowance: string;
  stoppingRule: string;
  outcomes: { if: string; action: string }[];
}

export function emptyDraft(): DesignDraft {
  const item = (): FeasibilityDraft => ({ available: '', note: '' });
  return {
    title: '',
    mechanism: '',
    decisionAction: '',
    currentDefault: '',
    precedentMode: 'none',
    precedentKey: '',
    precedentDescriptorId: '',
    smallestMaterialDifference: '',
    noPrecedentReason: '',
    rivals: [{ explanation: '', prediction: '' }],
    observation: '',
    falsifier: '',
    mechanismPrediction: '',
    cheapestControl: '',
    feasibility: {
      pointInTime: item(),
      data: item(),
      controls: item(),
      executionModel: item(),
      effectiveSample: item(),
    },
    independentUnits: '',
    requires: '',
    eligibleData: '',
    computeSeconds: '',
    llmTokens: '0',
    exposureBuckets: '0',
    cheaperFirst: '',
    primaryComparison: '',
    usefulEffect: '',
    uncertaintyMethod: '',
    searchAllowance: '',
    stoppingRule: '',
    outcomes: [
      { if: '', action: '' },
      { if: '', action: '' },
    ],
  };
}

/** The scope, from the chart selection: development data the person has already seen. */
export interface DesignScope {
  symbol: string;
  timeframe: string;
  fromUtc: string;
  toUtc: string;
}

export function scopeOf(sel: ChartSelection | null): DesignScope | null {
  if (!sel) return null;
  return {
    symbol: sel.symbol,
    timeframe: sel.timeframe,
    fromUtc: new Date(sel.fromMs).toISOString(),
    toUtc: new Date(sel.toMs).toISOString(),
  };
}

/** One field error, keyed by the engine's field path (e.g. `rivals[0].explanation`). */
export interface FieldError {
  field: string;
  text: string;
}

/** The engine's `ResearchDesignRules.NormaliseAction` (used to compare rival predictions). */
export function normaliseText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9%.\- ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\- ]+|[.\- ]+$/g, '');
}

/** The engine's `CampaignRules.MaxAttemptsFromSearchAllowance`: the largest counted budget, or null. */
export function searchAllowanceCount(text: string): number | null {
  let best: number | null = null;
  for (const m of text.matchAll(
    /(\d[\d,]*)\s*(?:attempts?|trials?|designs?|variants?|candidates?)\b/gi,
  )) {
    const n = Number(m[1].replace(/,/g, ''));
    if (Number.isSafeInteger(n) && n > 0) best = best === null ? n : Math.max(best, n);
  }
  return best;
}

function text(
  errors: FieldError[],
  field: string,
  value: string,
  min: number,
  max: number,
  what = 'required',
): void {
  const v = value.trim();
  if (v.length === 0) {
    if (min > 0) errors.push({ field, text: what });
  } else if (v.length < min) errors.push({ field, text: `at least ${min} characters` });
  else if (v.length > max) errors.push({ field, text: `at most ${max} characters` });
}

const intText = (s: string) => /^\d+$/.test(s.trim());

/**
 * Every refusal the engine would give before writing, as field errors. Empty = the engine will accept the shape;
 * its own judgement (Frozen, closed, waiting, dormant) still decides the status.
 */
export function validateDesign(
  questionId: number | null,
  scope: DesignScope | null,
  d: DesignDraft,
  nowMs: number,
): FieldError[] {
  const e: FieldError[] = [];
  if (!questionId || questionId <= 0)
    e.push({ field: 'questionId', text: 'Record or pick a question first' });

  text(e, 'title', d.title, 3, 300);
  text(e, 'mechanism', d.mechanism, 1, 2000, 'the hypothesis: why would the effect exist?');
  text(e, 'decision.action', d.decisionAction, 3, 2000, 'which action could change?');
  text(e, 'decision.currentDefault', d.currentDefault, 2, 2000, 'what is the current default?');

  if (d.precedentMode === 'prior') {
    const key = d.precedentKey.trim();
    const desc = d.precedentDescriptorId.trim();
    if (!key && !desc)
      e.push({ field: 'precedent.key', text: 'name the prior experiment (key or descriptor id)' });
    if (key.length > 400) e.push({ field: 'precedent.key', text: 'at most 400 characters' });
    if (desc && (!intText(desc) || Number(desc) < 1))
      e.push({ field: 'precedent.descriptorId', text: 'a whole number of at least 1' });
    text(
      e,
      'precedent.smallestMaterialDifference',
      d.smallestMaterialDifference,
      1,
      2000,
      'the smallest material difference from the precedent',
    );
  } else {
    text(
      e,
      'precedent.noPrecedentReason',
      d.noPrecedentReason,
      1,
      2000,
      'why no precedent applies',
    );
  }

  if (d.rivals.length < 1) e.push({ field: 'rivals', text: 'at least one rival explanation' });
  if (d.rivals.length > 8) e.push({ field: 'rivals', text: 'at most 8 rivals' });
  d.rivals.forEach((r, i) => {
    text(e, `rivals[${i}].explanation`, r.explanation, 3, 1000);
    text(
      e,
      `rivals[${i}].predictionIfMechanismAbsent`,
      r.prediction,
      3,
      1000,
      'what would it predict if the mechanism were absent?',
    );
  });
  const predictions = d.rivals.map((r) => normaliseText(r.prediction)).filter((p) => p.length > 0);
  const mech = normaliseText(d.mechanismPrediction);
  if (predictions.length > 0 && mech.length > 0 && predictions.every((p) => p === mech))
    e.push({
      field: 'rivals',
      text: 'every rival predicts exactly what the hypothesis predicts: no observation can separate them',
    });
  else if (new Set(predictions).size !== predictions.length)
    e.push({
      field: 'rivals',
      text: 'two rivals make the same prediction: merge them or name what separates them',
    });

  text(e, 'discriminating.observation', d.observation, 3, 2000);
  text(e, 'discriminating.falsifier', d.falsifier, 3, 2000);
  text(
    e,
    'discriminating.mechanismPrediction',
    d.mechanismPrediction,
    1,
    1000,
    'what does the hypothesis predict for the observation?',
  );
  text(
    e,
    'discriminating.cheapestControl',
    d.cheapestControl,
    1,
    2000,
    'which control tells the hypothesis from its strongest rival?',
  );

  for (const k of FEASIBILITY_KEYS) {
    const f = d.feasibility[k];
    if (f.available === '')
      e.push({ field: `feasibility.${k}.available`, text: 'available or not?' });
    text(e, `feasibility.${k}.note`, f.note, 2, 1000, 'say why it is (or is not) available');
  }
  if (d.independentUnits.trim() && !intText(d.independentUnits))
    e.push({ field: 'feasibility.independentUnits', text: 'a whole number' });
  const req = requiresList(d.requires);
  if (req.length > 8) e.push({ field: 'feasibility.requires', text: 'at most 8 capabilities' });
  if (req.some((r) => r.length > 120))
    e.push({ field: 'feasibility.requires', text: 'each at most 120 characters' });
  text(e, 'feasibility.eligibleData', d.eligibleData, 0, 2000);

  const secs = Number(d.computeSeconds.trim());
  if (!d.computeSeconds.trim() || !Number.isFinite(secs) || secs <= 0)
    e.push({ field: 'cost.computeSeconds', text: 'the compute budget in seconds (more than 0)' });
  if (!intText(d.llmTokens)) e.push({ field: 'cost.llmTokens', text: 'a whole number, 0 or more' });
  if (!intText(d.exposureBuckets))
    e.push({ field: 'cost.exposureBuckets', text: 'a whole number, 0 or more' });
  text(
    e,
    'cost.cheaperFirst',
    d.cheaperFirst,
    3,
    2000,
    'can an existing calculation, replay or data audit resolve this first?',
  );

  text(e, 'rule.primaryComparison', d.primaryComparison, 3, 2000);
  text(e, 'rule.usefulEffect', d.usefulEffect, 1, 1000);
  text(e, 'rule.uncertaintyMethod', d.uncertaintyMethod, 3, 1000);
  text(e, 'rule.searchAllowance', d.searchAllowance, 1, 1000);
  if (d.searchAllowance.trim() && searchAllowanceCount(d.searchAllowance) === null)
    e.push({
      field: 'rule.searchAllowance',
      text: 'a counted budget, e.g. "at most 100 attempts"',
    });
  text(e, 'rule.stoppingRule', d.stoppingRule, 3, 1000);
  if (d.outcomes.length < 1)
    e.push({ field: 'rule.outcomes', text: 'name the action for each possible outcome' });
  if (d.outcomes.length > 8) e.push({ field: 'rule.outcomes', text: 'at most 8 outcomes' });
  d.outcomes.forEach((o, i) => {
    text(e, `rule.outcomes[${i}].if`, o.if, 2, 1000);
    text(e, `rule.outcomes[${i}].action`, o.action, 2, 1000);
  });

  if (!scope) e.push({ field: 'scope', text: 'select a window on the chart first' });
  else {
    if (!scope.symbol.trim() || scope.symbol.length > 32)
      e.push({ field: 'scope.symbol', text: 'the instrument (at most 32 characters)' });
    if (!(ENGINE_TIMEFRAMES as readonly string[]).includes(scope.timeframe))
      e.push({ field: 'scope.timeframe', text: 'this resolution has no engine timeframe' });
    const from = Date.parse(scope.fromUtc);
    const to = Date.parse(scope.toUtc);
    if (!(from < to)) e.push({ field: 'scope', text: 'fromUtc must be before toUtc' });
    else if (to > nowMs)
      e.push({ field: 'scope.toUtc', text: 'the data cutoff cannot be in the future' });
  }
  return e;
}

/** Rivals the observation does not separate from the hypothesis: the engine records the design Dormant. */
export function unseparatedRivals(d: DesignDraft): number[] {
  const mech = normaliseText(d.mechanismPrediction);
  if (!mech) return [];
  return d.rivals.flatMap((r, i) => (normaliseText(r.prediction) === mech ? [i] : []));
}

function requiresList(s: string): string[] {
  return s
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x.length > 0);
}

/** The request body, exactly as sent. Only the schema's fields; never `studyId`, never a `schema` key. */
export function designRequest(questionId: number, scope: DesignScope, d: DesignDraft) {
  const t = (s: string) => s.trim();
  const precedent: Record<string, unknown> =
    d.precedentMode === 'prior'
      ? {
          ...(t(d.precedentKey) ? { key: t(d.precedentKey) } : {}),
          ...(t(d.precedentDescriptorId)
            ? { descriptorId: Number(t(d.precedentDescriptorId)) }
            : {}),
          smallestMaterialDifference: t(d.smallestMaterialDifference),
        }
      : { noPrecedentReason: t(d.noPrecedentReason) };
  const feasibility: Record<string, unknown> = {};
  for (const k of FEASIBILITY_KEYS)
    feasibility[k] = {
      available: d.feasibility[k].available === 'yes',
      note: t(d.feasibility[k].note),
    };
  if (t(d.independentUnits)) feasibility['independentUnits'] = Number(t(d.independentUnits));
  const req = requiresList(d.requires);
  if (req.length) feasibility['requires'] = req;
  if (t(d.eligibleData)) feasibility['eligibleData'] = t(d.eligibleData);
  return {
    questionId,
    design: {
      title: t(d.title),
      mechanism: t(d.mechanism),
      decision: { action: t(d.decisionAction), currentDefault: t(d.currentDefault) },
      precedent,
      rivals: d.rivals.map((r) => ({
        explanation: t(r.explanation),
        predictionIfMechanismAbsent: t(r.prediction),
      })),
      discriminating: {
        observation: t(d.observation),
        falsifier: t(d.falsifier),
        mechanismPrediction: t(d.mechanismPrediction),
        cheapestControl: t(d.cheapestControl),
      },
      feasibility,
      cost: {
        computeSeconds: Number(t(d.computeSeconds)),
        llmTokens: Number(t(d.llmTokens)),
        exposureBuckets: Number(t(d.exposureBuckets)),
        cheaperFirst: t(d.cheaperFirst),
      },
      rule: {
        primaryComparison: t(d.primaryComparison),
        usefulEffect: t(d.usefulEffect),
        uncertaintyMethod: t(d.uncertaintyMethod),
        searchAllowance: t(d.searchAllowance),
        stoppingRule: t(d.stoppingRule),
        outcomes: d.outcomes.map((o) => ({ if: t(o.if), action: t(o.action) })),
      },
      scope: {
        symbol: scope.symbol,
        timeframe: scope.timeframe,
        fromUtc: scope.fromUtc,
        toUtc: scope.toUtc,
      },
    },
  };
}

export type DesignRequest = ReturnType<typeof designRequest>;

// ── The answer ────────────────────────────────────────────────────────────────────────────────────────────────────

/** One deterministic check the engine recorded (`DesignCheck`, web JSON). */
export interface DesignCheckDto {
  key: string;
  passed: boolean;
  detail: string;
}

/** The parts of `ResearchDesignDto` the form reads. */
export interface RecordedDesignDto {
  summary: {
    id: number;
    status: string;
    statusReason: string | null;
    designHash: string;
    title?: string;
    questionId?: number | null;
  };
  checks: DesignCheckDto[] | null;
}

/** What `recorded` emits. */
export interface RecordedDesign {
  id: number;
  status: string;
  statusReason: string | null;
  designHash: string;
}

export const NOT_AVAILABLE_YET =
  'Not available yet: waits for the engine’s design-record route (round 6)';
export const AGENT_REVIEW_KEY = 'agent-review';

/** The status in words. Only Frozen opens an investigation; the engine's reason is shown for every other status. */
export function statusWords(
  status: string,
  statusReason: string | null,
): {
  usable: boolean;
  headline: string;
  reason: string | null;
} {
  if (status === 'Frozen')
    return {
      usable: true,
      headline: 'Frozen: usable for an investigation. It is final: it cannot be edited or deleted.',
      reason: null,
    };
  const what: Record<string, string> = {
    ClosedSameAction: 'Closed: every outcome leads to the same action, or it is already answered',
    ClosedInfeasible: 'Closed: no feasible distinguishing test',
    Waiting: 'Waiting for a capability',
    Dormant: 'Dormant: the observation cannot separate the hypothesis from a rival',
  };
  return {
    usable: false,
    headline: `${what[status] ?? `Recorded as ${status}`}. This record cannot open an investigation.`,
    reason: statusReason,
  };
}

/** A check in words; `agent-review` not passed is spelt out. */
export function checkWords(c: DesignCheckDto): string {
  if (c.key === AGENT_REVIEW_KEY && !c.passed)
    return 'Not passed: no Designer, related-work search or Critic took part. ' + c.detail;
  return (c.passed ? 'Passed: ' : 'Not passed: ') + c.detail;
}

export type DesignRefusal =
  | { kind: 'not-available-yet'; text: string }
  | { kind: 'switched-off'; text: string }
  | { kind: 'forbidden'; text: string }
  | { kind: 'hidden'; text: string }
  | { kind: 'invalid'; text: string }
  | { kind: 'unknown'; text: string }
  | { kind: 'error'; text: string };

interface Envelope {
  status?: unknown;
  responseCode?: unknown;
  message?: unknown;
  data?: unknown;
}

function envelopeOf(answer: unknown): Envelope | null {
  if (!answer || typeof answer !== 'object') return null;
  const a = answer as Envelope & { error?: unknown };
  if (typeof a.responseCode === 'string' || typeof a.status === 'boolean') return a;
  if (a.error && typeof a.error === 'object') return envelopeOf(a.error);
  return null;
}

/**
 * The answer, read by `responseCode` (never the HTTP status, except when there is no envelope).
 * `recorded` when `status` is true with a design; otherwise a worded refusal. Nothing was written on a refusal,
 * except `unknown` (the request may have reached the engine).
 */
export function readAnswer(
  answer: unknown,
): { kind: 'recorded'; design: RecordedDesignDto; message: string | null } | DesignRefusal {
  const env = envelopeOf(answer);
  const http = (answer as { status?: unknown } | null)?.status;
  const httpStatus = typeof http === 'number' ? http : null;
  const message = env && typeof env.message === 'string' && env.message ? env.message : null;
  if (!env) {
    if (httpStatus === 404 || httpStatus === null)
      return { kind: 'not-available-yet', text: NOT_AVAILABLE_YET };
    if (httpStatus === 503)
      return { kind: 'switched-off', text: 'Design records are switched off.' };
    if (httpStatus === 403 || httpStatus === 401)
      return {
        kind: 'forbidden',
        text: 'Needs intel.register, and only a person records a design.',
      };
    if (httpStatus === 0 || httpStatus >= 500 || httpStatus === 408)
      return {
        kind: 'unknown',
        text: 'Outcome unknown until re-read: the record may already exist. Sending the same content again returns the existing record.',
      };
    return { kind: 'error', text: `The engine refused the request (HTTP ${httpStatus}).` };
  }
  const code = typeof env.responseCode === 'string' ? env.responseCode : null;
  if (env.status === true && env.data && typeof env.data === 'object') {
    const d = env.data as RecordedDesignDto;
    if (d.summary && typeof d.summary.id === 'number')
      return { kind: 'recorded', design: d, message };
  }
  switch (code) {
    case '-503':
      return {
        kind: 'switched-off',
        text: 'Design records are switched off' + (message ? `: ${message}` : '.'),
      };
    case '-403':
      return {
        kind: 'forbidden',
        text:
          'Needs intel.register, and only a person records a design' +
          (message ? `: ${message}` : '.'),
      };
    case '-14':
      return { kind: 'hidden', text: 'This question is hidden from you or does not exist.' };
    case '-11':
      return { kind: 'invalid', text: message ?? 'The engine refused the design as invalid.' };
  }
  if (httpStatus === 503) return { kind: 'switched-off', text: 'Design records are switched off.' };
  return { kind: 'error', text: message ?? 'The engine did not record the design.' };
}

/** Times in UTC with the zone written. */
export function utcText(iso: string): string {
  return iso.replace('T', ' ').replace(/:\d\d(\.\d+)?Z$/, ' UTC');
}
