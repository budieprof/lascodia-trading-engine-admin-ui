/**
 * Decisions of the Alpha Research Laboratory pages (engine plan §5.4, §5.8, §5.9, §5.12). Pure: specs drive it.
 *
 * Read states (`LabState`): the Studio's panel vocabulary (`model/panel-state.ts`: loading / empty / error / forbidden /
 * notFound = `-14` / disabled = HTTP 503 `-503`) plus UNAVAILABLE — a plain 404 with no envelope means this engine build
 * does not serve `alpha-lab/*` yet (the state production is in until LW-F ships), which the pages re-probe and which is
 * never worded like a missing record. MODULE OFF is separate again: the routes are served, `GET settings` answers, and the
 * effective master switch is off (everything ships off) — stored records stay readable.
 */
import { HttpErrorResponse } from '@angular/common/http';

import type { ResponseData } from '@core/api/api.types';
import {
  envelopeState,
  failureState,
  reasonProblem,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { rkWithHidden, type RkState } from '@shared/components/research-kit';

import {
  LAB_SWITCHES,
  type LabCurveNull,
  type LabInvestigationSummary,
  type LabLinkState,
  type LabOutcome,
  type LabSettings,
  type LabSwitch,
  type LabTrial,
  type UpdateLabSettings,
} from '../types/lab.types';

// ── read states ──

export type LabState<T> = PanelState<T> | { status: 'unavailable'; data: null; message: string };

export const NOT_SERVED_MESSAGE =
  'This engine does not serve the Alpha Research Laboratory yet. The page checks again every minute and shows the laboratory on its own once it does — nothing to do.';

/** True for a 404 without the engine's envelope: the route does not exist in this engine build. */
export function routeNotServed(err: unknown): boolean {
  if (!(err instanceof HttpErrorResponse) || err.status !== 404) return false;
  const body = err.error as unknown;
  if (body === null || body === undefined || typeof body !== 'object') return true;
  const b = body as { responseCode?: unknown; status?: unknown };
  return typeof b.responseCode !== 'string' && typeof b.status !== 'boolean';
}

/** A thrown failure as a lab state (route not served = UNAVAILABLE; `-14` reads hidden-or-missing for `what`). */
export function labFailure<T>(err: unknown, what: string, fallback: string): LabState<T> {
  if (routeNotServed(err))
    return { status: 'unavailable', data: null, message: NOT_SERVED_MESSAGE };
  return rkWithHidden(failureState<T>(err, fallback), what);
}

/** An envelope as a lab state: the envelope decides, not the transport (HTTP 200 with `status:false` is a refusal). */
export function labEnvelope<T>(
  res: ResponseData<T> | null | undefined,
  what: string,
  fallback: string,
  isEmpty?: (d: T) => boolean,
): LabState<T> {
  return rkWithHidden(envelopeState<T>(res, fallback, isEmpty), what);
}

/** The panel state to give `rk-state` (unavailable is rendered by the caller with its own words). */
export function asPanel<T>(s: LabState<T>): PanelState<T> {
  return s.status === 'unavailable' ? { status: 'idle', data: null, message: null } : s;
}

// ── module state ──

export type ModuleKind = 'loading' | 'unavailable' | 'unknown' | 'off' | 'paused' | 'on';

export interface ModuleState {
  kind: ModuleKind;
  /** Which capability switches are effectively off while the module is on. */
  capabilitiesOff: LabSwitch[];
  message: string | null;
}

export const SWITCH_LABELS: Record<LabSwitch, string> = {
  enabled: 'Laboratory (master switch)',
  attributionEnabled: 'Failure attribution',
  syntheticLabEnabled: 'Synthetic calibration sets',
  calibrationEnabled: 'Calibration runs',
  investigationsEnabled: 'Investigations',
  autoAttributeOnNoSurvivor: 'Attribute no-survivor campaigns automatically',
};

export const SWITCH_HINTS: Record<LabSwitch, string> = {
  enabled:
    'Off: no laboratory route, tool or runner evaluates anything. Stored records stay readable.',
  attributionEnabled: 'The attribution routes, tools and runner.',
  syntheticLabEnabled: 'Generating synthetic calibration sets.',
  calibrationEnabled: 'Running calibrations of the evaluation protocols.',
  investigationsEnabled: 'Commissioning investigations and classifying their outcomes.',
  autoAttributeOnNoSurvivor:
    'When a campaign ends with no survivor, attribute its best rejected finalist inside the mandate.',
};

export function moduleState(settings: LabState<LabSettings>): ModuleState {
  const s = settings;
  if (s.status === 'loading' || s.status === 'idle')
    return { kind: 'loading', capabilitiesOff: [], message: null };
  if (s.status === 'unavailable')
    return { kind: 'unavailable', capabilitiesOff: [], message: s.message };
  if (s.status !== 'ready' || !s.data)
    return { kind: 'unknown', capabilitiesOff: [], message: s.message };
  const d = s.data;
  if (d.platformEnabled === false) return { kind: 'off', capabilitiesOff: [], message: null };
  // Effective = platform AND organisation AND not paused: a pause also turns the effective master off, so it is read
  // first — otherwise a paused laboratory would read "switched off".
  if (d.paused && d.organisation.enabled === true)
    return { kind: 'paused', capabilitiesOff: [], message: null };
  if (d.effective.enabled !== true) return { kind: 'off', capabilitiesOff: [], message: null };
  if (d.paused) return { kind: 'paused', capabilitiesOff: [], message: null };
  return {
    kind: 'on',
    capabilitiesOff: LAB_SWITCHES.filter(
      (k) => k !== 'enabled' && k !== 'autoAttributeOnNoSurvivor' && d.effective[k] === false,
    ),
    message: null,
  };
}

/** Where a switch's effective value comes from, in words. */
export function switchSource(s: LabSettings, k: LabSwitch): string {
  if (s.effective[k] === true) return 'on';
  if (s.platformEnabled === false) return 'off on the platform (master)';
  if (s.platform[k] === false) return 'off on the platform';
  if (s.organisation[k] === false) return 'off for this organisation';
  if (k !== 'enabled' && s.effective.enabled === false) return 'off (the laboratory is off)';
  if (s.paused) return 'held by the organisation pause';
  return s.effective[k] === null ? 'not sent' : 'off';
}

// ── settings writes (lab.admin) ──

export interface SettingsDraft {
  switches: Record<LabSwitch, boolean>;
  paused: boolean;
}

export function draftOf(s: LabSettings): SettingsDraft {
  return {
    switches: Object.fromEntries(
      LAB_SWITCHES.map((k) => [k, s.organisation[k] === true]),
    ) as Record<LabSwitch, boolean>,
    paused: s.paused,
  };
}

/** The `PUT settings` body: ONLY the changed switches, the reason, and the version read when the engine sent one. */
export function settingsChange(
  s: LabSettings,
  d: SettingsDraft,
  reason: string,
): UpdateLabSettings | null {
  const body: UpdateLabSettings = { reason: reason.trim() };
  let changed = false;
  for (const k of LAB_SWITCHES) {
    if ((s.organisation[k] === true) !== d.switches[k]) {
      body[k] = d.switches[k];
      changed = true;
    }
  }
  if (s.paused !== d.paused) {
    body.paused = d.paused;
    changed = true;
  }
  if (!changed) return null;
  if (s.version !== null) body.expectedVersion = s.version;
  return body;
}

/** What a switch would EFFECTIVELY be after the draft is saved (the platform and the master still decide). */
export function projectedEffective(
  s: LabSettings,
  d: SettingsDraft,
  k: LabSwitch,
): { on: boolean; why: string } {
  if (s.platformEnabled === false)
    return { on: false, why: 'stays off: off on the platform (master)' };
  if (s.platform[k] === false) return { on: false, why: 'stays off: off on the platform' };
  if (!d.switches[k]) return { on: false, why: 'off' };
  if (k !== 'enabled' && !d.switches.enabled)
    return { on: false, why: 'stays off: the laboratory is off' };
  if (d.paused) return { on: false, why: 'held by the organisation pause' };
  return { on: true, why: 'on' };
}

/** Lines saying what the change does ("Failure attribution: on → off"). */
export function settingsDiff(s: LabSettings, d: SettingsDraft): string[] {
  const out: string[] = [];
  const w = (b: boolean) => (b ? 'on' : 'off');
  for (const k of LAB_SWITCHES)
    if ((s.organisation[k] === true) !== d.switches[k])
      out.push(`${SWITCH_LABELS[k]}: ${w(s.organisation[k] === true)} → ${w(d.switches[k])}`);
  if (s.paused !== d.paused)
    out.push(
      d.paused
        ? 'Pause the laboratory for this organisation: no investigation starts and no new evaluation begins'
        : 'Lift the organisation pause',
    );
  return out;
}

export const CHANGE_WORD = 'CHANGE';
export const CANCEL_WORD = 'CANCEL';
export const PAUSE_WORD = 'PAUSE';
export const RESUME_WORD = 'RESUME';
/** The engine's limit (AlphaLab UpdateSettings / Cancel validators: at most 500), aligned 2026-12-25. */
export const LAB_REASON = { min: 5, max: 500 } as const;

export function labReasonProblem(reason: string | null | undefined): string | null {
  return reasonProblem(reason, LAB_REASON.min, LAB_REASON.max);
}

// ── writes: answered envelope → what to say ──

export type WriteOutcome =
  | { kind: 'done' }
  | { kind: 'pending'; text: string }
  | { kind: 'conflict'; text: string }
  | { kind: 'off'; text: string }
  | { kind: 'refused'; text: string };

/** An answered write (HTTP 200): the envelope decides. `-202-approval` and `-409` are never failures. */
export function writeOutcome(r: ResponseData<unknown> | null | undefined): WriteOutcome {
  if (r && r.status !== false && r.data !== false) return { kind: 'done' };
  const code = r?.responseCode ?? null;
  const msg = (r?.message ?? '').trim();
  if (code === '-202-approval') return { kind: 'pending', text: 'Sent for approval.' };
  if (code === '-409')
    return {
      kind: 'conflict',
      text: 'It changed since you read it; the record was read again. Look again before retrying.',
    };
  if (code === '-503')
    return { kind: 'off', text: msg || 'This laboratory capability is switched off.' };
  return { kind: 'refused', text: msg || 'The engine refused the change.' };
}

// ── investigations: states and labels ──

export const KIND_LABELS: Record<string, string> = {
  FailureAttribution: 'Failure attribution',
  Calibration: 'Calibration',
  SyntheticRecovery: 'Synthetic recovery',
};

export const TRIGGER_LABELS: Record<string, string> = {
  Manual: 'Opened by a person',
  Agent: 'Opened by an agent',
  NoSurvivor: 'A campaign ended with no survivor',
  Schedule: 'Scheduled',
};

export function kindLabel(k: string | null | undefined): string {
  return k ? (KIND_LABELS[k] ?? k) : 'not sent';
}

export function statusState(s: string | null | undefined): RkState {
  switch (s) {
    case 'Queued':
      return { tone: 'info', label: 'Queued', hint: 'Admitted; waits for a laboratory slot.' };
    case 'Running':
      return { tone: 'info', label: 'Running', hint: 'Evaluating inside its mandate.' };
    case 'Completed':
      return { tone: 'ok', label: 'Completed', hint: 'Ended with a classified decision.' };
    case 'Interrupted':
      return {
        tone: 'warn',
        label: 'Interrupted',
        hint: 'Stopped for an operational reason — not a scientific result.',
      };
    case 'Cancelled':
      return { tone: 'neutral', label: 'Cancelled', hint: 'Stopped; no new evaluation starts.' };
    case 'Refused':
      return {
        tone: 'bad',
        label: 'Refused',
        hint: 'Refused before any trial (a duplicate question, a protected window, missing data…).',
      };
    default:
      return { tone: 'neutral', label: s || 'not sent' };
  }
}

export const OUTCOME_LABELS: Record<LabOutcome, string> = {
  NoUsefulEffect: 'No useful effect',
  Unresolved: 'Unresolved',
  PredictiveButUneconomic: 'Predictive but uneconomic',
  WorthStrategyExperiment: 'Worth a strategy experiment',
};

/** The four outcomes (plan §5.4): the rule that decides each, from facts — never a label anyone chose. */
export const OUTCOME_RULES: Record<LabOutcome, { rule: string; stop: string }> = {
  NoUsefulEffect: {
    rule: 'The idealised value’s 95% interval upper bound is below the minimum useful gain registered in the design record.',
    stop: 'A precise negative; reopens on new data or a corrected mechanism.',
  },
  Unresolved: {
    rule: 'Too few independent episodes, missing data, a budget stop, a refusal, or an interval spanning the minimum gain.',
    stop: 'Insufficient evidence or an operational interruption; the missing evidence is named.',
  },
  PredictiveButUneconomic: {
    rule: 'The idealised interval is above the minimum gain and the realistic one is below it.',
    stop: 'A failed adoption rule; reopens on a feasible execution alternative.',
  },
  WorthStrategyExperiment: {
    rule: 'The realistic interval’s lower bound is above the minimum gain on development folds.',
    stop: 'No stop: it recommends a bounded strategy discovery campaign under the same mandate. Any discovery claim still has to pass discovery’s own admission gates.',
  },
};

export function outcomeState(
  o: LabOutcome | null,
  raw: string | null = null,
  status: string | null = null,
): RkState {
  switch (o) {
    case 'WorthStrategyExperiment':
      return {
        tone: 'ok',
        label: OUTCOME_LABELS[o],
        hint: 'Recommends a bounded discovery campaign — not a discovery claim.',
      };
    case 'PredictiveButUneconomic':
      return { tone: 'info', label: OUTCOME_LABELS[o], hint: 'A result: costs eat the effect.' };
    case 'NoUsefulEffect':
      return { tone: 'info', label: OUTCOME_LABELS[o], hint: 'A precise negative — a result.' };
    case 'Unresolved':
      return { tone: 'warn', label: OUTCOME_LABELS[o], hint: 'Not enough evidence to decide.' };
    default:
      if (raw) return { tone: 'neutral', label: spaced(raw) };
      // Terminal without an outcome: never "yet" — a refused / cancelled / interrupted investigation will never have one.
      if (status === 'Refused')
        return {
          tone: 'neutral',
          label: 'No outcome (refused)',
          hint: 'Refused before any trial: nothing was recorded and no outcome will follow.',
        };
      if (status === 'Cancelled')
        return {
          tone: 'neutral',
          label: 'No outcome (cancelled)',
          hint: 'Stopped before a decision.',
        };
      if (status === 'Interrupted')
        return {
          tone: 'neutral',
          label: 'No outcome (interrupted)',
          hint: 'Stopped for an operational reason — not a scientific result.',
        };
      return {
        tone: 'neutral',
        label: 'No outcome yet',
        hint: 'Decided when the investigation ends.',
      };
  }
}

/** Why a terminal investigation without a decision has no counter-evidence or reopening condition (null while it can still decide). */
export function noDecisionReason(status: string | null | undefined): string | null {
  if (status === 'Refused') return 'None — refused before any trial.';
  if (status === 'Cancelled') return 'None — cancelled before a decision.';
  if (status === 'Interrupted') return 'None — interrupted before a decision.';
  return null;
}

/** "PreciseNegative" → "Precise negative"; "CostSurvival" → "Cost survival" (a raw enum is never shown as such). */
export function spaced(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_]/g, ' ')
    .trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1).toLowerCase() : name;
}

