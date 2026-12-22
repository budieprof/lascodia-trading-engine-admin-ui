/**
 * SX-6 cross-capability investigation — pure (specs drive them). The engine decides everything (the cause is SX-4's
 * retirement situation; the evidence each cause REQUIRES; the actions within authority; the Director's next budget; the
 * Critic's deterministic check); the console reads the stored documents defensively and words them. Hidden research is
 * never reconstructed: a withheld record reads "hidden from you or does not exist", a withheld timeline item is counted
 * apart, and a null link is shown as missing.
 */
import type { ResponseData } from '@core/api/api.types';

import type {
  AskInvestigationRequest,
  CrossTimelineEntry,
  StrategyInvestigation,
} from '../types/investigation.types';

type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';

export const INVESTIGATION_AREA = '/strategy-intelligence/investigations';
export const ASK_CONFIRM_WORD = 'INVESTIGATE';
export const MIN_QUESTION = 10;
export const MAX_QUESTION = 2000;
export const MAX_KEY = 100;

export const HIDDEN_OR_MISSING = 'Hidden from you or does not exist.';

/** A not-found panel's message, worded for withheld records (`-14` covers hidden research too). */
export function hiddenMessage(what: string): string {
  return `This ${what} is hidden from you or does not exist.`;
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
  InsufficientEvidence: 'muted',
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
  ReportOnly: 'muted',
};

export const VERDICT_TONE: Record<string, Tone> = { None: 'muted', Agrees: 'ok', Blocked: 'bad' };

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
  planned: ['planned', 'info'],
  applied: ['applied', 'ok'],
  'already-applied': ['already applied (the same effect, once)', 'ok'],
  withheld: ['withheld — no authority', 'warn'],
  recorded: ['recorded (no effect)', 'muted'],
  proposed: ['proposed only (report mode)', 'muted'],
  'not-taken': ['not taken (evidence incomplete)', 'warn'],
};

/** The downstream actions with their outcome: SMX proposes, never applies an order, a size or a lifecycle change. */
export function actionsOf(x: Pick<StrategyInvestigation, 'actions'>): ActionRow[] {
  return rows(x.actions).map((a) => {
    const outcome = String(a['outcome'] ?? 'planned');
    const [outcomeText, tone] = OUTCOME[outcome] ?? [words(outcome), 'muted' as Tone];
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
  numbers: { name: string; value: number | null }[];
  detail: string;
}

/** SX-4's diagnosis checks the cause rests on (detail only). */
export function checksOf(x: Pick<StrategyInvestigation, 'checks'>): CheckRow[] {
  return rows(x.checks).map((c) => ({
    id: String(c['id'] ?? '—'),
    question: String(c['question'] ?? ''),
    outcome: String(c['outcome'] ?? ''),
    numbers: isObj(c['numbers'])
      ? Object.entries(c['numbers']).map(([name, v]) => ({ name, value: num(v) }))
      : [],
    detail: String(c['detail'] ?? ''),
  }));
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
): { text: string; stopRecordId: number | null }[] {
  return rows(x.reopenConditions).map((r) => ({
    text: String(r['text'] ?? ''),
    stopRecordId: num(r['stopRecordId']),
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

export interface AskOutcome {
  tone: 'ok' | 'warn' | 'bad';
  text: string;
  investigation: StrategyInvestigation | null;
  /** The engine answered the STORED decision (the same decision-relevant inputs). */
  reused: boolean;
}

/**
 * The answer to `POST investigations`: `00` with the investigation (the message names the cause and state, or says the
 * stored decision answers); `-14` an unknown or hidden strategy; `-11` off / invalid; `-202-approval` pending; `-409` a
 * concurrent ask — every refusal in the engine's words.
 */
export function askOutcome(r: ResponseData<StrategyInvestigation> | null | undefined): AskOutcome {
  const m = (r?.message ?? '').trim();
  if (r?.status && r.data) {
    const reused = /already investigated/i.test(m);
    return {
      tone: reused ? 'warn' : 'ok',
      text: m || `${r.data.cause}: ${r.data.state}`,
      investigation: r.data,
      reused,
    };
  }
  if (r?.responseCode === '-202-approval')
    return {
      tone: 'warn',
      text: m || 'Sent for approval: a second person must approve it.',
      investigation: null,
      reused: false,
    };
  if (r?.responseCode === '-14')
    return {
      tone: 'bad',
      text: `${m || 'Strategy not found'} — the strategy is hidden from you or does not exist.`,
      investigation: null,
      reused: false,
    };
  if (r?.responseCode === '-409')
    return {
      tone: 'warn',
      text: m || 'Another ask on the same inputs is in progress; read the list again.',
      investigation: null,
      reused: false,
    };
  return {
    tone: 'bad',
    text: m || 'The engine refused the question.',
    investigation: null,
    reused: false,
  };
}
