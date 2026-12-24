/**
 * SX-6 cross-capability investigation — pure (specs drive them). The engine decides everything (the cause is SX-4's
 * retirement situation; the evidence each cause REQUIRES; the actions within authority; the Director's next budget; the
 * Critic's deterministic check); the console reads the stored documents defensively and words them. Hidden research is
 * never reconstructed: a withheld record reads "hidden from you or does not exist", a withheld timeline item is counted
 * apart, and a null link is shown as missing.
 */
import { rkHiddenMessage } from '@shared/components/research-kit/rk-state-alias';
import type { ResponseData } from '@core/api/api.types';
import type { RkState, RkTone } from '@shared/components/research-kit/rk-states';
import { spaced } from '@shared/components/research-kit/rk-states';
import {
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import type {
  AskInvestigationRequest,
  CrossTimelineEntry,
  StrategyInvestigation,
} from '../types/investigation.types';

/** Kit tones only (docs/design/research-ui-kit.md §5): no per-page `muted`. */
type Tone = RkTone;

export const INVESTIGATION_AREA = '/strategy-intelligence/investigations';
export const ASK_CONFIRM_WORD = 'INVESTIGATE';
export const MIN_QUESTION = 10;
export const MAX_QUESTION = 2000;
export const MAX_KEY = 100;

export const HIDDEN_OR_MISSING = 'Hidden from you or does not exist.';

/** A not-found panel's message, worded for withheld records (`-14` covers hidden research too). */
export function hiddenMessage(what: string): string {
  return rkHiddenMessage(what); // kit v4: the shared wording
}

export function words(name: string | null | undefined): string {
  if (!name) return '—';
  return name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
}

export const CAUSE_TEXT: Record<string, string> = {
  NormalVariation: 'Normal variation — nothing weakened',
  SignalWeakened: 'The predictive signal weakened',
  ExecutionCostOnly: 'Only execution costs changed',
  InputCorrected: 'A historical input was corrected',
  BetterOpportunitiesDisplaced: 'Better opportunities displaced the strategy',
  InsufficientEvidence: 'The evidence is insufficient',
};

export const CAUSE_TONE: Record<string, Tone> = {
  NormalVariation: 'ok',
  SignalWeakened: 'bad',
  ExecutionCostOnly: 'warn',
  InputCorrected: 'warn',
  BetterOpportunitiesDisplaced: 'info',
  InsufficientEvidence: 'warn',
};

export const STATE_TEXT: Record<string, string> = {
  Diagnosed: 'Diagnosed — actions not yet applied',
  ActionsApplied: 'Actions applied within authority',
  ActionsWithheld: 'Actions withheld — no authority at the point of action',
  EvidenceIncomplete: 'Evidence incomplete — no action taken',
  ReportOnly: 'Report only — actions recorded as proposed',
};

export const STATE_TONE: Record<string, Tone> = {
  Diagnosed: 'info',
  ActionsApplied: 'ok',
  ActionsWithheld: 'warn',
  EvidenceIncomplete: 'warn',
  ReportOnly: 'neutral',
};

export const VERDICT_TONE: Record<string, Tone> = { None: 'neutral', Agrees: 'ok', Blocked: 'bad' };

export function causeText(c: string | null | undefined): string {
  return c ? (CAUSE_TEXT[c] ?? words(c)) : '—';
}

export function stateText(s: string | null | undefined): string {
  return s ? (STATE_TEXT[s] ?? words(s)) : '—';
}

// ── stored documents (read defensively) ──

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObj) : []);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

export interface EvidenceRow {
  id: string;
  requirement: string;
  present: boolean;
  detail: string;
  refs: string[];
}

/** The evidence the cause REQUIRES, each present or missing (an incomplete case takes no action). */
export function evidenceOf(x: Pick<StrategyInvestigation, 'evidence'>): EvidenceRow[] {
  return rows(x.evidence).map((e) => ({
    id: String(e['id'] ?? '—'),
    requirement: String(e['requirement'] ?? ''),
    present: e['present'] === true,
    detail: String(e['detail'] ?? ''),
    refs: strings(e['refs']),
  }));
}