/** The console route of an engine reference key (`question:41`, `finding:77`, `stop:3`, …); null when it has no page. */
export function refRoute(ref: string): (string | number)[] | null {
  const m = /^([a-z-]+):(\d+)$/.exec(ref.trim());
  if (!m) return null;
  const id = Number(m[2]);
  switch (m[1]) {
    case 'question':
      return ['/research-studio/intelligence/questions', id];
    case 'finding':
      return ['/research-studio/intelligence/findings', id];
    case 'stop':
      return ['/research-studio/intelligence/stops', id];
    case 'design':
      return ['/research-studio/builder', id];
    case 'campaign':
      return ['/research-studio/campaigns', id];
    case 'strategy':
      return ['/strategies', id];
    default:
      return null;
  }
}

/** A reference key in words ("question:41" → "Question #41"). */
export function refText(ref: string): string {
  const m = /^([a-z-]+):(\d+)$/.exec(ref.trim());
  return m ? `${spaced(m[1])} #${m[2]}` : ref;
}

/** An investigation's subject in words and, where it has a page, its route (plan §4 SubjectKind). */
export function subjectLink(
  kind: string | null,
  id: number | null,
): { label: string; route: (string | number)[] | null } | null {
  if (!kind) return null;
  const labels: Record<string, string> = {
    CalibrationRun: 'Calibration run',
    Attempt: 'Discovery attempt',
    Campaign: 'Campaign',
    Design: 'Rule design',
    Strategy: 'Strategy',
  };
  const label = `${labels[kind] ?? spaced(kind)}${id ? ' #' + id : ''}`;
  if (!id) return { label, route: null };
  const route: Record<string, (string | number)[]> = {
    CalibrationRun: ['/research-studio/lab/calibrations', id],
    Campaign: ['/research-studio/campaigns', id],
    Design: ['/research-studio/builder', id],
    Strategy: ['/strategies', id],
  };
  return { label, route: route[kind] ?? null };
}

