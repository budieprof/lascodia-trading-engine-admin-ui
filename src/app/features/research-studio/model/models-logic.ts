/**
 * W5 decisions of the Models tab and the run insights (pure; specs drive them directly): the adapter catalogue
 * against the live worker pool, which learner types a study may use, adaptive-search and preprocessing checks that
 * mirror the engine's validators, search-history grouping, reproduction and significance wording.
 */
import type {
  LearnerSpec,
  StudioAdmissionEstimate,
  StudioResourceUsage,
} from '../research-studio.types';
import type {
  AdapterCapability,
  ComparisonSignificance,
  ReproductionDivergence,
  ResearchReproductionReport,
  ResearchSearchProposal,
  ResearchSearchSession,
  WorkerPoolAdapter,
  WorkerPoolCapabilities,
} from '../types/models.types';
import { LIMITS, PREPROCESS_IMPUTE, PREPROCESS_SCALE, isAdaptiveMode } from './study-schema';
import type { PreprocessState, SearchState } from './study-model';

// ── Catalogue vs worker pool ─────────────────────────────────────────────────

/** Where an architecture stands: what the catalogue says AND what the live research worker pool can run. */
export type PoolStatus =
  | 'runnable'
  | 'catalogueOnly'
  | 'poolRefuses'
  | 'unavailable'
  | 'poolUnknown';

export interface AdapterRow {
  adapter: AdapterCapability;
  pool: WorkerPoolAdapter | null;
  status: PoolStatus;
  /** One sentence: why it is (not) runnable. */
  note: string;
}

/** True when the pool's newest report is older than its stale-after window (the pool view may be outdated). */
export function poolIsStale(
  pool: WorkerPoolCapabilities | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!pool || !pool.newestReportUtc) return true;
  const at = Date.parse(pool.newestReportUtc);
  if (!Number.isFinite(at)) return true;
  return nowMs - at > pool.staleAfterSeconds * 1000;
}

export function adapterRows(
  adapters: readonly AdapterCapability[],
  pool: WorkerPoolCapabilities | null | undefined,
): AdapterRow[] {
  return adapters.map((a) => {
    const p = pool?.adapters.find((x) => x.architecture === a.architecture) ?? null;
    if (!a.available)
      return {
        adapter: a,
        pool: p,
        status: 'unavailable',
        note: a.unavailableReason ?? 'Listed by the catalogue as unavailable.',
      };
    if (!pool || pool.liveWorkers === 0)
      return {
        adapter: a,
        pool: p,
        status: 'poolUnknown',
        note: pool
          ? 'No research worker has reported recently: runs wait until one does.'
          : 'The engine did not send the worker pool view.',
      };
    if (!p)
      return {
        adapter: a,
        pool: null,
        status: 'catalogueOnly',
        note: 'No live worker reported this architecture (a worker on an older catalogue?).',
      };
    if (!p.available || p.workersAvailable === 0)
      return {
        adapter: a,
        pool: p,
        status: 'poolRefuses',
        note: p.unavailableReason ?? `0 of ${p.workersReporting} reporting worker(s) can fit it.`,
      };
    return {
      adapter: a,
      pool: p,
      status: 'runnable',
      note: `${p.workersAvailable} of ${p.workersReporting} live worker(s) can fit it.`,
    };
  });
}

export const POOL_STATUS_LABEL: Record<PoolStatus, string> = {
  runnable: 'Runnable',
  catalogueOnly: 'Not reported by the pool',
  poolRefuses: 'Pool cannot run it',
  unavailable: 'Unavailable',
  poolUnknown: 'Pool unknown',
};

/** Filters rows by task type (`''` = every task) and origin (`''` = both). */
export function filterAdapterRows(
  rows: readonly AdapterRow[],
  task: string,
  origin: string,
): AdapterRow[] {
  return rows.filter(
    (r) =>
      (!task || r.adapter.taskTypes.includes(task)) && (!origin || r.adapter.origin === origin),
  );
}

