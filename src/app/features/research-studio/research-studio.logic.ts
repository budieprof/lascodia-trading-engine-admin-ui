import type { EChartsOption } from 'echarts';

import type { ScriptDiagnostic } from '@core/api/scripting.types';

import type {
  CalibrationBin,
  ComparisonResult,
  EventHorizonResult,
  EventStudyResult,
  NotebookStatus,
  ReleaseScoreStats,
  ReleaseStatus,
  ReleaseTarget,
  ReplayResult,
  ReleaseGateRequirement,
  ReleaseTransitionGate,
  ResearchRelease,
  ResearchStudyTrial,
  StudyDiagnostic,
  StudyPreview,
} from './research-studio.types';
import { engineUtcMs, rText } from './model/studio-format';

/** Engine study diagnostics on the Pine program, as the Pine editor draws them (1-based spans). */
export function pineDiagnostics(diags: readonly StudyDiagnostic[]): ScriptDiagnostic[] {
  return diags
    .filter((d) => d.path === 'features.pine' && d.line != null)
    .map((d) => {
      const line = d.line ?? 1;
      const column = d.column ?? 1;
      return {
        code: d.code,
        severity: d.severity === 'Error' ? 'error' : d.severity === 'Warning' ? 'warning' : 'info',
        message: d.message,
        line,
        column,
        endLine: line,
        endColumn: column + 1,
      } satisfies ScriptDiagnostic;
    });
}

/** Diagnostics that belong to the study document (everything not located in the Pine program). */
export function documentDiagnostics(diags: readonly StudyDiagnostic[]): StudyDiagnostic[] {
  return diags.filter((d) => d.path !== 'features.pine' || d.line == null);
}

export function errorCount(diags: readonly StudyDiagnostic[]): number {
  return diags.filter((d) => d.severity === 'Error').length;
}

/** "1 error", "2 errors", "1 candidate configuration" — never "(s)". `many` defaults to `one + 's'`. */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * ONE reading of the engine's validation, for the header status AND the Checks panel (review 2026-12-16: the header
 * counted every error — the feature program's too — while Checks listed only the document's and said "valid", so the
 * two disagreed). Errors and warnings are counted apart (a warning never blocks a freeze); `where` names the part
 * that holds the errors.
 */
export interface CheckSummary {
  errors: number;
  programErrors: number;
  documentErrors: number;
  warnings: number;
  /** Header wording: "valid", "valid · 1 warning", "1 error in the feature program", … */
  text: string;
}

export function checkSummary(diags: readonly StudyDiagnostic[]): CheckSummary {
  const program = pineDiagnostics(diags).filter((d) => d.severity === 'error').length;
  const document = documentDiagnostics(diags).filter((d) => d.severity === 'Error').length;
  const warnings = diags.filter((d) => d.severity === 'Warning').length;
  const errors = program + document;
  const warn = warnings ? ` · ${plural(warnings, 'warning')}` : '';
  let text: string;
  if (!errors) text = `valid${warn}`;
  else if (!document) text = `${plural(program, 'error')} in the feature program${warn}`;
  else if (!program) text = `${plural(document, 'error')} in the study document${warn}`;
  else
    text = `${plural(errors, 'error')} (${program} in the feature program, ${document} in the study document)${warn}`;
  return { errors, programErrors: program, documentErrors: document, warnings, text };
}

/** A fresh idempotency key per deliberate submission (a retry of the same click reuses it). */
export function newIdempotencyKey(
  now: Date = new Date(),
  rand: () => number = Math.random,
): string {
  return `rs-${now.getTime().toString(36)}-${Math.floor(rand() * 1e9).toString(36)}`;
}

export function fmt(v: number | null | undefined, digits = 4): string {
  return v == null || !Number.isFinite(v) ? '—' : v.toFixed(digits);
}