export interface ActionRow {
  kind: string;
  description: string;
  effectful: boolean;
  effectKey: string | null;
  target: string | null;
  /** `planned` | `applied` | `already-applied` | `withheld` | `recorded` | `proposed` | `not-taken`. */
  outcome: string;
  effectRef: string | null;
  tone: Tone;
  outcomeText: string;
}

const OUTCOME: Record<string, [string, Tone]> = {
  planned: ['Planned', 'info'],
  applied: ['Applied', 'ok'],
  'already-applied': ['Already applied (the same effect, once)', 'ok'],
  withheld: ['Withheld — no authority', 'warn'],
  recorded: ['Recorded (no effect)', 'neutral'],
  proposed: ['Proposed only (report mode)', 'neutral'],
  'not-taken': ['Not taken (evidence incomplete)', 'warn'],
};

/** The downstream actions with their outcome: SMX proposes, never applies an order, a size or a lifecycle change. */
export function actionsOf(x: Pick<StrategyInvestigation, 'actions'>): ActionRow[] {
  return rows(x.actions).map((a) => {
    const outcome = String(a['outcome'] ?? 'planned');
    const [outcomeText, tone] = OUTCOME[outcome] ?? [spaced(outcome), 'neutral' as Tone];
    return {
      kind: String(a['kind'] ?? '—'),
      description: String(a['description'] ?? ''),
      effectful: a['effectful'] === true,
      effectKey: str(a['effectKey']),
      target: str(a['target']),
      outcome,
      effectRef: str(a['effectRef']),
      tone,
      outcomeText,
    };
  });
}

export interface BudgetRow {
  key: string;
  title: string;
  addresses: string;
  decisionValue: number | null;
  changeProbability: number | null;
  computeSeconds: number | null;
  worth: number | null;
  cost: number | null;
  score: number | null;
  rank: number | null;
  selected: boolean;
  explanation: string;
}

export interface NextBudgetView {
  /** Null = nothing deserves the budget now (the engine says so). */
  selectedKey: string | null;
  explanation: string;
  ranked: BudgetRow[];
}

/** The Director's ranked next budget, as scored (null when the document is absent). */
export function nextBudgetOf(x: Pick<StrategyInvestigation, 'nextBudget'>): NextBudgetView | null {
  const n = x.nextBudget;
  if (!isObj(n)) return null;
  return {
    selectedKey: str(n['selectedKey']),
    explanation: String(n['explanation'] ?? ''),
    ranked: rows(n['ranked'])
      .map((b) => ({
        key: String(b['key'] ?? ''),
        title: String(b['title'] ?? ''),
        addresses: String(b['addresses'] ?? ''),
        decisionValue: num(b['decisionValue']),
        changeProbability: num(b['changeProbability']),
        computeSeconds: num(b['computeSeconds']),
        worth: num(b['worth']),
        cost: num(b['cost']),
        score: num(b['score']),
        rank: num(b['rank']),
        selected: b['selected'] === true,
        explanation: String(b['explanation'] ?? ''),
      }))
      .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9)),
  };
}

export interface JustificationView {
  priorInvestigationId: number | null;
  priorCause: string;
  cause: string;
  changed: boolean;
  /** A changed cause is justified only when a decisive check moved. */
  justified: boolean;
  changedChecks: { id: string; before: string; after: string }[];
  changedInputs: string[];
  reason: string;
}

/** Why this conclusion differs from (or agrees with) the prior one; null for a first investigation. */
export function justificationOf(
  x: Pick<StrategyInvestigation, 'changeJustification'>,
): JustificationView | null {
  const j = x.changeJustification;
  if (!isObj(j)) return null;
  return {
    priorInvestigationId: num(j['priorInvestigationId']),
    priorCause: String(j['priorCause'] ?? ''),
    cause: String(j['cause'] ?? ''),
    changed: j['changed'] === true,
    justified: j['justified'] === true,
    changedChecks: rows(j['changedChecks']).map((c) => ({
      id: String(c['id'] ?? ''),
      before: String(c['before'] ?? ''),
      after: String(c['after'] ?? ''),
    })),
    changedInputs: strings(j['changedInputs']),
    reason: String(j['reason'] ?? ''),
  };
}