/**
 * The learner types the editors offer for a study's task: the capabilities' `learners` (only AVAILABLE adapters),
 * narrowed to those whose adapter declares the task (a learner the engine would refuse for the task is not offered).
 */
export function learnersForTask(
  learners: readonly LearnerSpec[],
  adapters: readonly AdapterCapability[] | null | undefined,
  task: string | null,
): LearnerSpec[] {
  if (!task || !adapters?.length) return [...learners];
  return learners.filter((l) => {
    const a = adapters.find((x) => x.architecture === l.type);
    return !a || a.taskTypes.includes(task);
  });
}

/**
 * The learner types the Study tab's pickers offer (W11): with the adapter catalogue, only adapters that are AVAILABLE
 * and serve the study's task; without a catalogue (older engine, capabilities not loaded) every spec given.
 */
export function learnerTypeOptions(
  specs: readonly LearnerSpec[],
  adapters: readonly AdapterCapability[] | null | undefined,
  task: string | null,
): LearnerSpec[] {
  if (!adapters?.length) return [...specs];
  return specs.filter((l) => {
    const a = adapters.find((x) => x.architecture === l.type);
    return !!a && a.available && (!task || a.taskTypes.includes(task));
  });
}

/**
 * Why a learner already in the document is not offered for the study's task (shown beside it; the document is never
 * changed for it), or null when it is fine or unknown to the catalogue's absence.
 */
export function learnerTaskWarning(
  type: string,
  adapters: readonly AdapterCapability[] | null | undefined,
  task: string | null,
): string | null {
  if (!adapters?.length || !type) return null;
  const a = adapters.find((x) => x.architecture === type);
  if (!a) return `${type} is not in the engine's adapter catalogue: the engine will refuse it.`;
  if (!a.available)
    return `${type} is unavailable on this engine${a.unavailableReason ? `: ${a.unavailableReason}` : ''}.`;
  if (task && !a.taskTypes.includes(task))
    return `${type} does not serve ${task} targets (it serves ${a.taskTypes.join(', ') || 'no task'}): the engine will refuse it — choose another type.`;
  return null;
}

/** The study's task type: declared `target.taskType`, else implied by the target type (engine `StudyTaskTypes.Of`). */
export function studyTaskType(doc: Readonly<Record<string, unknown>> | null): string {
  const t = (doc?.['target'] ?? {}) as Record<string, unknown>;
  if (typeof t['taskType'] === 'string' && t['taskType']) return t['taskType'];
  const type = typeof t['type'] === 'string' ? t['type'] : '';
  if (/ForwardReturnValue$/.test(type)) return 'regression';
  if (type === 'crossSectionalRank') return 'ranking';
  return 'binary';
}

// ── Adaptive search and preprocessing (mirrors AdaptiveSearch.Validate / StudyPreprocessing.Validate) ──