/** Cancel is offered only for work that can still start evaluations, and only to lab.investigate holders. */
export function cancelBlock(
  status: string,
  canInvestigate: boolean,
  module: ModuleKind,
): string | null {
  if (module === 'unavailable') return 'The engine does not serve the laboratory yet.';
  if (status !== 'Queued' && status !== 'Running')
    return `It is ${status.toLowerCase()}: nothing left to stop.`;
  if (!canInvestigate) return 'Cancelling needs the permission lab.investigate.';
  return null;
}

/** Rows that change on their own (worth a quiet re-read while the page is visible). */
export function isLive(status: string | null | undefined): boolean {
  return status === 'Queued' || status === 'Running';
}

export function anyLive(rows: readonly { status: string }[]): boolean {
  return rows.some((r) => isLive(r.status));
}

/** "hidden from you", "none", or the link text. */
export function linkText(state: LabLinkState | 'unknown', linked: string): string {
  if (state === 'withheld') return 'hidden from you';
  if (state === 'none') return 'none';
  if (state === 'unknown') return 'not sent';
  return linked;
}

/**
 * The mandate's remaining budget, in the engine's state (LW-F `BudgetState`): Available (the figures), Exhausted (a budget is
 * spent — said first, figures after), MandateInactive (not Active or expired), Unknown (the mandate cannot be read); no state =
 * "not sent". Never 0 by default, and an exhausted mandate never reads as available.
 */