export interface CheckRow {
  id: string;
  question: string;
  outcome: string;
  /**
   * `unit` when the engine sends one: the check's `units` map beside `numbers` (engine 52637aa35, `DiagnosisCheckUnits`), or a
   * `{value, unit}` number; a number with neither has none ("unit not sent").
   */
  numbers: { name: string; value: number | null; unit: string | null }[];
  detail: string;
}

/** SX-4's diagnosis checks the cause rests on (detail only). */
export function checksOf(x: Pick<StrategyInvestigation, 'checks'>): CheckRow[] {
  return rows(x.checks).map((c) => {
    const units = isObj(c['units']) ? c['units'] : {};
    return {
      id: String(c['id'] ?? '—'),
      question: String(c['question'] ?? ''),
      outcome: String(c['outcome'] ?? ''),
      numbers: isObj(c['numbers'])
        ? Object.entries(c['numbers']).map(([name, v]) =>
            isObj(v)
              ? { name, value: num(v['value']), unit: str(v['unit']) ?? str(units[name]) }
              : { name, value: num(v), unit: str(units[name]) },
          )
        : [],
      detail: String(c['detail'] ?? ''),
    };
  });
}

/**
 * A check number in words with its engine unit: a `ratio` reads as a percentage ("66.7 %"), an `id` as "#61", a count unit
 * after the figure ("34 fills"); without a unit the bare figure (the page says "unit not sent").
 */
export function checkNumberText(n: { value: number | null; unit: string | null }): string {
  if (n.value === null || !Number.isFinite(n.value)) return 'unknown';
  switch (n.unit) {
    case null:
      return numberText(n.value);
    case 'ratio':
      return `${numberText(Math.round(n.value * 1000) / 10)} %`;
    case 'id':
      return `#${n.value}`;
    case 'count':
      return numberText(n.value);
    default:
      return `${numberText(n.value)} ${n.unit}`;
  }
}

export function claimsOf(
  x: Pick<StrategyInvestigation, 'claims'>,
): { claim: string; status: string; evidence: string }[] {
  return rows(x.claims).map((c) => ({
    claim: String(c['claim'] ?? ''),
    status: String(c['status'] ?? ''),
    evidence: String(c['evidence'] ?? ''),
  }));
}

export function reopenOf(
  x: Pick<StrategyInvestigation, 'reopenConditions'>,
): { text: string; stopRecordId: number | null; triggerKind: string | null }[] {
  return rows(x.reopenConditions).map((r) => ({
    text: String(r['text'] ?? ''),
    stopRecordId: num(r['stopRecordId']),
    triggerKind: isObj(r['trigger']) ? str(r['trigger']['kind']) : null,
  }));
}

export function dataLimitsOf(x: Pick<StrategyInvestigation, 'dataLimits'>): string[] {
  if (Array.isArray(x.dataLimits))
    return x.dataLimits.map((v) => (typeof v === 'string' ? v : JSON.stringify(v)));
  return [];
}

export interface RecommendationView {
  cause: string;
  nextBudgetKey: string | null;
  citedEvidence: string[];
  confidence: string;
  rationale: string;
}

/** The agent's categorical recommendation (it never triggers an action). */
export function recommendationOf(
  x: Pick<StrategyInvestigation, 'recommendation'>,
): RecommendationView | null {
  const r = x.recommendation;
  if (!isObj(r)) return null;
  return {
    cause: String(r['cause'] ?? ''),
    nextBudgetKey: str(r['nextBudgetKey']),
    citedEvidence: strings(r['citedEvidence']),
    confidence: String(r['confidence'] ?? ''),
    rationale: String(r['rationale'] ?? ''),
  };
}

export interface CritiqueView {
  version: string;
  /** The verdict NAME — the DTO's `recommendationVerdict` (the stored critique may hold the enum as a number). */
  verdict: string;
  objections: { check: string; blocking: boolean; objection: string; evidence: string }[];
  summary: string;
}

/** The Critic's deterministic check of the recommendation; the verdict name comes from the DTO's own field. */
export function critiqueOf(
  x: Pick<StrategyInvestigation, 'critique' | 'recommendationVerdict'>,
): CritiqueView | null {
  const c = x.critique;
  if (!isObj(c)) return null;
  const stored = c['verdict'];
  return {
    version: String(c['version'] ?? ''),
    verdict: typeof stored === 'string' ? stored : String(x.recommendationVerdict || 'None'),
    objections: rows(c['objections']).map((o) => ({
      check: String(o['check'] ?? ''),
      blocking: o['blocking'] === true,
      objection: String(o['objection'] ?? ''),
      evidence: String(o['evidence'] ?? ''),
    })),
    summary: String(c['summary'] ?? ''),
  };
}

