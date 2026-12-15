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
  ResearchStudyTrial,
  StudyDiagnostic,
  StudyPreview,
} from './research-studio.types';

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

/** A fresh idempotency key per deliberate submission (a retry of the same click reuses it). */
export function newIdempotencyKey(now: Date = new Date(), rand: () => number = Math.random): string {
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
    return { verdict: 'better', text: `${c.candidateSet} improves Brier by ${fmt(-d.pooledDelta, 5)} (${ci}); ${folds}.` };
  if (d.ciLow > 0)
    return { verdict: 'worse', text: `${c.candidateSet} worsens Brier by ${fmt(d.pooledDelta, 5)} (${ci}); ${folds}.` };
  return { verdict: 'inconclusive', text: `No reliable difference: ${ci}; ${folds}.` };
}

/** Plain-language decomposition of a filter's effect (possibilities doc §5). */
export function replaySentences(r: ReplayResult): string[] {
  return [
    `Model filter: ${r.model.trades} trades, ${signed(r.model.netR)}R net (${signed(r.model.netRPerTrade, 3)}R per trade).`,
    `Against taking every opportunity (${r.takeAll.trades} trades, ${signed(r.takeAll.netR)}R): ${signed(r.gainVsTakeAll)}R.`,
    `Against random thinning at the same acceptance rate (mean ${signed(r.randomMatched.meanNetR)}R, 90% range ${signed(r.randomMatched.p05NetR)}…${signed(r.randomMatched.p95NetR)}R): ${signed(r.gainVsRandomMean)}R. ${pct(r.randomMatched.shareAtLeastModel, 0)} of random draws did at least as well.`,
    `Against staying idle: ${signed(r.gainVsIdle)}R.`,
  ];
}

/** Price + selected feature series on a time axis (two grids: price on top, features below). */
export function previewChartOptions(p: StudyPreview, features: readonly string[]): EChartsOption {
  const price = p.times.map((t, i) => [t, p.close[i]]);
  const series: NonNullable<EChartsOption['series']> = [
    { name: 'close', type: 'line', data: price, showSymbol: false, xAxisIndex: 0, yAxisIndex: 0, lineStyle: { width: 1 } },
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
    dataZoom: [{ type: 'inside', xAxisIndex: [0, 1] }, { type: 'slider', xAxisIndex: [0, 1], height: 16, bottom: 0 }],
    series,
  };
}

/** Reliability diagram: mean predicted vs observed rate per bin, with the diagonal. */
export function calibrationChartOptions(bins: readonly CalibrationBin[], name: string): EChartsOption {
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
    grid: { left: 50, right: 20, top: 20, bottom: 40 },
    xAxis: { type: 'value', min: 0, max: 1, name: 'predicted', nameLocation: 'middle', nameGap: 25 },
    yAxis: { type: 'value', min: 0, max: 1, name: 'observed' },
    series: [
      { type: 'line', data: [[0, 0], [1, 1]], showSymbol: false, lineStyle: { type: 'dashed', width: 1 }, silent: true },
      { name, type: 'scatter', data: points, symbolSize: (v: number[]) => Math.max(6, Math.min(24, Math.sqrt(v[2]))) },
    ],
  };
}

/** Outcome counts in a stable order for display. */
export const OUTCOME_ORDER = ['Profit', 'Stop', 'StopGap', 'Timeout', 'Censored', 'NoAtr', 'NoEntryBar'] as const;

export function outcomeRows(outcomes: Record<string, number> | null | undefined): { outcome: string; count: number }[] {
  if (!outcomes) return [];
  const known = OUTCOME_ORDER.filter((o) => outcomes[o] != null).map((o) => ({ outcome: o, count: outcomes[o] }));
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

const WITHDRAWABLE: readonly ReleaseStatus[] = ['Building', 'Validated', 'Shadow', 'Paper', 'Released'];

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
export function isReleasableTrial(t: Pick<ResearchStudyTrial, 'learnerType' | 'learnerId'>): boolean {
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
  const dataset = (doc as { dataset?: { symbol?: unknown; pooledSymbols?: unknown } } | null)?.dataset;
  if (!dataset || typeof dataset !== 'object') return [];
  const raw = [dataset.symbol, ...(Array.isArray(dataset.pooledSymbols) ? dataset.pooledSymbols : [])];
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
export function eventStudyHeading(e: Pick<EventStudyResult, 'id' | 'event' | 'side' | 'onset'>): string {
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

const NOTEBOOK_STOPPABLE: readonly string[] = ['Requested', 'Starting', 'Running'] satisfies NotebookStatus[];
const NOTEBOOK_SETTLING: readonly string[] = ['Requested', 'Starting', 'Stopping'] satisfies NotebookStatus[];

/** The owner may stop a session that has not ended (the engine answers "already …" for the rest). */
export function canStopNotebook(status: NotebookStatus | string): boolean {
  return NOTEBOOK_STOPPABLE.includes(status);
}

/** A session on its way somewhere: the list is polled while any session is in one of these states. */
export function isNotebookSettling(status: NotebookStatus | string): boolean {
  return NOTEBOOK_SETTLING.includes(status);
}

/** Only a running session is worth opening. */
export function canOpenNotebook(s: { status: NotebookStatus | string; url: string | null }): boolean {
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
export function parseNotebookMinutes(input: string | number | null | undefined): { ok: boolean; minutes: number | null } {
  if (input == null || String(input).trim() === '') return { ok: true, minutes: null };
  const n = Number(input);
  return Number.isInteger(n) && n >= 1 ? { ok: true, minutes: n } : { ok: false, minutes: null };
}