export function pct(v: number | null | undefined, digits = 1): string {
  return v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(digits)}%`;
}

export function signed(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;
}

export type Verdict = 'better' | 'worse' | 'inconclusive' | 'unavailable';

/**
 * Reads a paired Brier comparison (candidate − control; negative = candidate better). The verdict
 * is "better"/"worse" only when the whole block-bootstrap interval sits on one side of zero.
 */
export function comparisonVerdict(c: ComparisonResult): { verdict: Verdict; text: string } {
  const d = c.brierDelta;
  if (d.pooledDelta == null) return { verdict: 'unavailable', text: 'No common test rows.' };
  const folds = `${d.foldsImproved} of ${d.folds} folds improved`;
  if (d.ciLow == null || d.ciHigh == null)
    return { verdict: 'inconclusive', text: `${folds}; too few rows for an interval.` };
  const ci = `95% CI [${signed(d.ciLow, 5)}, ${signed(d.ciHigh, 5)}]`;
  if (d.ciHigh < 0)
    return {
      verdict: 'better',
      text: `${c.candidateSet} improves Brier by ${fmt(-d.pooledDelta, 5)} (${ci}); ${folds}.`,
    };
  if (d.ciLow > 0)
    return {
      verdict: 'worse',
      text: `${c.candidateSet} worsens Brier by ${fmt(d.pooledDelta, 5)} (${ci}); ${folds}.`,
    };
  return { verdict: 'inconclusive', text: `No reliable difference: ${ci}; ${folds}.` };
}

/** Plain-language decomposition of a filter's effect (possibilities doc §5). */
export function replaySentences(r: ReplayResult): string[] {
  return [
    `Model filter: ${r.model.trades} trades, ${rText(r.model.netR)} net (${rText(r.model.netRPerTrade, 3)} per trade).`,
    `Against taking every opportunity (${r.takeAll.trades} trades, ${rText(r.takeAll.netR)}): ${rText(r.gainVsTakeAll)}.`,
    `Against random thinning at the same acceptance rate (mean ${rText(r.randomMatched.meanNetR)}, 90% range ${rText(r.randomMatched.p05NetR)} … ${rText(r.randomMatched.p95NetR)}): ${rText(r.gainVsRandomMean)}. ${pct(r.randomMatched.shareAtLeastModel, 0)} of random draws did at least as well.`,
    `Against staying idle: ${rText(r.gainVsIdle)}.`,
  ];
}

/** Price + selected feature series on a time axis (two grids: price on top, features below). */
export function previewChartOptions(p: StudyPreview, features: readonly string[]): EChartsOption {
  const price = p.times.map((t, i) => [t, p.close[i]]);
  const series: NonNullable<EChartsOption['series']> = [
    {
      name: 'close',
      type: 'line',
      data: price,
      showSymbol: false,
      xAxisIndex: 0,
      yAxisIndex: 0,
      lineStyle: { width: 1 },
    },
  ];
  for (const f of features) {
    const values = p.features[f] ?? [];
    series.push({
      name: f,
      type: 'line',
      data: p.times.map((t, i) => [t, values[i] ?? null]),
      showSymbol: false,
      connectNulls: false,
      xAxisIndex: 1,
      yAxisIndex: 1,
      lineStyle: { width: 1 },
    });
  }
  return {
    // Time axes in UTC, like every time in the studio (ECharts formats in the browser's zone otherwise).
    useUTC: true,
    animation: false,
    tooltip: { trigger: 'axis' },
    legend: { top: 0 },
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    grid: [
      { left: 60, right: 20, top: 30, height: '45%' },
      { left: 60, right: 20, top: '62%', height: '30%' },
    ],
    xAxis: [
      { type: 'time', gridIndex: 0, axisLabel: { show: false } },
      { type: 'time', gridIndex: 1 },
    ],
    yAxis: [
      { type: 'value', gridIndex: 0, scale: true },
      { type: 'value', gridIndex: 1, scale: true },
    ],
    dataZoom: [
      { type: 'inside', xAxisIndex: [0, 1] },
      { type: 'slider', xAxisIndex: [0, 1], height: 16, bottom: 0 },
    ],
    series,
  };
}

/** Reliability diagram: mean predicted vs observed rate per bin, with the diagonal. */
export function calibrationChartOptions(
  bins: readonly CalibrationBin[],
  name: string,
): EChartsOption {
  const points = bins
    .filter((b) => b.n > 0 && b.meanPredicted != null && b.observedRate != null)
    .map((b) => [b.meanPredicted as number, b.observedRate as number, b.n]);
  return {
    animation: false,
    tooltip: {
      trigger: 'item',
      formatter: (x: unknown) => {
        const v = (x as { value: number[] }).value;
        return `predicted ${pct(v[0])}<br/>observed ${pct(v[1])}<br/>n = ${v[2]}`;
      },
    },
    // The y-axis title sits on the left middle (it was clipped at the top-left corner as a plain `name`).
    grid: { left: 56, right: 20, top: 16, bottom: 44 },
    xAxis: {
      type: 'value',
      min: 0,
      max: 1,
      name: 'predicted probability (0–1)',
      nameLocation: 'middle',
      nameGap: 25,
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 1,
      name: 'observed rate (0–1)',
      nameLocation: 'middle',
      nameGap: 36,
    },
    series: [
      {
        type: 'line',
        data: [
          [0, 0],
          [1, 1],
        ],
        showSymbol: false,
        lineStyle: { type: 'dashed', width: 1 },
        silent: true,
      },
      {
        name,
        type: 'scatter',
        data: points,
        symbolSize: (v: number[]) => Math.max(6, Math.min(24, Math.sqrt(v[2]))),
      },
    ],
  };
}

/** Outcome counts in a stable order for display. */
export const OUTCOME_ORDER = [
  'Profit',
  'Stop',
  'StopGap',
  'Timeout',
  'Censored',
  'NoAtr',
  'NoEntryBar',
] as const;

export function outcomeRows(
  outcomes: Record<string, number> | null | undefined,
): { outcome: string; count: number }[] {
  if (!outcomes) return [];
  const known = OUTCOME_ORDER.filter((o) => outcomes[o] != null).map((o) => ({
    outcome: o,
    count: outcomes[o],
  }));
  const other = Object.keys(outcomes)
    .filter((k) => !(OUTCOME_ORDER as readonly string[]).includes(k))
    .map((k) => ({ outcome: k, count: outcomes[k] }));
  return [...known, ...other];
}

/** Terminal states stop polling. */
export function isTerminal(status: string | null | undefined): boolean {
  return status === 'Completed' || status === 'Failed' || status === 'Cancelled';
}

// ── Releases (S7) ──────────────────────────────────────────────────────────

/** A release action the console offers: a transition target, or the rollback. */
export type ReleaseAction = ReleaseTarget | 'Rollback';

const WITHDRAWABLE: readonly ReleaseStatus[] = [
  'Building',
  'Validated',
  'Shadow',
  'Paper',
  'Released',
];

/**
 * The actions a release in `status` may take — mirrors the engine's transition table
 * (`TransitionResearchReleaseCommandHandler`): Validated → Shadow → Paper → Released; Withdrawn from
 * Building/Validated/Shadow/Paper/Released; rollback only from Released. Evidence gates are the engine's.
 */
export function releaseActions(status: ReleaseStatus | string): ReleaseAction[] {
  const out: ReleaseAction[] = [];
  if (status === 'Validated') out.push('Shadow');
  if (status === 'Shadow') out.push('Paper');
  if (status === 'Paper') out.push('Released');
  if (status === 'Released') out.push('Rollback');
  if ((WITHDRAWABLE as readonly string[]).includes(status)) out.push('Withdrawn');
  return out;
}

/**
 * The engine's stated minimums for the next step of a release. The DTO carries them only inside its own sentence
 * (`ResearchReleaseDto.NextStepRequirements`, from `ResearchStudioOptions.ReleaseMinShadowDecisions` /
 * `ReleaseMinCoverage` / `ReleaseMinPaperDays`), so they are read from it; null fields when the sentence does not
 * state them (then the console decides nothing and the engine's own check stands).
 */
export interface ReleaseMinimums {
  shadowDecisions: number | null;
  coverage: number | null;
  paperDays: number | null;
}

function percentOf(text: string): number | null {
  const m = /≥\s*(\d+(?:[.,]\d+)?)\s*%/.exec(text);
  return m ? Number(m[1].replace(',', '.')) / 100 : null;
}

export function releaseMinimums(r: Pick<ResearchRelease, 'nextStepRequirements'>): ReleaseMinimums {
  const out: ReleaseMinimums = { shadowDecisions: null, coverage: null, paperDays: null };
  for (const line of r.nextStepRequirements ?? []) {
    const d = /at least (\d+) shadow decisions/i.exec(line);
    if (d) {
      out.shadowDecisions = Number(d[1]);
      out.coverage ??= percentOf(line);
    }
    const days = /(\d+(?:\.\d+)?) day\(s\) on paper/i.exec(line);
    if (days && /^Release:/i.test(line.trim())) {
      out.paperDays = Number(days[1]);
      out.coverage ??= percentOf(line);
    }
  }
  return out;
}

/** Whether a release action may be offered now, and why not — said beside the button, before anything is sent. */
export interface ReleaseGate {
  /** True = the console holds the action back (its evidence is short of the engine's minimum). */
  blocked: boolean;
  /** Why it is held back, in one sentence (null when it is not). */
  reason: string | null;
  /** Where the evidence stands against each minimum ("12 of 48 shadow decisions", …). */
  facts: string[];
}

const OPEN: ReleaseGate = { blocked: false, reason: null, facts: [] };

/**
 * Mirrors the engine's transition gates (`TransitionResearchReleaseCommandHandler`: `ShadowGateAsync` for
 * Shadow → Paper, `PaperGateAsync` for Paper → Released) on the release DTO, so a move the engine would refuse is
 * disabled with its reason inline instead of failing after the click. Only what the DTO can show is judged:
 * - Paper: shadow decisions and coverage. The DTO's `scores` cover the release's whole life; for a release in Shadow
 *   that is its shadow period (nothing is scored before Shadow), the window the engine's gate counts.
 * - Released: days on paper (from `paperStartedAtUtc`) and at least one paper decision (`scores.byPhase.Paper`).
 *   Paper-period COVERAGE is not in the DTO (coverage is over all phases), so it is stated as the engine's to check.
 * The engine still decides: an action the console leaves enabled may be refused, and its words are shown in place.
 */
export function releaseGate(
  r: Pick<ResearchRelease, 'status' | 'scores' | 'paperStartedAtUtc' | 'nextStepRequirements'> &
    Partial<Pick<ResearchRelease, 'transitionGates'>>,
  action: ReleaseAction,
  nowMs: number = Date.now(),
): ReleaseGate {
  // Review fix: the engine's structured gates are the truth whenever it sends them; the sentence parsing below is only
  // for old answers without `transitionGates`.
  if (r.transitionGates !== undefined && r.transitionGates !== null)
    return structuredReleaseGate(r.transitionGates, action);
  const min = releaseMinimums(r);
  const sc = r.scores;
  if (action === 'Paper' && r.status === 'Shadow') {
    const decisions = sc?.decisions ?? 0;
    const facts: string[] = [];
    const reasons: string[] = [];
    if (min.shadowDecisions != null) {
      facts.push(`${decisions} of ${min.shadowDecisions} shadow decisions recorded`);
      if (decisions < min.shadowDecisions)
        reasons.push(
          `${min.shadowDecisions - decisions} more shadow decision${min.shadowDecisions - decisions === 1 ? '' : 's'} needed`,
        );
    }
    if (min.coverage != null) {
      const cov = sc?.coverage ?? null;
      facts.push(
        cov === null
          ? `coverage: no decisions yet (≥ ${pctText(min.coverage)} must be scored)`
          : `coverage ${pctText(cov, 1)} of ≥ ${pctText(min.coverage)} (${sc?.abstained ?? 0} abstained)`,
      );
      if (cov !== null && cov < min.coverage)
        reasons.push(`coverage ${pctText(cov, 1)} is below ${pctText(min.coverage)}`);
    }
    if (min.shadowDecisions == null && min.coverage == null)
      return {
        blocked: false,
        reason: null,
        facts: ['The engine checks the shadow evidence when you move it (minimums not stated).'],
      };
    return reasons.length
      ? { blocked: true, reason: `Not yet: ${reasons.join('; ')}.`, facts }
      : { blocked: false, reason: null, facts };
  }
  if (action === 'Released' && r.status === 'Paper') {
    const facts: string[] = [];
    const reasons: string[] = [];
    const since = r.paperStartedAtUtc ? engineUtcMs(r.paperStartedAtUtc) : null;
    const days = since === null ? null : Math.max(0, (nowMs - since) / 86_400_000);
    if (min.paperDays != null) {
      facts.push(
        days === null
          ? `on paper since: not recorded (${min.paperDays} day(s) needed)`
          : `${days.toFixed(1)} of ${min.paperDays} day(s) on paper`,
      );
      if (days === null || days < min.paperDays)
        reasons.push(
          days === null
            ? 'the paper start is not recorded'
            : `${(min.paperDays - days).toFixed(1)} more day(s) on paper needed`,
        );
    }
    const paperDecisions = sc?.byPhase?.['Paper'] ?? 0;
    facts.push(`${paperDecisions} paper decision${paperDecisions === 1 ? '' : 's'} recorded`);
    if (paperDecisions === 0) reasons.push('no paper decisions recorded yet');
    if (min.coverage != null)
      facts.push(
        `paper coverage ≥ ${pctText(min.coverage)} is checked by the engine (the release reports coverage over all phases only)`,
      );
    return reasons.length
      ? { blocked: true, reason: `Not yet: ${reasons.join('; ')}.`, facts }
      : { blocked: false, reason: null, facts };
  }
  return OPEN;
}

/** A non-numeric refusal (a quarantine) the engine lists as ratio 0 of 1, unmet, only while it applies. */
function isFlagRequirement(q: ReleaseGateRequirement): boolean {
  return q.unit === 'ratio' && q.required === 1 && (q.actual ?? 0) === 0 && !q.met;
}

function gateAmount(v: number, unit: string, actual: boolean): string {
  if (unit === 'ratio') return pctText(v, actual ? 1 : 0);
  if (unit === 'days') return actual ? v.toFixed(1) : String(v);
  return String(Math.round(v));
}

/** One requirement as a fact ("Shadow decisions recorded: 12 of 48 decisions"). */
export function gateRequirementText(q: ReleaseGateRequirement): string {
  if (isFlagRequirement(q)) return `${q.label}: no`;
  const unit = q.unit === 'ratio' ? '' : ` ${q.unit}`;
  const need =
    q.unit === 'ratio'
      ? `≥ ${gateAmount(q.required, q.unit, false)}`
      : gateAmount(q.required, q.unit, false);
  const now = q.actual === null ? 'none recorded yet' : gateAmount(q.actual, q.unit, true);
  return `${q.label}: ${now} of ${need}${unit}${q.met ? ' ✓' : ''}`;
}

/** Why an unmet requirement holds the move back. */
function gateShortfall(q: ReleaseGateRequirement): string {
  if (isFlagRequirement(q)) return `not met: “${q.label}”`;
  const actual = q.actual ?? 0;
  if (q.unit === 'decisions') {
    const more = Math.max(0, Math.ceil(q.required - actual));
    const phase = /^(shadow|paper)/i.exec(q.key)?.[1]?.toLowerCase();
    return `${more} more ${phase ? phase + ' ' : ''}decision${more === 1 ? '' : 's'} needed`;
  }
  if (q.unit === 'days')
    return q.actual === null
      ? `${q.label.toLowerCase()}: not started (${q.required} needed)`
      : `${Math.max(0, q.required - actual).toFixed(1)} more day(s) on paper needed`;
  return q.actual === null
    ? `${q.label.toLowerCase()}: nothing to measure yet (≥ ${pctText(q.required)} needed)`
    : `${q.label.toLowerCase()} ${pctText(actual, 1)} is below ${pctText(q.required)}`;
}

/**
 * The gate of an action from the engine's `transitionGates` (the same checks the transition command refuses with): met
 * → offered; unmet → disabled with every shortfall named. No gate for the action (withdraw, roll back, or a move that
 * is not the next forward one) → the console holds nothing back and the engine decides.
 */
export function structuredReleaseGate(
  gates: readonly ReleaseTransitionGate[],
  action: ReleaseAction,
): ReleaseGate {
  const gate = gates.find((g) => g.target === action);
  if (!gate) return OPEN;
  const facts = gate.requirements.map(gateRequirementText);
  if (gate.met) return { blocked: false, reason: null, facts };
  const unmet = gate.requirements.filter((q) => !q.met).map(gateShortfall);
  return {
    blocked: true,
    reason: `Not yet: ${unmet.length ? unmet.join('; ') : 'the engine says the gate is not met'}.`,
    facts,
  };
}

function pctText(v: number, digits = 0): string {
  return `${(v * 100).toFixed(digits)}%`;
}

/** Terminal release states: nothing more can happen to them. */
export function isReleaseTerminal(status: ReleaseStatus | string): boolean {
  return releaseActions(status).length === 0;
}

/** A blend of other trials (ensembles are not releasable yet). */
export function isEnsembleTrial(t: Pick<ResearchStudyTrial, 'learnerType'>): boolean {
  return t.learnerType === 'Ensemble';
}

/** A shuffled-labels negative control — not a model. */
export function isNegativeControl(t: Pick<ResearchStudyTrial, 'learnerId'>): boolean {
  return t.learnerId.endsWith('~shuffled');
}

/** Only real fitted candidates can become releases (the engine refuses blends and negative controls). */
export function isReleasableTrial(
  t: Pick<ResearchStudyTrial, 'learnerType' | 'learnerId'>,
): boolean {
  return !isEnsembleTrial(t) && !isNegativeControl(t);
}

/** "scored of decisions (coverage%)", or "no decisions yet". */
export function coverageText(s: ReleaseScoreStats | null | undefined): string {
  if (!s || s.decisions === 0) return 'no decisions yet';
  return `${s.scored} of ${s.decisions} scored (${pct(s.coverage, 1)})`;
}

/** Phase counts in a stable order ("Shadow 120 · Paper 40"). */
export function phaseText(byPhase: Record<string, number> | null | undefined): string {
  const order = ['Shadow', 'Paper', 'Released'];
  const entries = Object.entries(byPhase ?? {}).sort(
    ([a], [b]) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b),
  );
  return entries.length ? entries.map(([k, v]) => `${k} ${v}`).join(' · ') : '—';
}

/** Client-side ledger size limit (the engine's `TrialLedgerCsv.MaxBytes`). */
export const MAX_LEDGER_BYTES = 8 * 1024 * 1024;

// ── Pooled (multi-asset) studies ───────────────────────────────────────────

/**
 * Every symbol of a study document, primary first (engine `StudyDataset.AllSymbols`): `dataset.symbol` then
 * `dataset.pooledSymbols`, trimmed, without case-insensitive duplicates. An unparsable document gives [].
 */
export function studySymbols(studyJson: string | null | undefined): string[] {
  if (!studyJson) return [];
  let doc: unknown;
  try {
    doc = JSON.parse(studyJson);
  } catch {
    return [];
  }
  const dataset = (doc as { dataset?: { symbol?: unknown; pooledSymbols?: unknown } } | null)
    ?.dataset;
  if (!dataset || typeof dataset !== 'object') return [];
  const raw = [
    dataset.symbol,
    ...(Array.isArray(dataset.pooledSymbols) ? dataset.pooledSymbols : []),
  ];
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== 'string') continue;
    const sym = v.trim();
    if (sym && !out.some((x) => x.toUpperCase() === sym.toUpperCase())) out.push(sym);
  }
  return out;
}

/** A study is pooled when its document names more than one symbol: a release must then pick the one it scores. */
export function isPooledStudy(symbols: readonly string[]): boolean {
  return symbols.length > 1;
}

// ── Event studies ─────────────────────────────────────────────────────────

/** "id — event output, long, onset only". */
export function eventStudyHeading(
  e: Pick<EventStudyResult, 'id' | 'event' | 'side' | 'onset'>,
): string {
  return `${e.id} — ${e.event}, ${e.side}, ${e.onset ? 'onset only' : 'every marked bar'}`;
}

export interface EventHorizonRow {
  horizon: number;
  events: string;
  clusters: number;
  eventMeanR: string;
  otherMeanR: string;
  delta: string;
  ci: string;
  eventHitRate: string;
  otherHitRate: string;
  /** Like a comparison: a direction only when the whole interval is on one side of zero. */
  verdict: 'higher' | 'lower' | 'inconclusive' | 'unavailable';
}

/** One horizon of an event study, formatted for its table (moves in R = ATRs, net of the study's costs). */
export function eventHorizonRow(h: EventHorizonResult): EventHorizonRow {
  const hasInterval = h.ciLow != null && h.ciHigh != null;
  const verdict: EventHorizonRow['verdict'] =
    h.delta == null
      ? 'unavailable'
      : !hasInterval
        ? 'inconclusive'
        : (h.ciLow as number) > 0
          ? 'higher'
          : (h.ciHigh as number) < 0
            ? 'lower'
            : 'inconclusive';
  return {
    horizon: h.horizon,
    events: `${h.events} vs ${h.others}`,
    clusters: h.clusters,
    eventMeanR: signed(h.eventMeanR, 3),
    otherMeanR: signed(h.otherMeanR, 3),
    delta: signed(h.delta, 3),
    ci: hasInterval
      ? `[${signed(h.ciLow, 3)}, ${signed(h.ciHigh, 3)}]`
      : h.delta == null
        ? '—'
        : 'too few clusters',
    eventHitRate: pct(h.eventHitRate),
    otherHitRate: pct(h.otherHitRate),
    verdict,
  };
}

// ── Managed notebooks (S9) ─────────────────────────────────────────────────

const NOTEBOOK_STOPPABLE: readonly string[] = [
  'Requested',
  'Starting',
  'Running',
] satisfies NotebookStatus[];
const NOTEBOOK_SETTLING: readonly string[] = [
  'Requested',
  'Starting',
  'Stopping',
] satisfies NotebookStatus[];

/** The owner may stop a session that has not ended (the engine answers "already …" for the rest). */
export function canStopNotebook(status: NotebookStatus | string): boolean {
  return NOTEBOOK_STOPPABLE.includes(status);
}

/** A session on its way somewhere: the list is polled while any session is in one of these states. */
export function isNotebookSettling(status: NotebookStatus | string): boolean {
  return NOTEBOOK_SETTLING.includes(status);
}

/** Only a running session is worth opening. */
export function canOpenNotebook(s: {
  status: NotebookStatus | string;
  url: string | null;
}): boolean {
  return s.status === 'Running' && !!s.url;
}

/** Status chip tone. */
export function notebookTone(status: NotebookStatus | string): 'ok' | 'pending' | 'ended' | 'bad' {
  if (status === 'Running') return 'ok';
  if (status === 'Failed') return 'bad';
  if (NOTEBOOK_SETTLING.includes(status)) return 'pending';
  return 'ended';
}

/**
 * The engine refuses a notebook request with a sentence when managed notebooks are switched off on the server —
 * a state to explain, not an error.
 */
export function isNotebooksDisabled(message: string | null | undefined): boolean {
  return !!message && /notebooks are not enabled/i.test(message);
}

/** Optional lifetime field: blank → omitted (the engine's maximum); otherwise a whole number of minutes ≥ 1, else null. */
export function parseNotebookMinutes(input: string | number | null | undefined): {
  ok: boolean;
  minutes: number | null;
} {
  if (input == null || String(input).trim() === '') return { ok: true, minutes: null };
  const n = Number(input);
  return Number.isInteger(n) && n >= 1 ? { ok: true, minutes: n } : { ok: false, minutes: null };
}