export function budgetText(r: LabInvestigationSummary): string {
  const parts: string[] = [];
  if (r.remainingTrials !== null) parts.push(`${r.remainingTrials.toLocaleString('en-GB')} trials`);
  if (r.remainingComputeSeconds !== null) parts.push(computeText(r.remainingComputeSeconds));
  const figures = parts.join(' · ');
  switch (r.budgetState) {
    case 'Available':
      return figures || 'available';
    case 'Exhausted':
      return figures ? `exhausted · ${figures} left` : 'exhausted';
    case 'MandateInactive':
      return 'mandate inactive (not active or expired)';
    case 'Unknown':
      return 'unknown (the mandate cannot be read)';
    default:
      return 'not sent';
  }
}

/** The budget's tone: exhausted / inactive need a look; available is fine; unknown is neutral. */
export function budgetState(r: LabInvestigationSummary): RkState {
  switch (r.budgetState) {
    case 'Available':
      return { tone: 'ok', label: 'Available' };
    case 'Exhausted':
      return { tone: 'warn', label: 'Exhausted' };
    case 'MandateInactive':
      return { tone: 'warn', label: 'Mandate inactive' };
    case 'Unknown':
      return { tone: 'neutral', label: 'Unknown' };
    default:
      return { tone: 'neutral', label: 'not sent' };
  }
}