export function searchProblems(s: SearchState): string[] {
  const out: string[] = [];
  const adaptive = isAdaptiveMode(s.mode);
  const maxValues = adaptive ? LIMITS.adaptiveSearchValues : LIMITS.searchValues;
  if (!Object.keys(s.space).length)
    out.push('A search needs at least one parameter with candidate values.');
  for (const [k, v] of Object.entries(s.space)) {
    if (v.length === 0 || v.length > maxValues)
      out.push(`'${k}' needs 1–${maxValues} candidate values.`);
    if (new Set(v).size !== v.length) out.push(`'${k}' lists a value twice.`);
  }
  if (adaptive) {
    if (
      s.budget == null ||
      s.budget < LIMITS.adaptiveSearchBudgetMin ||
      s.budget > LIMITS.adaptiveSearchBudget
    )
      out.push(
        `An adaptive search needs a budget of ${LIMITS.adaptiveSearchBudgetMin}–${LIMITS.adaptiveSearchBudget} proposals per fold.`,
      );
    if (s.innerFolds != null && (s.innerFolds < 1 || s.innerFolds > LIMITS.searchInnerFolds))
      out.push(`Inner folds must be 1–${LIMITS.searchInnerFolds}.`);
    if (s.seeds != null && (s.seeds < 1 || s.seeds > LIMITS.searchSeeds))
      out.push(`Seeds must be 1–${LIMITS.searchSeeds}.`);
    if (s.eta != null && (s.mode !== 'halving' || s.eta < LIMITS.etaMin || s.eta > LIMITS.etaMax))
      out.push(`Eta (${LIMITS.etaMin}–${LIMITS.etaMax}) applies to halving only.`);
    if (
      s.patience != null &&
      (s.mode !== 'tpe' || s.patience < 1 || s.patience > LIMITS.adaptiveSearchBudget)
    )
      out.push(`Patience (1–${LIMITS.adaptiveSearchBudget}) applies to tpe only.`);
    if (s.minImprovement != null && (s.minImprovement < 0 || s.minImprovement > 1))
      out.push('Minimum improvement must be 0–1.');
  } else {
    if (s.budget != null && (s.budget < 1 || s.budget > LIMITS.searchBudget))
      out.push(`The budget is a whole number of variants, 1–${LIMITS.searchBudget}.`);
    if (s.mode === 'random' && s.budget == null) out.push('A random search needs a budget.');
  }
  return out;
}

/**
 * Moves a search to another mode keeping what still applies: the space; the budget clamped into the new mode's range;
 * adaptive extras only for adaptive modes (eta only for halving, patience only for tpe).
 */
export function searchWithMode(s: SearchState, mode: SearchState['mode']): SearchState {
  const adaptive = isAdaptiveMode(mode);
  let budget = s.budget;
  if (adaptive) {
    if (budget == null) budget = 16;
    budget = Math.min(
      LIMITS.adaptiveSearchBudget,
      Math.max(LIMITS.adaptiveSearchBudgetMin, budget),
    );
  } else if (budget != null) {
    budget = Math.min(LIMITS.searchBudget, Math.max(1, budget));
  } else if (mode === 'random') {
    budget = Math.min(LIMITS.searchBudget, 8);
  }
  const next: SearchState = { mode, budget, space: { ...s.space } };
  if (adaptive) {
    next.innerFolds = s.innerFolds ?? null;
    next.seeds = s.seeds ?? null;
    next.minImprovement = s.minImprovement ?? null;
    next.eta = mode === 'halving' ? (s.eta ?? null) : null;
    next.patience = mode === 'tpe' ? (s.patience ?? null) : null;
  }
  return next;
}

/** Variants a search contributes to the candidate count (adaptive = ONE candidate). */
export function searchCandidates(s: SearchState | null): number {
  if (!s) return 1;
  if (isAdaptiveMode(s.mode)) return 1;
  const grid = Object.values(s.space).reduce((n, v) => n * Math.max(1, v.length), 1);
  return s.mode === 'random' ? Math.min(s.budget ?? grid, grid) : grid;
}

export function preprocessProblems(p: PreprocessState): string[] {
  const out: string[] = [];
  if (p.impute != null && !(PREPROCESS_IMPUTE as readonly string[]).includes(p.impute))
    out.push('Impute must be none, mean or median.');
  if (p.scale != null && !(PREPROCESS_SCALE as readonly string[]).includes(p.scale))
    out.push('Scale must be none, standard or robust.');
  if (p.winsorize != null && !(p.winsorize > 0 && p.winsorize < 0.5))
    out.push('Winsorize must be in (0, 0.5).');
  if (
    p.selectTopK != null &&
    (!Number.isInteger(p.selectTopK) || p.selectTopK < 1 || p.selectTopK > LIMITS.selectTopK)
  )
    out.push(`Select top K must be 1–${LIMITS.selectTopK}.`);
  return out;
}

export function preprocessSummary(p: PreprocessState | null): string {
  if (!p) return 'none';
  const parts: string[] = [];
  if (p.impute && p.impute !== 'none') parts.push(`impute ${p.impute}`);
  if (p.winsorize != null) parts.push(`winsorize ${p.winsorize}`);
  if (p.scale && p.scale !== 'none') parts.push(`scale ${p.scale}`);
  if (p.selectTopK != null) parts.push(`top ${p.selectTopK} features`);
  return parts.length ? parts.join(', ') : 'none';
}