// ── references ──

/** Where an effect / timeline ref points in the console; null = no page (or a ref that carries no id). */
export function refRoute(ref: string | null | undefined): (string | number)[] | null {
  if (!ref) return null;
  const m = /^([a-z-]+):(\d+)/.exec(ref);
  if (!m) return null;
  const id = Number(m[2]);
  const INTEL = '/research-studio/intelligence';
  switch (m[1]) {
    case 'investigation':
    case 'wake':
      return [INTEL, 'investigations', id];
    case 'finding':
      return [INTEL, 'findings', id];
    case 'question':
      return [INTEL, 'questions', id];
    case 'design':
      return [INTEL, 'designs', id];
    case 'stop':
      return [INTEL, 'stops', id];
    case 'critic-pass':
      return [INTEL, 'critic-passes', id];
    case 'critic-resolution':
      return [INTEL, 'critic-resolutions', id];
    case 'execution-route':
      return ['/strategy-intelligence/execution/routes'];
    case 'divergence':
      return ['/strategy-intelligence/execution/divergences', id];
    case 'retirement':
      return ['/strategy-intelligence/dossier/retirements', id];
    case 'admission':
      return ['/strategy-intelligence/dossier/admissions', id];
    case 'rehabilitation':
      return ['/strategy-intelligence/dossier/rehabilitations', id];
    case 'cross-investigation':
      return [INVESTIGATION_AREA, id];
    case 'comparison':
      return ['/portfolio-intelligence/comparisons', id];
    case 'regime-decline-flag':
      // SX-6 timeline `regime.decline` (area `market`): the SX-2 decline flag.
      return ['/strategy-intelligence/market/declines', id];
    case 'strategy':
      return ['/strategies', id];
    default:
      return null;
  }
}

// ── the stitched timeline ──

export const TIMELINE_AREAS = [
  'strategy',
  'investigation',
  'research',
  'studio',
  'memory',
  'designer',
  'critic',
  'portfolio',
  'risk',
  'execution',
  'market',
] as const;

export const AREA_TEXT: Record<string, string> = {
  strategy: 'Strategy',
  investigation: 'Investigation',
  research: 'Research',
  studio: 'Studio',
  memory: 'Memory',
  designer: 'Designer',
  critic: 'Critic',
  portfolio: 'Portfolio',
  risk: 'Risk',
  execution: 'Execution',
  market: 'Market',
};

export function areaText(a: string): string {
  return AREA_TEXT[a] ?? words(a);
}

export interface AreaCount {
  area: string;
  count: number;
}

/** Every area in the engine's order with its count (0 shown — an empty area is information, not noise). */
export function areaCounts(byArea: Record<string, number> | null | undefined): AreaCount[] {
  const b = byArea ?? {};
  const known = TIMELINE_AREAS.map((a) => ({
    area: a as string,
    count: typeof b[a] === 'number' ? b[a] : 0,
  }));
  const other = Object.entries(b)
    .filter(([a]) => !(TIMELINE_AREAS as readonly string[]).includes(a))
    .map(([area, count]) => ({ area, count: typeof count === 'number' ? count : 0 }));
  return [...known, ...other];
}

/** The entries of the chosen areas (empty = every area), in the engine's order — never re-sorted. */
export function filterEntries(
  entries: readonly CrossTimelineEntry[],
  areas: readonly string[],
): CrossTimelineEntry[] {
  return areas.length ? entries.filter((e) => areas.includes(e.area)) : [...entries];
}

// ── realtime ──

export const INVESTIGATION_VIEWS = ['investigations', 'investigation', 'timeline'] as const;
export type InvestigationView = (typeof INVESTIGATION_VIEWS)[number];

const SX6_KINDS = new Set([
  'strategy.investigationDiagnosed',
  'strategy.investigationActionsApplied',
  'strategy.investigationActionsWithheld',
  'strategy.investigationCritiqued',
  'strategy.rehabilitationDrafted',
]);