/** The closest prior result from the fresh-question check (LW-F `ClosestPriorState`: None | Fresh | Duplicate). */
export function priorText(p: LabInvestigationSummary['closestPrior']): string {
  switch (p.state) {
    case 'Fresh':
      return p.summary
        ? `Fresh question — ${p.summary}`
        : 'Fresh question — no precedent decides it';
    case 'Duplicate':
      return p.summary ? `Duplicate — ${p.summary}` : 'Duplicate of an earlier result';
    case 'None':
      return 'no check recorded';
    default:
      return 'not sent';
  }
}

/** Compute seconds as "42 s", "3 min 20 s", "2 h 05 min"; null = "not recorded". */
export function computeText(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return 'not recorded';
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
  return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min`;
}

export function countText(n: number | null | undefined, noun: string): string {
  if (n === null || n === undefined) return 'not recorded';
  return `${n.toLocaleString('en-GB')} ${noun}${n === 1 ? '' : 's'}`;
}

// ── list filters (kept in the URL) ──

export interface LabListFilter {
  kind: string;
  outcome: string;
  status: string;
  page: number;
}

export function filterOf(q: { get(name: string): string | null }): LabListFilter {
  const page = Number(q.get('page'));
  return {
    kind: q.get('kind') ?? '',
    outcome: q.get('outcome') ?? '',
    status: q.get('status') ?? '',
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

export function filterQuery(f: LabListFilter): Record<string, string | null> {
  return {
    kind: f.kind || null,
    outcome: f.outcome || null,
    status: f.status || null,
    page: f.page > 1 ? String(f.page) : null,
  };
}

// ── trials ──

/** The exposure ledger state of a trial (§5.1, §5.12 "captured / awaiting backfill"). */
export function ledgerState(t: LabTrial): RkState {
  switch ((t.ledgerState ?? '').toLowerCase()) {
    case 'captured':
    case 'recorded':
      return { tone: 'ok', label: 'Captured', hint: 'The exposure intent is on the ledger.' };
    case 'awaitingbackfill':
    case 'pending':
      return {
        tone: 'warn',
        label: 'Awaiting backfill',
        hint: 'Recorded as a LabTrial while capture was off; the ledger rebuild adds it when capture turns on.',
      };
    case '':
      return { tone: 'neutral', label: 'not sent' };
    default:
      return { tone: 'neutral', label: t.ledgerState ?? 'not sent' };
  }
}

export const TRIAL_KIND_LABELS: Record<string, string> = {
  AttributionCoalition: 'Attribution coalition',
  CalibrationEvaluation: 'Calibration evaluation',
  SyntheticRun: 'Synthetic run',
};

// ── attribution ──

export const STAGE_LABELS: Record<string, string> = {
  None: 'Nothing was lost',
  Expressibility: 'Expressibility',
  CostSurvival: 'Cost survival',
  Validation: 'Validation',
  SearchProposal: 'Search proposal',
  CampaignLoss: 'Campaign loss',
};

export const STAGE_HINTS: Record<string, string> = {
  None: 'The rule survived the replay (and, where the records say, validation and the campaign).',
  Expressibility:
    'The rule cannot express the effect, or does not earn even under idealised execution.',
  CostSurvival:
    'It earns under idealised execution and loses under realistic execution: execution ate the effect.',
  Validation: 'It earns after costs and fails a validation check.',
  SearchProposal: 'It passes alone and the normal campaign never proposed an equivalent rule.',
  CampaignLoss: 'It passes alone, the campaign proposed an equivalent, and the campaign lost it.',
};

export function stageState(stage: string): RkState {
  const label = STAGE_LABELS[stage] ?? stage;
  const hint = STAGE_HINTS[stage];
  return { tone: stage === 'None' ? 'ok' : 'warn', label, ...(hint ? { hint } : {}) };
}

/** |efficiency error| within the tolerance (D-AL5: 1e-9 R per opportunity), or the engine's own verdict. */
export function efficiencyState(
  error: number | null,
  tolerance: number | null,
  within: boolean | null,
): RkState {
  const tol = tolerance ?? 1e-9;
  const ok = within ?? (error === null ? null : Math.abs(error) <= tol);
  if (ok === null) return { tone: 'neutral', label: 'not recorded' };
  return ok
    ? {
        tone: 'ok',
        label: 'Shares sum to the total',
        hint: `|Σ shares − total| ≤ ${tol} R per opportunity.`,
      }
    : {
        tone: 'bad',
        label: 'Shares do not sum to the total',
        hint: `Above the ${tol} R tolerance.`,
      };
}

/** A decimal R value: up to 4 places, a true minus, an explicit sign on changes. */
export function rText(v: number | null | undefined, sign = false): string {
  if (v === null || v === undefined) return 'not recorded';
  const s = Math.abs(v).toLocaleString('en-GB', {
    maximumFractionDigits: 4,
    minimumFractionDigits: 2,
  });
  const neg = v < 0 && Number(s) !== 0;
  return `${neg ? '−' : sign && v > 0 ? '+' : ''}${s} R`;
}

/** An R value at a fixed 3 decimal places (one precision in a table), a true minus, an explicit sign on changes. */
export function r3(v: number | null | undefined, sign = false): string {
  if (v === null || v === undefined) return 'not recorded';
  const s = Math.abs(v).toFixed(3);
  const neg = v < 0 && Number(s) !== 0;
  return `${neg ? '−' : sign && v > 0 ? '+' : ''}${s} R`;
}

/** "1 active investigation" / "3 active investigations". */
export function plural(n: number | null | undefined, one: string, many = `${one}s`): string {
  if (n === null || n === undefined) return `not sent`;
  return `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
}