export function stackingProblems(e: {
  method: string | null;
  innerFolds: number | null;
  missingMember: string | null;
  weights: number[] | null;
}): string[] {
  const out: string[] = [];
  const method = e.method ?? 'fixed';
  if (method !== 'fixed' && method !== 'stacking') out.push('Method must be fixed or stacking.');
  if (e.missingMember != null && e.missingMember !== 'exclude' && e.missingMember !== 'fail')
    out.push('Missing member must be exclude or fail.');
  if (method !== 'stacking' && e.innerFolds != null)
    out.push('Inner folds apply to stacking only.');
  if (method === 'stacking') {
    if (e.weights) out.push('A stacking ensemble learns its weights: omit weights.');
    if (
      e.innerFolds != null &&
      (e.innerFolds < LIMITS.stackingInnerFoldsMin || e.innerFolds > LIMITS.stackingInnerFoldsMax)
    )
      out.push(
        `Inner folds must be ${LIMITS.stackingInnerFoldsMin}–${LIMITS.stackingInnerFoldsMax}.`,
      );
  }
  return out;
}

export function robustnessProblems(
  key: 'costStressPips' | 'entryDelays',
  values: readonly number[],
): string | null {
  if (key === 'costStressPips') {
    if (values.length === 0 || values.length > LIMITS.costStressValues)
      return `1–${LIMITS.costStressValues} extra-pip values.`;
    if (values.some((v) => !Number.isFinite(v) || v < 0 || v > LIMITS.costStressMaxPips))
      return `Extra pips are 0–${LIMITS.costStressMaxPips}.`;
    return null;
  }
  if (values.length === 0 || values.length > LIMITS.entryDelays)
    return `1–${LIMITS.entryDelays} delays.`;
  if (values.some((v) => !Number.isInteger(v) || v < 1 || v > LIMITS.entryDelayMax))
    return `Delays are whole bars, 1–${LIMITS.entryDelayMax}.`;
  return null;
}

// ── Search history ───────────────────────────────────────────────────────────

export interface FoldProposals {
  fold: number;
  proposals: ResearchSearchProposal[];
  failed: number;
  winner: ResearchSearchProposal | null;
}

/** Proposals per outer fold in sequence order, failed ones kept and counted. */
export function proposalsByFold(session: ResearchSearchSession): FoldProposals[] {
  const map = new Map<number, ResearchSearchProposal[]>();
  for (const p of session.history) {
    const list = map.get(p.fold) ?? [];
    list.push(p);
    map.set(p.fold, list);
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([fold, list]) => {
      const proposals = [...list].sort((a, b) => a.sequence - b.sequence || a.rung - b.rung);
      return {
        fold,
        proposals,
        failed: proposals.filter((p) => p.status.toLowerCase() === 'failed').length,
        winner: proposals.find((p) => p.isWinner) ?? null,
      };
    });
}

/** `{"l2":0.1,"bags":10}` → `l2 0.1, bags 10` (the raw text when it is not an object). */
export function paramsText(json: string | null | undefined): string {
  if (!json) return '—';
  try {
    const v = JSON.parse(json) as unknown;
    if (v && typeof v === 'object' && !Array.isArray(v))
      return Object.entries(v as Record<string, unknown>)
        .map(([k, x]) => `${k} ${typeof x === 'number' ? x : JSON.stringify(x)}`)
        .join(', ');
    return JSON.stringify(v);
  } catch {
    return json;
  }
}

// ── Reproduction ─────────────────────────────────────────────────────────────

export type ReproductionState = 'matched' | 'diverged' | 'pending';

export function reproductionState(r: ResearchReproductionReport): ReproductionState {
  const s = (r.report?.status ?? r.status ?? '').toLowerCase();
  if (s === 'matched') return 'matched';
  if (s === 'diverged') return 'diverged';
  return 'pending';
}