/** The SX-6 history kinds on `smxStrategyActivity` (engine `CrossCapabilityInvestigations` constants). */
export function isInvestigationKind(kind: string | null | undefined): boolean {
  return !!kind && SX6_KINDS.has(kind);
}

/** Every SX-6 push concerns the list, the open investigation and the timelines (a rehabilitation draft: the timeline). */
export function investigationViewsOf(kind: string | null | undefined): InvestigationView[] {
  if (kind === 'strategy.rehabilitationDrafted') return ['timeline'];
  return [...INVESTIGATION_VIEWS];
}

// ── ask (mirrors AskStrategyInvestigationCommandValidator) ──

export interface AskDraft {
  strategyId: string;
  question: string;
  idempotencyKey: string;
}

export function emptyAsk(strategyId = ''): AskDraft {
  return { strategyId, question: '', idempotencyKey: '' };
}

export function askProblems(d: AskDraft): string[] {
  const p: string[] = [];
  if (!/^[1-9]\d*$/.test(d.strategyId.trim()))
    p.push('The strategy id is a positive whole number.');
  const q = d.question.trim();
  if (q.length < MIN_QUESTION) p.push(`The question needs at least ${MIN_QUESTION} characters.`);
  if (q.length > MAX_QUESTION) p.push(`The question is at most ${MAX_QUESTION} characters.`);
  if (d.idempotencyKey.trim().length > MAX_KEY)
    p.push(`The idempotency key is at most ${MAX_KEY} characters.`);
  return p;
}

export function askBody(d: AskDraft): AskInvestigationRequest {
  return {
    strategyId: Number(d.strategyId.trim()),
    question: d.question.trim(),
    idempotencyKey: d.idempotencyKey.trim() || null,
  };
}

/** What kind of answer `POST investigations` gave — each has its own chip (kit §5, §10). */
export type AskOutcomeKind = 'new' | 'stored' | 'approval' | 'hidden' | 'off' | 'busy' | 'refused';

export interface AskOutcome {
  kind: AskOutcomeKind;
  tone: Tone;
  /** Readable words: a bare `Cause: State` engine message is worded with the cause and state texts. */
  text: string;
  /** The engine's own message, verbatim (null when it sent none). */
  engineMessage: string | null;
  investigation: StrategyInvestigation | null;
  /** The engine answered the STORED decision (the same decision-relevant inputs). */
  reused: boolean;
}

/** `-11` is the engine's code for "switched off" AND "invalid": only words that say off read as switched off. */
const OFF_WORDS = /\b(are|is) off\b|switched off|disabled|not enabled/i;

export function isSwitchedOff(
  code: string | null | undefined,
  message: string | null | undefined,
): boolean {
  return code === '-11' && OFF_WORDS.test(message ?? '');
}

/** "ExecutionCostOnly: ActionsApplied" → "Only execution costs changed: Actions applied within authority". */
export function readableAskMessage(m: string): string {
  const x = /^\s*([A-Za-z]+)\s*:\s*([A-Za-z]+)\s*$/.exec(m);
  if (x && CAUSE_TEXT[x[1]] && STATE_TEXT[x[2]]) return `${CAUSE_TEXT[x[1]]}: ${STATE_TEXT[x[2]]}`;
  return m;
}

/**
 * The answer to `POST investigations`: `00` with the investigation (the message names the cause and state, or says the
 * stored decision answers); `-14` an unknown or hidden strategy; `-11` off (switched off by an operator) or invalid;
 * `-202-approval` pending; `-409` a concurrent ask — every refusal in the engine's words.
 */