/** Shares, most negative (largest loss) first — the order a person investigates a loss. */
export function sharesByLoss<T extends { value: number | null; player: string }>(
  shares: readonly T[],
): T[] {
  return [...shares].sort(
    (a, b) => (a.value ?? 0) - (b.value ?? 0) || a.player.localeCompare(b.player),
  );
}

/** The bits of a coalition mask as the players present (indexed by the catalogue's id order). */
export function maskPlayers(mask: number, players: readonly string[]): string[] {
  const sorted = [...players].sort();
  return sorted.filter((_, i) => (mask & (1 << i)) !== 0);
}

// ── calibration ──

/** The Wilson score interval's upper end at 95 % (z = 1.96) for `positive` of `n`; null without a denominator. */
export function wilsonUpper(positive: number | null, n: number | null): number | null {
  if (positive === null || n === null || n <= 0) return null;
  const z = 1.96;
  const p = positive / n;
  const z2 = z * z;
  const centre = p + z2 / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return Math.min(1, (centre + margin) / (1 + z2 / n));
}

/**
 * A null point against the false-admission bar, worded so it never claims more than its null cases can show. The chip
 * names the observed count AND the Wilson 95 % upper bound ("0 of 20 · ≤ 16 % at 95 %"). Its tone follows the UPPER bound:
 * ok only when even the bound is under the bar; warn "too few nulls to tell" when the point rate is under the bar but the
 * bound is not (20 nulls cannot place a rate under 5 %); bad when the point rate itself is above the bar. The engine's exit
 * (AL-1.calibration-null) judges the POINT rate on at least 20 nulls — the hint says so. Without a bar (not sent) the chip
 * states the numbers in a neutral tone, never a guessed bar.
 */