/** The first divergence as one sentence (stage first; then where; then what). */
export function divergenceSentence(d: ReproductionDivergence): string {
  const where = [
    d.trialKey ? `trial ${d.trialKey}` : null,
    d.fold != null ? `fold ${d.fold}` : null,
    d.symbol,
    d.decisionTimeUtc
      ? `decision ${d.decisionTimeUtc.replace('T', ' ').replace(/:00(\.000)?Z$/, 'Z')}`
      : null,
  ].filter(Boolean);
  return `First divergence at the ${d.stage} stage${where.length ? ` (${where.join(', ')})` : ''}: expected ${d.expected}, got ${d.actual}.`;
}

/** The engine's comparison order (runtime → dataset → trials → folds → predictions → decisions → metrics). */
export const REPRODUCTION_STAGES = [
  'runtime',
  'dataset',
  'trials',
  'folds',
  'predictions',
  'decisions',
  'metrics',
] as const;

/** Index of the divergence stage in the comparison order (-1 = not one of the known stages). */
export function divergenceStageIndex(stage: string | null | undefined): number {
  if (!stage) return -1;
  const s = stage.toLowerCase();
  return REPRODUCTION_STAGES.findIndex((x) => s.startsWith(x.replace(/s$/, '')));
}

/** A fresh idempotency key for one deliberate reproduce click. */
export function newReproduceKey(runId: number, rand: () => number = Math.random): string {
  return `reproduce-${runId}-${Date.now().toString(36)}-${Math.floor(rand() * 1e9).toString(36)}`;
}

// ── Significance ─────────────────────────────────────────────────────────────

export function comparisonVerdict(c: ComparisonSignificance): string {
  const d = c.pooledDelta;
  if (d == null) return 'not estimable';
  // Paired Brier delta is candidate − control: negative = the candidate is better (W7 `comparisonVerdict`).
  const better = d < 0;
  if (c.significantAfterAdjustment)
    return better
      ? 'candidate better (significant after Holm)'
      : 'candidate worse (significant after Holm)';
  return 'no difference after adjusting for the comparison family';
}

/** Formats a probability-like number; `—` for null. */
export function num(v: number | null | undefined, digits = 3): string {
  return v == null || !Number.isFinite(v) ? '—' : v.toFixed(digits);
}

export function pctText(v: number | null | undefined, digits = 1): string {
  return v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(digits)}%`;
}

// ── W10/W11c run admission, resource use, state and attempts ────────────────────────────────────────────────────

/** One labelled value of the admission / resource tables. */
export interface ResourceRow {
  label: string;
  value: string;
}

function secondsText(s: number | null | undefined): string {
  if (s == null || !Number.isFinite(s)) return '—';
  if (s < 90) return `${s.toFixed(s < 10 ? 1 : 0)} s`;
  if (s < 5400) return `${(s / 60).toFixed(1)} min`;
  return `${(s / 3600).toFixed(2)} h`;
}

function mbText(mb: number | null | undefined): string {
  if (mb == null || !Number.isFinite(mb)) return '—';
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(0)} MB`;
}

/** The admission estimate stored at submission (`StudioAdmissionEstimate`), as table rows. */
export function admissionRows(a: StudioAdmissionEstimate | null | undefined): ResourceRow[] {
  if (!a) return [];
  return [
    { label: 'Estimated time', value: secondsText(a.estimatedSeconds) },
    { label: 'Estimated memory', value: mbText(a.estimatedMemoryMb) },
    {
      label: 'Outer fits',
      value: `${a.outerFits} (${a.candidates} candidate(s) × ${a.folds} fold(s))`,
    },
    { label: 'Bars to read', value: a.estimatedBars.toLocaleString('en-GB') },
    { label: 'Feature columns', value: String(a.featureColumns) },
    {
      label: 'Basis',
      value:
        a.secondsPerFitObserved != null
          ? `${a.basis} — ${a.secondsPerFitObserved.toFixed(2)} s per fit over ${a.samplesObserved} past run(s)`
          : a.basis,
    },
    { label: 'Queued ahead at submission', value: String(a.queuedAhead) },
    { label: 'Estimated at', value: a.estimatedAtUtc },
  ];
}