export function askOutcome(r: ResponseData<StrategyInvestigation> | null | undefined): AskOutcome {
  const m = (r?.message ?? '').trim();
  const engineMessage = m || null;
  const base = { engineMessage, investigation: null, reused: false };
  if (r?.status && r.data) {
    const reused = /already investigated/i.test(m);
    return {
      kind: reused ? 'stored' : 'new',
      tone: reused ? 'info' : 'ok',
      text: m ? readableAskMessage(m) : `${causeText(r.data.cause)}: ${stateText(r.data.state)}`,
      engineMessage,
      investigation: r.data,
      reused,
    };
  }
  if (r?.responseCode === '-202-approval')
    return {
      ...base,
      kind: 'approval',
      tone: 'warn',
      text: m || 'Sent for approval: a second person must approve it.',
    };
  if (r?.responseCode === '-14')
    return {
      ...base,
      kind: 'hidden',
      tone: 'hidden',
      text: `${m || 'Strategy not found'} — the strategy is hidden from you or does not exist.`,
    };
  if (r?.responseCode === '-409')
    return {
      ...base,
      kind: 'busy',
      tone: 'warn',
      text: m || 'Another ask on the same inputs is in progress; read the list again.',
    };
  if (isSwitchedOff(r?.responseCode, m)) return { ...base, kind: 'off', tone: 'neutral', text: m };
  return { ...base, kind: 'refused', tone: 'bad', text: m || 'The engine refused the question.' };
}

/** The outcome chip: New / Stored decision (info) / Sent for approval / Hidden / Switched off / Refused. */
export function askOutcomeState(o: Pick<AskOutcome, 'kind'>): RkState {
  switch (o.kind) {
    case 'new':
      return { tone: 'ok', label: 'New investigation' };
    case 'stored':
      return {
        tone: 'info',
        label: 'Stored decision',
        hint: 'The same decision-relevant inputs were already investigated: the engine returned that decision.',
      };
    case 'approval':
      return { tone: 'warn', label: 'Sent for approval' };
    case 'hidden':
      return { tone: 'hidden', label: 'Hidden or missing' };
    case 'off':
      return { tone: 'neutral', label: 'Switched off' };
    case 'busy':
      return { tone: 'warn', label: 'Another ask in progress' };
    default:
      return { tone: 'bad', label: 'Refused' };
  }
}

// ── kit states (docs/design/research-ui-kit.md §5) ──

export const CAUSE_SHORT: Record<string, string> = {
  NormalVariation: 'Normal variation',
  SignalWeakened: 'Signal weakened',
  ExecutionCostOnly: 'Execution cost only',
  InputCorrected: 'Input corrected',
  BetterOpportunitiesDisplaced: 'Displaced by better opportunities',
  InsufficientEvidence: 'Insufficient evidence',
};

export const STATE_SHORT: Record<string, string> = {
  Diagnosed: 'Diagnosed',
  ActionsApplied: 'Actions applied',
  ActionsWithheld: 'Actions withheld',
  EvidenceIncomplete: 'Evidence incomplete',
  ReportOnly: 'Report only',
};

/** The cause as a chip: short label, the full sentence as its hint. */
export function causeState(c: string | null | undefined): RkState {
  if (!c) return { tone: 'neutral', label: 'Not sent' };
  return {
    tone: CAUSE_TONE[c] ?? 'neutral',
    label: CAUSE_SHORT[c] ?? spaced(c),
    hint: causeText(c),
  };
}

export function stateState(s: string | null | undefined): RkState {
  if (!s) return { tone: 'neutral', label: 'Not sent' };
  return {
    tone: STATE_TONE[s] ?? 'neutral',
    label: STATE_SHORT[s] ?? spaced(s),
    hint: stateText(s),
  };
}

/** The Critic's verdict: Agrees ok, Blocked bad, None neutral "Not assessed". */
export function criticState(v: string | null | undefined): RkState {
  switch (v) {
    case 'Agrees':
      return { tone: 'ok', label: 'Agrees' };
    case 'Blocked':
      return {
        tone: 'bad',
        label: 'Blocked',
        hint: 'A blocking objection: the recommendation is not accepted.',
      };
    case 'None':
    case null:
    case undefined:
    case '':
      return {
        tone: 'neutral',
        label: 'Not assessed',
        hint: 'The Critic has not checked a recommendation.',
      };
    default:
      return { tone: 'neutral', label: spaced(v) };
  }
}

/** A required piece of evidence: present = met (ok), missing = open (warn) — never red: the notice is the warning. */
export function evidenceState(present: boolean): RkState {
  return present
    ? { tone: 'ok', label: 'Present' }
    : {
        tone: 'warn',
        label: 'Missing',
        hint: 'Not every required piece appeared: no downstream action is taken.',
      };
}