export function nullPointState(p: LabCurveNull, bar: number | null, minNulls = 20): RkState {
  const r = p.admitted;
  if (r.n === null || r.n === 0) return { tone: 'neutral', label: 'not measured' };
  const upper = r.high ?? wilsonUpper(r.positive, r.n);
  const words = `${r.positive ?? 'unknown'} of ${r.n} admitted`;
  const bound = upper === null ? '' : ` · ≤ ${pct(upper)} at 95 %`;
  const engine =
    p.withinBar === null
      ? ''
      : p.withinBar
        ? ' The engine’s point-rate check: within the bar.'
        : ' The engine’s point-rate check: above the bar.';
  if (bar === null)
    return {
      tone: 'neutral',
      label: `${words}${bound}`,
      hint: `The false-admission bar was not sent.${engine}`,
    };
  const point = r.rate ?? (r.positive !== null ? r.positive / r.n : null);
  if (point !== null && point > bar)
    return {
      tone: 'bad',
      label: `${words}${bound} · above ${pct(bar)}`,
      hint: `The observed rate is above the ${pct(bar)} bar.${engine}`,
    };
  if (upper !== null && upper <= bar)
    return {
      tone: 'ok',
      label: `${words}${bound} · under ${pct(bar)}`,
      hint: `Even the 95 % upper bound is under the ${pct(bar)} bar.${engine}`,
    };
  const needed = nullsToBound(bar);
  return {
    tone: 'warn',
    label: `${words}${bound} · too few nulls to tell`,
    hint:
      `${r.n} null cases bound the rate only to ${upper === null ? 'an unknown level' : pct(upper)} at 95 %, so they cannot show it is under ${pct(bar)}` +
      (needed ? ` (about ${needed} nulls with no admission would).` : '.') +
      (r.n < minNulls ? ` Fewer than the ${minNulls} null cases the exit asks for.` : '') +
      engine,
  };
}

/** The fewest null cases with zero admissions whose Wilson 95 % upper bound falls under `bar` (null when out of range). */
export function nullsToBound(bar: number): number | null {
  if (!(bar > 0 && bar < 1)) return null;
  for (let n = 1; n <= 100000; n++) {
    const u = wilsonUpper(0, n);
    if (u !== null && u <= bar) return n;
  }
  return null;
}