/** What a finished run actually used (`StudioResourceUsage`), as table rows. */
export function resourceRows(u: StudioResourceUsage | null | undefined): ResourceRow[] {
  if (!u) return [];
  return [
    { label: 'Outcome', value: `${u.outcome} (attempt ${u.attempt})` },
    { label: 'Queue wait', value: secondsText(u.queueWaitSeconds) },
    { label: 'Wall time', value: secondsText(u.wallSeconds) },
    { label: 'CPU time', value: secondsText(u.cpuSeconds) },
    { label: 'Peak memory', value: mbText(u.peakWorkingSetMb) },
    { label: 'Allocated', value: mbText(u.allocatedMb) },
    { label: 'Fits', value: `${u.fitsExecuted} executed, ${u.fitsReused} reused` },
    {
      label: 'Actual ÷ estimate',
      value: u.actualOverEstimate != null ? `${u.actualOverEstimate.toFixed(2)}×` : '—',
    },
    {
      label: 'Compute slot',
      value: `${u.slot} of ${u.slotLimit} (${u.runningTrainingAtClaim} platform training run(s) at claim)`,
    },
    { label: 'Worker', value: u.worker },
    {
      label: 'Cancellation',
      value:
        u.cancellationMilliseconds != null
          ? `${u.cancellationMilliseconds.toFixed(0)} ms to stop`
          : '—',
    },
    { label: 'Trace id', value: u.traceId },
    { label: 'Finished at', value: u.finishedAtUtc },
  ];
}

/** One sentence comparing the estimate with what was used. */
export function estimateVerdict(
  a: StudioAdmissionEstimate | null | undefined,
  u: StudioResourceUsage | null | undefined,
  state?: string | null,
): string {
  if (!u && state === 'expired')
    return 'The run expired: no attempt finished, so no resource use is recorded (lost attempts record none).';
  if (!a && !u)
    return 'This run records no admission estimate or resource use (it predates W10 admission).';
  if (!u) return 'Estimated at submission; resource use is recorded when the run finishes.';
  if (u.actualOverEstimate == null) return 'Resource use recorded; no estimate to compare with.';
  const r = u.actualOverEstimate;
  if (r > 2)
    return `Took ${r.toFixed(1)}× its estimate: future estimates for this organisation will rise.`;
  if (r < 0.5)
    return `Took ${r.toFixed(2)}× its estimate (much faster: reused fits or a conservative prior).`;
  return `Took ${r.toFixed(2)}× its estimate.`;
}

/**
 * Which attempt the resource figures belong to (W11a: `resourceUsage` is the FINAL attempt's; a lost attempt records no
 * use, its wall time appears only in `allAttemptsWallSeconds`). Null when the run had a single attempt and nothing was lost.
 */
export function attemptUsageNote(
  s:
    | {
        attemptCount?: number;
        attemptsLost?: number;
        allAttemptsWallSeconds?: number | null;
        usageAttempt?: number | null;
      }
    | null
    | undefined,
): string | null {
  if (!s) return null;
  const count = s.attemptCount ?? 0;
  const lost = s.attemptsLost ?? 0;
  if (count <= 1 && lost === 0) return null;
  const parts = [
    s.usageAttempt != null
      ? `Resource use is attempt ${s.usageAttempt}'s (the one that finished the run).`
      : 'No attempt finished the run, so no resource use is recorded.',
    `${count} attempt(s), ${lost} lost (lease lost or expired; lost attempts record no resource use).`,
  ];
  if (s.allAttemptsWallSeconds != null)
    parts.push(`Wall time across every attempt: ${s.allAttemptsWallSeconds.toFixed(1)} s.`);
  return parts.join(' ');
}