/** A diagnosis check outcome: Passed ok, Failed bad, NotApplicable neutral. */
export function checkOutcomeState(o: string | null | undefined): RkState {
  switch (o) {
    case 'Passed':
      return { tone: 'ok', label: 'Passed' };
    case 'Failed':
      return { tone: 'bad', label: 'Failed' };
    case 'NotApplicable':
      return { tone: 'neutral', label: 'Not applicable' };
    default:
      return { tone: 'neutral', label: o ? spaced(o) : 'Not recorded' };
  }
}

/** A claim's status (SX-4 claims): survived / supported ok, refuted bad, untested neutral; others via the kit verdicts. */
export function claimState(s: string | null | undefined): RkState {
  switch (s) {
    case 'Survived':
    case 'Supported':
      return { tone: 'ok', label: spaced(s) };
    case 'Refuted':
    case 'Contradicted':
      return { tone: 'bad', label: spaced(s) };
    case 'Weakened':
      return { tone: 'warn', label: 'Weakened' };
    case 'Untested':
    case 'Unknown':
      return { tone: 'neutral', label: spaced(s) };
    default:
      return { tone: 'neutral', label: s ? spaced(s) : 'Not recorded' };
  }
}

// ── numbers (kit §7: whole counts without decimals, a unit or "unit not sent") ──

const NUMBER_LABEL: Record<string, string> = {
  brierNow: 'Brier now',
  brierAdmission: 'Brier at admission',
  excess: 'Excess',
  fills: 'Fills',
  sessions: 'Sessions',
};

/** "brierAdmission" → "Brier at admission"; "maxDrawdownPct" → "Max drawdown pct". */
export function numberLabel(name: string): string {
  return NUMBER_LABEL[name] ?? spaced(name);
}

/** 34 → "34" (a whole count never prints decimals); 0.2313 → "0.231"; null → "unknown". */
export function numberText(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'unknown';
  if (Number.isInteger(v)) return new Intl.NumberFormat('en-GB').format(v);
  return new Intl.NumberFormat('en-GB', { maximumFractionDigits: 3 }).format(v);
}

/** The budget's unitless figures: 3 dp at most, trailing zeros dropped; null → "not sent". */
export function scoreText(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'not sent';
  return new Intl.NumberFormat('en-GB', { maximumFractionDigits: 4 }).format(v);
}

// ── references, labelled by the area they belong to ──

const REF_KIND: Record<string, string> = {
  investigation: 'RI investigation',
  wake: 'RI investigation (correction wake)',
  finding: 'RI finding',
  question: 'RI question',
  design: 'RI design',
  stop: 'RI-10 stop',
  'critic-pass': 'RI Critic pass',
  'critic-resolution': 'RI Critic resolution',
  'execution-route': 'SX-5 execution route',
  divergence: 'SX-5 divergence',
  retirement: 'SX-4 retirement review',
  admission: 'SX-4 admission',
  rehabilitation: 'SX-4 rehabilitation',
  'cross-investigation': 'Investigation',
  comparison: 'PI comparison',
  strategy: 'Strategy',
};

/**
 * A ref in words that name its area — "investigation:301" is an RI research investigation, not one of these — beside
 * `refRoute`: "RI investigation #301", "SX-5 divergence #61". An unknown kind is the raw ref (shown in mono).
 */
export function refLabel(ref: string | null | undefined): string {
  if (!ref) return '—';
  const m = /^([a-z-]+):(\d+)$/.exec(ref);
  if (!m || !REF_KIND[m[1]]) return ref;
  return `${REF_KIND[m[1]]} #${m[2]}`;
}

/** Whether `refLabel` worded the ref (false → show it raw, in mono). */
export function refKnown(ref: string | null | undefined): boolean {
  return !!ref && refLabel(ref) !== ref;
}

/**
 * The query a ref's link carries: SMX targets that read `?asOf` (subagent link contract; other areas take no as-of), and an
 * SX-5 route opens itself on the routes page by `?id=` (engine `GET routes/{id}`, UX gaps 2026-12-23).
 */
export function refQuery(
  ref: string | null | undefined,
  asOf: string | null,
): Record<string, string> | null {
  const route = ref ? /^execution-route:(\d+)$/.exec(ref) : null;
  if (route) return { id: route[1] };
  if (!asOf || !ref) return null;
  const r = refRoute(ref);
  const first = r ? String(r[0]) : '';
  return first === INVESTIGATION_AREA ||
    first.startsWith('/strategy-intelligence/dossier/strategies')
    ? { asOf }
    : null;
}