/**
 * The smallest signal strength each protocol recovers in at least `target` of cases, per (episodes × k) — the comparison a
 * researcher reads a calibration for. Strengths not measured are skipped; "not reached" when no strength gets there.
 */
export function minimumRecovered(
  cells: readonly {
    strengthPips: number | null;
    episodes: number | null;
    variants: number | null;
    recovered: { rate: number | null };
  }[],
  episodes: readonly number[],
  variants: readonly number[],
  target = 0.8,
): { episodes: number; variants: number; strength: number | null }[] {
  const out: { episodes: number; variants: number; strength: number | null }[] = [];
  for (const e of episodes)
    for (const k of variants) {
      const hits = cells
        .filter(
          (c) =>
            c.episodes === e &&
            c.variants === k &&
            c.strengthPips !== null &&
            c.recovered.rate !== null &&
            c.recovered.rate >= target,
        )
        .map((c) => c.strengthPips as number);
      out.push({ episodes: e, variants: k, strength: hits.length ? Math.min(...hits) : null });
    }
  return out;
}

/** A rate as a percentage; null = "—" (a zero denominator is never 0 %). */
export function pct(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined) return '—';
  return `${(v * 100).toFixed(digits)} %`;
}

// ── realtime (plan §5.11, LW-F `AlphaLabRealtime`): `alphaLabActivity` is a TICKLE — pages re-read what they show ──

/** The SignalR method (REALTIME_EVENTS). */
export const LAB_ACTIVITY_METHOD = 'alphaLabActivity';

/** `alphaLabActivity` payload: ids and counts only. */
export interface LabActivity {
  tenantId?: number;
  dedupeKey?: string | null;
  eventId?: string | number | null;
  kind?: string;
  subjectType?:
    'lab-investigation' | 'lab-attribution' | 'lab-calibration' | 'lab-settings' | string;
  subjectId?: number | null;
  summary?: string | null;
  atUtc?: string | null;
}

export type LabView =
  'settings' | 'investigations' | 'investigation' | 'trials' | 'attribution' | 'calibration';

export const LAB_VIEWS: readonly LabView[] = [
  'settings',
  'investigations',
  'investigation',
  'trials',
  'attribution',
  'calibration',
];

export interface LabTickle {
  /** push = the hub; poll = the hub is down; reconnect = catch every view up after the hub came back. */
  cause: 'push' | 'poll' | 'reconnect';
  kind?: string;
  subjectType?: string;
  subjectId?: number | null;
  views: readonly LabView[];
}

export function isLabKind(kind: string | undefined | null): boolean {
  return typeof kind === 'string' && kind.startsWith('lab.');
}

/** Which views a `lab.*` kind concerns. An unknown `lab.` kind re-reads every view. */
export function labViewsOf(kind: string | undefined): readonly LabView[] {
  if (!kind) return LAB_VIEWS;
  if (kind === 'lab.settings.changed') return ['settings', 'investigations'];
  if (kind === 'lab.calibration.progress') return ['calibration'];
  if (kind === 'lab.calibration.completed')
    return ['calibration', 'investigations', 'investigation'];
  if (kind === 'lab.attribution.completed')
    return ['attribution', 'investigations', 'investigation', 'trials'];
  if (kind.startsWith('lab.investigation.')) return ['investigations', 'investigation', 'trials'];
  return LAB_VIEWS;
}

/** The key a redelivery shares with its first delivery (`dedupeKey`; else the event id). Null = cannot tell: never dropped. */
export function activityKey(e: LabActivity): string | null {
  if (e.dedupeKey) return `d:${e.dedupeKey}`;
  if (e.eventId !== null && e.eventId !== undefined && e.eventId !== '') return `e:${e.eventId}`;
  return null;
}

/**
 * Whether a tickle concerns the record a page shows: a push about another record of the SAME type is not ours; a push about
 * another type (an attribution finishing, for its investigation's page), a poll and a reconnect are.
 */
export function concerns(t: LabTickle, subjectType: string, id: number | null): boolean {
  if (t.cause !== 'push' || t.subjectType !== subjectType) return true;
  return t.subjectId === null || t.subjectId === undefined || id === null || t.subjectId === id;
}