// ── as-of in the URL ──

/** An ISO instant (from `?asOf`) → the `datetime-local` value the form shows, read as UTC ("2026-12-15T09:00"). */
export function asOfInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 16);
}

/** A `?asOf` value as a valid ISO instant, or null (a garbled one is ignored, never guessed). */
export function asOfParam(v: string | null | undefined): string | null {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** `{ asOf }` for a link out of an as-of view; empty when reading now. */
export function asOfQuery(asOf: string | null | undefined): Record<string, string> {
  return asOf ? { asOf } : {};
}

// ── derived counts (from what the engine sent; never what it withholds) ──

/** "3 of 4" present of the required evidence; null when the engine sent no evidence document. */
export function evidenceCount(
  x: Pick<StrategyInvestigation, 'evidence'>,
): { present: number; total: number } | null {
  if (!Array.isArray(x.evidence)) return null;
  const e = evidenceOf(x);
  return { present: e.filter((r) => r.present).length, total: e.length };
}

/** The selected next-budget candidate's title (null when nothing is selected or the document is absent). */
export function selectedBudgetTitle(x: Pick<StrategyInvestigation, 'nextBudget'>): string | null {
  const b = nextBudgetOf(x);
  if (!b?.selectedKey) return null;
  const c = b.ranked.find((r) => r.key === b.selectedKey);
  return c?.title || null;
}

/** Action outcomes counted: "1 applied · 1 recorded" (only the outcomes that occur). */
export function actionTally(actions: readonly ActionRow[]): string {
  const counts = new Map<string, number>();
  for (const a of actions) counts.set(a.outcome, (counts.get(a.outcome) ?? 0) + 1);
  return [...counts.entries()].map(([k, n]) => `${n} ${k.replace(/-/g, ' ')}`).join(' · ');
}

/** The read states every SX-6 page shows through `rk-state`. */
export type CiViewStatus =
  'loading' | 'empty' | 'hidden' | 'noPermission' | 'disabled' | 'error' | null;

/** A panel state's `rk-state` status: `-14` = hidden (no Retry), forbidden names smx.read, idle / ready = nothing. */
export function viewStatus(status: string): CiViewStatus {
  switch (status) {
    case 'loading':
    case 'empty':
    case 'disabled':
    case 'error':
      return status;
    case 'notFound':
      return 'hidden';
    case 'forbidden':
      return 'noPermission';
    default:
      return null;
  }
}

/**
 * An SX-6 read as a panel state: `-14` reads "This {what} is hidden from you or does not exist." (the same for both, on
 * purpose), a `-11` that says the capability is off is DISABLED ("Switched off by an operator"), not an error.
 */
export function readState<T>(
  r: ResponseData<T> | null | undefined,
  fallback: string,
  what: string,
  isEmpty?: (d: T) => boolean,
): PanelState<T> {
  if (r && r.status === false && isSwitchedOff(r.responseCode, r.message))
    return { status: 'disabled', data: null, message: r.message };
  const s = envelopeState(r, fallback, isEmpty);
  return s.status === 'notFound' ? { ...s, message: hiddenMessage(what) } : s;
}

/** A thrown read failure as a panel state, worded like `readState`. */
export function readFailure<T>(e: unknown, fallback: string, what: string): PanelState<T> {
  const s = failureState<T>(e, fallback);
  return s.status === 'notFound' ? { ...s, message: hiddenMessage(what) } : s;
}

/**
 * A strategy in words from the engine's own fields (UX gaps 2026-12-23: `strategyName` / `strategySymbol` on every SX-6 read):
 * "strategy EURUSD H1 compression (#1209, EURUSD)"; an older engine or a strategy no longer readable → "strategy #1209".
 */
export function strategyWords(x: {
  strategyId: number;
  strategyName?: string | null;
  strategySymbol?: string | null;
}): string {
  return x.strategyName
    ? `strategy ${x.strategyName} (#${x.strategyId}${x.strategySymbol ? ', ' + x.strategySymbol : ''})`
    : `strategy #${x.strategyId}`;
}
