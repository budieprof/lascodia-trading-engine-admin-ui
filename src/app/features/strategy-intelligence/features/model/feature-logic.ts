/**
 * SX-3 feature catalogue decisions, pure (specs drive them). Every engine document is read defensively; a payload that is
 * not the expected shape is shown as "not recorded", never guessed. The declaration / evaluation validators MIRROR the
 * engine's (`DeclareFeatureCommandValidator`, `RequestFeatureEvaluationCommandValidator`, `FeatureCataloguePass.DeclareAsync`);
 * the timing preview MIRRORS `FeatureTimingClassifier.Classify` (timing-v1) and is labelled a preview — the engine decides.
 */
import type { EChartsOption } from 'echarts';

import {
  NOT_SENT,
  num as fmtNum,
  ofTotal,
  signed,
} from '@shared/components/research-kit/rk-format';
import { progressState, spaced, type RkState } from '@shared/components/research-kit/rk-states';

import type {
  FeatureCatalogueStatus,
  FeatureDeclaration,
  FeatureEvaluation,
  FeatureEvaluationWindow,
  FeatureInput,
  FeatureLineageDocument,
  RequestFeatureEvaluation,
} from '../types/feature.types';

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
/** A number as written — the engine writes an undefined metric as "NaN". */
export function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return null;
}
const int = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export const NOT_RECORDED = 'not recorded';

// ── timing (FR-X12) ──

export const TIMING_TEXT: Record<string, string> = {
  Predictor: 'Predictor — every input is known at or before the decision.',
  Diagnostic:
    'Diagnostic — depends on something observed after the decision (or of unknown availability); never evaluated as a predictor.',
};

/** The timing class as a kit state chip: a predictor is ok, a diagnostic needs a look (never a predictor). */
export function timingState(t: string | null | undefined): RkState {
  if (t === 'Predictor') return { tone: 'ok', label: 'Predictor', hint: TIMING_TEXT['Predictor'] };
  if (t === 'Diagnostic')
    return { tone: 'warn', label: 'Diagnostic', hint: TIMING_TEXT['Diagnostic'] };
  return { tone: 'neutral', label: t ? spaced(t) : 'Timing unknown' };
}

export const PREDICTOR_STATUS_TEXT: Record<string, string> = {
  NotApplicable: 'not applicable (diagnostic)',
  Untested: 'untested',
  Passed: 'passed an add/remove test',
  Failed: 'failed its add/remove test',
};

export const PARITY_TEXT: Record<string, string> = {
  NotServed: 'not served',
  Agreed: 'serving agrees with research',
  Disagreed: 'serving DISAGREES with research',
  Unverified: 'served, parity unverified',
};

/** Serving parity as a kit state: only a disagreement between serving and research is a problem. */
export function parityState(p: string | null | undefined): RkState {
  switch (p) {
    case 'Agreed':
      return { tone: 'ok', label: 'Serving agrees', hint: PARITY_TEXT['Agreed'] };
    case 'Disagreed':
      return { tone: 'bad', label: 'Serving disagrees', hint: PARITY_TEXT['Disagreed'] };
    case 'Unverified':
      return { tone: 'warn', label: 'Parity unverified', hint: PARITY_TEXT['Unverified'] };
    case 'NotServed':
      return { tone: 'neutral', label: 'Not served', hint: PARITY_TEXT['NotServed'] };
    default:
      return { tone: 'neutral', label: p ? spaced(p) : 'Serving unknown' };
  }
}

/**
 * The predictor status as a kit state. A failed add/remove test is a RESULT (the evidence rejected the feature), so it is
 * information, never red; untested and not applicable are neutral.
 */
export function predictorState(p: string | null | undefined): RkState {
  switch (p) {
    case 'Passed':
      return { tone: 'ok', label: 'Passed its test', hint: PREDICTOR_STATUS_TEXT['Passed'] };
    case 'Failed':
      return { tone: 'info', label: 'Failed its test', hint: PREDICTOR_STATUS_TEXT['Failed'] };
    case 'Untested':
      return { tone: 'neutral', label: 'Untested', hint: PREDICTOR_STATUS_TEXT['Untested'] };
    case 'NotApplicable':
      return {
        tone: 'neutral',
        label: 'Not applicable',
        hint: PREDICTOR_STATUS_TEXT['NotApplicable'],
      };
    default:
      return { tone: 'neutral', label: p ? spaced(p) : 'Not assessed' };
  }
}

/** "15 min before the decision" / "at the decision" / "5 min after the decision" (positive = after); null = unknown. */
export function availabilityText(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return 'unknown';
  if (minutes === 0) return 'at the decision (0 min)';
  return minutes < 0
    ? `${fmtNum(-minutes)} min before the decision`
    : `${fmtNum(minutes)} min after the decision`;
}

/** The Studio study a `studio:{studyId}:…` key names (smx.md); null for any other kind. */
export function studyIdOfKey(key: string | null | undefined): number | null {
  const m = /^studio:(\d+):/.exec(key ?? '');
  return m ? Number(m[1]) : null;
}

/**
 * The equivalents count in words, from the engine's own scan state (UX gaps 2026-12-23): `equivalentsState` `scanned` →
 * the count (0 = "none found"), `notScanned` → "not scanned". An older engine without the field cannot tell 0 apart, so a
 * 0 then says both — never guessed from the status's last scan.
 */
export function equivalentsText(s: {
  equivalents?: number | null;
  equivalentsState?: string | null;
  equivalentsKnown?: number | null;
}): string {
  if (s.equivalentsState === 'notScanned') return 'not scanned';
  if (s.equivalentsState === 'scanned') {
    const n = typeof s.equivalentsKnown === 'number' ? s.equivalentsKnown : s.equivalents;
    if (typeof n !== 'number' || !Number.isFinite(n)) return 'unknown';
    return n > 0 ? fmtNum(n) : 'none found';
  }
  const n = s.equivalents;
  if (typeof n !== 'number' || !Number.isFinite(n)) return 'unknown';
  return n > 0 ? fmtNum(n) : 'none found or not scanned';
}

/**
 * The evaluation backlog's age in words, from the engine's own `evaluationsBacklogAgeSeconds` (measured to the status's
 * `atUtc`, never the console clock). Null / undefined = nothing waiting (or an older engine that does not send it).
 */
export function backlogAgeText(seconds: number | null | undefined): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return null;
  const s = Math.floor(seconds);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
}

/** True when the engine says the entry has not been scanned for equivalents (nothing is known about them). */
export function notScanned(s: { equivalentsState?: string | null }): boolean {
  return s.equivalentsState === 'notScanned';
}

export function timingReasonsOf(v: unknown): string[] {
  return strings(v);
}

export const PRE_DECISION_ANCHORS = [
  'barClose',
  'decision',
  'scheduled',
  'release',
  'priorExecution',
] as const;
export const POST_DECISION_ANCHORS = [
  'firstExecutableQuote',
  'submission',
  'acknowledgement',
  'fill',
  'exit',
  'horizonEnd',
] as const;
export const ANCHORS = [...PRE_DECISION_ANCHORS, ...POST_DECISION_ANCHORS];

const fmt = (n: number) => String(Number(n.toPrecision(12)));

/** MIRRORS `FeatureTimingClassifier.Classify` (timing-v1). A preview: the engine classifies on submit. */
export function timingPreview(lineage: FeatureLineageDocument): {
  timingClass: 'Predictor' | 'Diagnostic';
  reasons: string[];
} {
  const reasons: string[] = [];
  let diagnostic = false;
  if (!lineage.inputs.length)
    return {
      timingClass: 'Diagnostic',
      reasons: [
        'no inputs declared: availability cannot be established (treated as after the decision)',
      ],
    };
  for (const i of lineage.inputs) {
    const label = `${i.source}.${i.field}` + (i.symbol ? `[${i.symbol}]` : '');
    const pre = (PRE_DECISION_ANCHORS as readonly string[]).includes(i.anchor);
    const post = (POST_DECISION_ANCHORS as readonly string[]).includes(i.anchor);
    if (!pre && !post) {
      diagnostic = true;
      reasons.push(
        `${label}: availability anchor '${i.anchor}' is unknown — treated as after the decision`,
      );
      continue;
    }
    if (post) {
      diagnostic = true;
      reasons.push(`${label}: observed at the ${i.anchor}, which is after the decision time`);
      continue;
    }
    if ((i.revision ?? '').toLowerCase() === 'latest') {
      diagnostic = true;
      reasons.push(
        `${label}: reads the latest revision, which has no availability time at the decision`,
      );
      continue;
    }
    const delay = i.publicationDelayMinutes ?? null;
    if (delay === null && i.anchor === 'release' && i.offsetMinutes > 0) {
      diagnostic = true;
      reasons.push(
        `${label}: a released fact referenced after the decision with no availability time`,
      );
      continue;
    }
    const knownAt =
      i.anchor === 'scheduled'
        ? Math.min(0, i.offsetMinutes) + (delay ?? 0)
        : i.offsetMinutes + (delay ?? 0);
    if (knownAt > 0) {
      diagnostic = true;
      reasons.push(`${label}: known ${fmt(knownAt)} min after the decision`);
    } else reasons.push(`${label}: known ${fmt(-knownAt)} min before the decision (${i.anchor})`);
  }
  return { timingClass: diagnostic ? 'Diagnostic' : 'Predictor', reasons };
}

// ── lineage ──

export interface LineageView {
  version: string;
  inputs: FeatureInput[];
  transforms: string[];
  calendars: string[];
  versions: { key: string; value: string }[];
  caveats: string[];
  sourceLoss: string;
  fittedOn: string | null;
}

export function lineageOf(v: unknown): LineageView | null {
  if (!isObj(v)) return null;
  const inputs = (Array.isArray(v['inputs']) ? v['inputs'] : [])
    .filter(isObj)
    .map((i): FeatureInput => ({
      source: String(i['source'] ?? '—'),
      field: String(i['field'] ?? '—'),
      symbol: str(i['symbol']),
      timeframe: str(i['timeframe']),
      anchor: String(i['anchor'] ?? 'barClose'),
      offsetMinutes: int(i['offsetMinutes']),
      lookbackBars: num(i['lookbackBars']),
      publicationDelayMinutes: num(i['publicationDelayMinutes']),
      revision: str(i['revision']),
      note: str(i['note']),
    }));
  const versions = isObj(v['versions'])
    ? Object.entries(v['versions']).map(([key, x]) => ({ key, value: String(x) }))
    : [];
  return {
    version: str(v['version']) ?? 'lineage-v1',
    inputs,
    transforms: strings(v['transforms']),
    calendars: strings(v['calendars']),
    versions,
    caveats: strings(v['caveats']),
    sourceLoss: str(v['sourceLoss']) ?? 'unknown',
    fittedOn: str(v['fittedOn']),
  };
}

// ── coverage (status) ──

export interface CoverageRow {
  kind: string;
  /** False when the last build's coverage does not mention this kind: every figure is unknown, never 0. */
  known: boolean;
  enumerated: number | null;
  catalogued: number | null;
  /** enumerated − catalogued (the "every feature catalogued" gap); null when unknown. */
  gap: number | null;
  complete: boolean;
  /** The first missing keys (the engine sends at most 50). */
  missing: string[];
  missingTruncated: boolean;
  /** Same as `known` (the release fix's name): false = the coverage document has no entry for this kind — unknown, never dropped or complete. */
  recorded: boolean;
}

const COVERAGE_KINDS = ['vector', 'symbolic', 'studio'] as const;

/**
 * The last build's coverage per enumerated kind (Vector, Symbolic, Studio — declared features are not enumerated). A kind
 * the document does not mention is a row that reads "unknown", never silently dropped; null = no build recorded yet.
 */
export function coverageOf(s: FeatureCatalogueStatus | null): CoverageRow[] | null {
  const c = s?.coverage;
  if (!isObj(c)) return null;
  const out: CoverageRow[] = [];
  for (const kind of COVERAGE_KINDS) {
    const k = c[kind];
    const label = kind[0].toUpperCase() + kind.slice(1);
    if (!isObj(k)) {
      out.push({
        kind: label,
        known: false,
        enumerated: null,
        catalogued: null,
        gap: null,
        complete: false,
        missing: [],
        missingTruncated: false,
        recorded: false,
      });
      continue;
    }
    const enumerated = int(k['enumerated']);
    const catalogued = int(k['catalogued']);
    const missing = strings(k['missing']);
    const gap = Math.max(0, enumerated - catalogued);
    out.push({
      kind: label,
      known: true,
      enumerated,
      catalogued,
      gap,
      complete: typeof k['complete'] === 'boolean' ? (k['complete'] as boolean) : gap === 0,
      missing,
      missingTruncated: gap > missing.length,
      recorded: true,
    });
  }
  return out.some((r) => r.known) ? out : null;
}

/** The coverage totals the engine sends beside the kinds; null when not sent (unknown, never complete). */
export function coverageTotalsOf(
  s: FeatureCatalogueStatus | null,
): { enumerated: number; catalogued: number; complete: boolean } | null {
  const c = s?.coverage;
  if (!isObj(c) || num(c['enumerated']) === null || num(c['catalogued']) === null) return null;
  const enumerated = int(c['enumerated']);
  const catalogued = int(c['catalogued']);
  return {
    enumerated,
    catalogued,
    complete:
      typeof c['complete'] === 'boolean' ? (c['complete'] as boolean) : enumerated === catalogued,
  };
}

// ── novelty / equivalence (reported, never merged) ──

export interface NoveltyItem {
  featureKey: string;
  name: string | null;
  method: string;
  statistic: number | null;
  inverse: boolean;
  renamed: boolean;
  rows: number;
  population: string;
  equivalenceId: number | null;
}

export interface NoveltyView {
  scanned: boolean;
  novel: boolean;
  equivalents: number;
  items: NoveltyItem[];
}

export function noveltyOf(v: unknown): NoveltyView {
  if (!isObj(v) || !('equivalents' in v))
    return { scanned: false, novel: false, equivalents: 0, items: [] };
  const items = (Array.isArray(v['items']) ? v['items'] : []).filter(isObj).map((x) => ({
    featureKey: String(x['featureKey'] ?? '—'),
    name: str(x['name']),
    method: String(x['method'] ?? '—'),
    statistic: num(x['statistic']),
    inverse: x['inverse'] === true,
    renamed: x['renamed'] === true,
    rows: int(x['rows']),
    population: String(x['population'] ?? '—'),
    equivalenceId: num(x['equivalenceId']),
  }));
  return { scanned: true, novel: v['novel'] === true, equivalents: int(v['equivalents']), items };
}

/** One equivalence in words: never "merged" (FR-X11: equivalence is reported, the features stay separate). */
export function equivalenceText(
  method: string,
  statistic: number | null,
  inverse: boolean,
): string {
  if (method === 'Definition') return 'identical definition (name-free canonical form)';
  const s = statistic === null ? '—' : statistic.toFixed(3);
  return `${inverse ? 'mirror image' : 'same ranking'} — Spearman ρ ${s}`;
}

// ── search accounting (FR-X13) ──

export interface SearchView {
  trials: number | null;
  trialFamily: string | null;
  producerKey: string | null;
  how: string;
  lowerBound: boolean;
  backfilled: boolean;
  windowFromUtc: string | null;
  windowToUtc: string | null;
  unknownReason: string | null;
}

export function searchOf(v: unknown): SearchView | null {
  if (!isObj(v)) return null;
  return {
    trials: num(v['trials']),
    trialFamily: str(v['trialFamily']),
    producerKey: str(v['producerKey']),
    how: str(v['how']) ?? NOT_RECORDED,
    lowerBound: v['lowerBound'] === true,
    backfilled: v['backfilled'] === true,
    windowFromUtc: str(v['windowFromUtc']),
    windowToUtc: str(v['windowToUtc']),
    unknownReason: str(v['unknownReason']),
  };
}

/** Trials in words: unknown is "unknown" with its reason, never 0; a lower bound says so. */
export function trialsText(
  trials: number | null,
  lowerBound = false,
  unknownReason: string | null = null,
): string {
  if (trials === null) return unknownReason ? `unknown — ${unknownReason}` : 'unknown';
  return `${trials}${lowerBound ? ' (at least — a lower bound)' : ''}`;
}

// ── generic documents (usage, parity, detail) ──

export function entriesOf(v: unknown): { key: string; value: string }[] {
  if (Array.isArray(v))
    return v.map((x, i) => ({
      key: String(i + 1),
      value: typeof x === 'string' ? x : JSON.stringify(x),
    }));
  if (isObj(v))
    return Object.entries(v).map(([key, x]) => ({
      key,
      value: typeof x === 'string' ? x : JSON.stringify(x),
    }));
  return [];
}

/** One value of an engine document in words: never raw JSON (`{"id":12,"status":"Active"}` → "#12 · status Active"). */
export function valueText(v: unknown): string {
  if (v === null || v === undefined || v === '') return NOT_SENT;
  if (typeof v === 'number') return fmtNum(v);
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.length ? v.map(valueText).join('; ') : 'none';
  if (isObj(v)) {
    const parts: string[] = [];
    if (v['id'] !== undefined) parts.push(`#${valueText(v['id'])}`);
    for (const [k, x] of Object.entries(v))
      if (k !== 'id') parts.push(`${spaced(k).toLowerCase()} ${valueText(x)}`);
    return parts.join(' · ') || 'none';
  }
  return String(v);
}

/** An engine document (usage, parity, evidence source, equivalence detail) as labelled facts, key words spaced. */
export function labelledFacts(v: unknown): { label: string; value: string }[] {
  if (Array.isArray(v)) return v.map((x, i) => ({ label: `Item ${i + 1}`, value: valueText(x) }));
  if (isObj(v))
    return Object.entries(v).map(([k, x]) => ({ label: spaced(k), value: valueText(x) }));
  return [];
}

// ── evaluations (FR-X11 incremental evidence) ──

export const VERDICT_TEXT: Record<string, string> = {
  AddsValue:
    'Adds value — forecasts improve on most windows and decisions change at the study’s registered threshold.',
  ForecastOnly:
    'Forecast only — the forecasts improve, but no decision changes at the registered threshold: the trading claim is unresolved.',
  NoIncrementalValue: 'No incremental value — the forecasts do not change.',
  Inconclusive: 'Inconclusive — the interval spans zero or too few windows improved.',
  None: 'No verdict (refused, failed or not run yet).',
};
/** The verdict's short words — the SAME on the list, the entry and the detail. */
export const VERDICT_LABEL: Record<string, string> = {
  AddsValue: 'Adds value',
  ForecastOnly: 'Forecast only',
  NoIncrementalValue: 'No incremental value',
  Inconclusive: 'Inconclusive',
  None: 'No verdict',
};

/**
 * The verdict as a kit state: adds value ok; forecast only is information (the trading claim is unresolved); no
 * incremental value is a neutral result; inconclusive needs a look. Never red: a verdict is a result, not a failure.
 */
export function evaluationVerdictState(v: string | null | undefined): RkState {
  const label = VERDICT_LABEL[v ?? ''] ?? (v ? spaced(v) : 'No verdict');
  const hint = VERDICT_TEXT[v ?? ''];
  switch (v) {
    case 'AddsValue':
      return { tone: 'ok', label, hint };
    case 'ForecastOnly':
      return { tone: 'info', label, hint };
    case 'Inconclusive':
      return { tone: 'warn', label, hint };
    default:
      return { tone: 'neutral', label, hint };
  }
}

/**
 * The evaluation status as a kit progress state (Queued, Running, Completed, Failed). Refused is the engine's answer
 * (a Diagnostic candidate is never scored as a predictor), so it reads info, never red (owner: no red for refusals).
 */
export function evaluationStatusState(s: string | null | undefined): RkState {
  if (s === 'Refused')
    return {
      tone: 'info',
      label: 'Refused',
      hint: 'The engine refused to score it; the refusal is stored.',
    };
  return progressState(s);
}

/** A Brier score at 6 dp (the metric moves in the 4th decimal); NaN / null is "—", never 0. */
export function brierText(v: number | null): string {
  return v === null ? NOT_SENT : fmtNum(v, 6);
}

/** A signed Brier delta (with − without; negative = the feature helps) with a true minus. */
export function brierDeltaText(v: number | null): string {
  return signed(v, '', 6);
}

/** "−0.004500 [−0.008000, −0.001000]": the pooled delta with its 95 % interval; "—" when not computed. */
export function pooledDeltaText(
  d: { pooledDelta: number | null; ciLow: number | null; ciHigh: number | null } | null,
): string {
  if (!d || d.pooledDelta === null) return NOT_SENT;
  const ci =
    d.ciLow !== null && d.ciHigh !== null
      ? ` [${brierDeltaText(d.ciLow)}, ${brierDeltaText(d.ciHigh)}]`
      : '';
  return `${brierDeltaText(d.pooledDelta)}${ci}`;
}

/** "4 of 5": windows improved with their denominator. */
export function windowsImprovedText(d: { folds: number; foldsImproved: number } | null): string {
  return d ? ofTotal(d.foldsImproved, d.folds) : NOT_SENT;
}
export const TRADING_CLAIM_TEXT: Record<string, string> = {
  supported: 'supported — mean net R is higher with the feature where decisions changed',
  notSupported: 'not supported — mean net R is not higher with the feature',
  unresolved: 'unresolved — no decision changed (or no net result), so no trading claim',
};

export interface WindowRow {
  index: number;
  fit: string;
  test: string;
  fitRows: number;
  testRows: number;
  brierWithout: number | null;
  brierWith: number | null;
  /** with − without (negative = the feature helps); null when either is undefined. */
  brierDelta: number | null;
  improved: boolean | null;
  decisionsChanged: number;
  tradesWithout: number;
  tradesWith: number;
  netWithout: number | null;
  netWith: number | null;
  logLossWithout: number | null;
  logLossWith: number | null;
  aucWithout: number | null;
  aucWith: number | null;
}

export interface EvaluationResultView {
  verdict: string;
  direction: string;
  reason: string;
  refusal: string | null;
  tradingClaim: string;
  decisionsChanged: number;
  rows: number;
  fromUtc: string | null;
  toUtc: string | null;
  trials: number;
  delta: {
    folds: number;
    foldsImproved: number;
    pooledDelta: number | null;
    meanFoldDelta: number | null;
    ciLow: number | null;
    ciHigh: number | null;
    blockBars: number;
    resamples: number;
  } | null;
  windows: WindowRow[];
}

const day = (iso: unknown) => (typeof iso === 'string' ? iso.slice(0, 10) : '—');

export function evaluationResultOf(e: FeatureEvaluation | null): EvaluationResultView | null {
  const r = e?.result;
  if (!isObj(r)) return null;
  const d = r['brierDelta'];
  const windows = (Array.isArray(r['windows']) ? r['windows'] : []).filter(isObj).map((w) => {
    const x = w as unknown as FeatureEvaluationWindow;
    const without = num(x.brierWithout);
    const withF = num(x.brierWith);
    const delta = without !== null && withF !== null ? withF - without : null;
    return {
      index: int(x.index),
      fit: `${day(x.fitFromUtc)} → ${day(x.fitToUtc)}`,
      test: `${day(x.testFromUtc)} → ${day(x.testToUtc)}`,
      fitRows: int(x.fitRows),
      testRows: int(x.testRows),
      brierWithout: without,
      brierWith: withF,
      brierDelta: delta,
      improved: delta === null ? null : delta < 0,
      decisionsChanged: int(x.decisionsChanged),
      tradesWithout: int(x.tradesWithout),
      tradesWith: int(x.tradesWith),
      netWithout: num(x.meanNetRWithout),
      netWith: num(x.meanNetRWith),
      logLossWithout: num(x.logLossWithout),
      logLossWith: num(x.logLossWith),
      aucWithout: num(x.aucWithout),
      aucWith: num(x.aucWith),
    };
  });
  return {
    verdict: String(r['verdict'] ?? e!.verdict),
    direction: String(r['direction'] ?? e!.direction),
    reason: String(r['reason'] ?? ''),
    refusal: str(r['refusal']),
    tradingClaim: String(r['tradingClaim'] ?? 'unresolved'),
    decisionsChanged: int(r['decisionsChanged']),
    rows: int(r['rows']),
    fromUtc: str(r['fromUtc']),
    toUtc: str(r['toUtc']),
    trials: int(r['trials']),
    delta: isObj(d)
      ? {
          folds: int(d['folds']),
          foldsImproved: int(d['foldsImproved']),
          pooledDelta: num(d['pooledDelta']),
          meanFoldDelta: num(d['meanFoldDelta']),
          ciLow: num(d['ciLow']),
          ciHigh: num(d['ciHigh']),
          blockBars: int(d['blockBars']),
          resamples: int(d['resamples']),
        }
      : null,
    windows,
  };
}

/**
 * Brier score per window, without and with the feature, as two lines on one axis (lower is better). An undefined window
 * (NaN) is a GAP in its line (ECharts' empty value '-', `connectNulls: false`), never 0. The kit restyles it (`rkStyleChart`).
 */
export function brierWindowsChart(windows: readonly WindowRow[]): EChartsOption {
  if (!windows.length) return {};
  return {
    tooltip: { trigger: 'axis' },
    legend: { data: ['Without the feature', 'With the feature'] },
    xAxis: { type: 'category', data: windows.map((w) => `W${w.index + 1}`) },
    yAxis: { type: 'value', scale: true },
    series: [
      {
        name: 'Without the feature',
        type: 'line',
        connectNulls: false,
        data: windows.map((w) => w.brierWithout ?? '-'),
      },
      {
        name: 'With the feature',
        type: 'line',
        connectNulls: false,
        data: windows.map((w) => w.brierWith ?? '-'),
      },
    ],
  };
}

export function baselineOf(e: FeatureEvaluation): string[] {
  return strings(e.baseline);
}

/** A number for display; null / NaN is "—" (never 0). */
export function show(v: number | null, digits = 6): string {
  return v === null ? '—' : v.toFixed(digits);
}

/** The prefix of the idempotency key a console evaluation request sends (one key per dialog open and pick). */
export function evaluationKeyPrefix(candidateEntryId: number): string {
  return `console:feature-eval:e${candidateEntryId}`;
}

// ── declare (mirrors DeclareFeatureCommandValidator + DeclareAsync) ──

export interface DeclarationDraft {
  key: string;
  name: string;
  meaning: string;
  falsifiedBy: string;
  symbol: string;
  timeframe: string;
  counterpartFeatureKey: string;
  implementationFeatureKey: string;
  searchTrials: number | null;
  searchFromUtc: string;
  searchToUtc: string;
  searchHorizonBars: number | null;
  inputs: FeatureInput[];
  transforms: string;
  caveats: string;
  sourceLoss: string;
  fittedOn: string;
  /** Market calendars the inputs follow, one per line (lineage `calendars`). */
  calendars: string;
  /** The RI search registration that produced it (optional; sent only when given). */
  registrationId: number | null;
}

export function emptyDeclaration(): DeclarationDraft {
  return {
    key: '',
    name: '',
    meaning: '',
    falsifiedBy: '',
    symbol: '',
    timeframe: '',
    counterpartFeatureKey: '',
    implementationFeatureKey: '',
    searchTrials: 0,
    searchFromUtc: '',
    searchToUtc: '',
    searchHorizonBars: null,
    inputs: [{ source: 'candle', field: 'close', anchor: 'barClose', offsetMinutes: 0 }],
    transforms: '',
    caveats: '',
    sourceLoss: '',
    fittedOn: '',
    calendars: '',
    registrationId: null,
  };
}

const lines = (t: string) =>
  t
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

/** `datetime-local` (UTC) → ISO, or null. */
export function isoOf(local: string): string | null {
  const t = local.trim();
  if (!t) return null;
  const d = new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(t) ? t : `${t}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** The `datetime-local` value (UTC) of an ISO instant (the as-of read from the URL); '' when it does not parse. */
export function localOf(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 16);
}

export function declarationProblems(d: DeclarationDraft): string[] {
  const p: string[] = [];
  if (!d.name.trim()) p.push('Name is required.');
  else if (d.name.trim().length > 200) p.push('Name is at most 200 characters.');
  if (d.key.trim().length > 200) p.push('Key is at most 200 characters.');
  if (!d.meaning.trim()) p.push('Meaning is required (the mechanism that motivates the feature).');
  else if (d.meaning.trim().length > 4000) p.push('Meaning is at most 4000 characters.');
  if (d.falsifiedBy.trim().length > 2000) p.push('"Falsified by" is at most 2000 characters.');
  if (d.inputs.length < 1 || d.inputs.length > 100) p.push('1–100 lineage inputs.');
  d.inputs.forEach((i, n) => {
    if (!i.source.trim() || !i.field.trim())
      p.push(`Input ${n + 1}: source and field are required.`);
    if (!Number.isFinite(i.offsetMinutes))
      p.push(`Input ${n + 1}: the offset is a number of minutes.`);
    if (
      i.publicationDelayMinutes !== null &&
      i.publicationDelayMinutes !== undefined &&
      !Number.isFinite(i.publicationDelayMinutes)
    )
      p.push(`Input ${n + 1}: the publication delay is a number of minutes (or empty).`);
  });
  const trials = d.searchTrials ?? 0;
  if (!Number.isInteger(trials) || trials < 0 || trials > 10_000_000)
    p.push('Search trials: a whole number from 0 to 10,000,000.');
  else if (trials > 0) {
    const from = isoOf(d.searchFromUtc);
    const to = isoOf(d.searchToUtc);
    if (!d.symbol.trim() || !d.timeframe.trim() || !from || !to || from >= to)
      p.push('A declared search needs symbol, timeframe and search from < search to.');
  }
  if (
    d.searchHorizonBars !== null &&
    (!Number.isInteger(d.searchHorizonBars) || d.searchHorizonBars < 1)
  )
    p.push('Search horizon: a whole number of bars (or empty: 20 bars).');
  if (d.registrationId !== null && (!Number.isInteger(d.registrationId) || d.registrationId < 1))
    p.push('Registration: a positive whole number (or empty).');
  d.inputs.forEach((i, n) => {
    if (
      i.lookbackBars !== null &&
      i.lookbackBars !== undefined &&
      (!Number.isInteger(i.lookbackBars) || i.lookbackBars < 0)
    )
      p.push(`Input ${n + 1}: the lookback is a whole number of bars (or empty).`);
  });
  return p;
}

const opt = (s: string) => (s.trim() ? s.trim() : null);

export function lineageOfDraft(d: DeclarationDraft): FeatureLineageDocument {
  return {
    version: 'lineage-v1',
    inputs: d.inputs.map((i) => ({
      source: i.source.trim(),
      field: i.field.trim(),
      symbol: i.symbol?.trim() || null,
      timeframe: i.timeframe?.trim() || null,
      anchor: i.anchor,
      offsetMinutes: i.offsetMinutes,
      lookbackBars: i.lookbackBars ?? null,
      publicationDelayMinutes: i.publicationDelayMinutes ?? null,
      revision: i.revision?.trim() || null,
      note: i.note?.trim() || null,
    })),
    transforms: lines(d.transforms),
    calendars: lines(d.calendars ?? ''),
    versions: {},
    caveats: lines(d.caveats),
    sourceLoss: d.sourceLoss.trim() || 'unknown',
    fittedOn: opt(d.fittedOn),
  };
}

export function declarationBody(d: DeclarationDraft): FeatureDeclaration {
  const trials = d.searchTrials ?? 0;
  return {
    key: opt(d.key),
    name: d.name.trim(),
    meaning: d.meaning.trim(),
    falsifiedBy: opt(d.falsifiedBy),
    lineage: lineageOfDraft(d),
    symbol: opt(d.symbol)?.toUpperCase() ?? null,
    timeframe: opt(d.timeframe),
    counterpartFeatureKey: opt(d.counterpartFeatureKey),
    implementationFeatureKey: opt(d.implementationFeatureKey),
    searchTrials: trials,
    searchFromUtc: trials > 0 ? isoOf(d.searchFromUtc) : null,
    searchToUtc: trials > 0 ? isoOf(d.searchToUtc) : null,
    searchHorizonBars: d.searchHorizonBars,
    // Optional and new: sent only when given, so an existing declaration's body is unchanged.
    ...(d.registrationId !== null && d.registrationId !== undefined
      ? { registrationId: d.registrationId }
      : {}),
  };
}

// ── request an evaluation (mirrors RequestFeatureEvaluationCommandValidator) ──

export interface EvaluationDraft {
  revisionId: string;
  symbol: string;
  windows: number | null;
  baseline: string;
  idempotencyKey: string;
}

export function emptyEvaluation(): EvaluationDraft {
  return { revisionId: '', symbol: '', windows: null, baseline: '', idempotencyKey: '' };
}

export function evaluationProblems(candidateEntryId: number, d: EvaluationDraft): string[] {
  const p: string[] = [];
  if (!(candidateEntryId > 0)) p.push('Pick a catalogued feature.');
  if (!/^[1-9]\d*$/.test(d.revisionId.trim())) p.push('Pick the Studio revision to evaluate on.');
  if (d.windows !== null && (!Number.isInteger(d.windows) || d.windows < 2 || d.windows > 20))
    p.push('Windows: 2 to 20 (or empty: the default 5).');
  if (lines(d.baseline.replace(/,/g, '\n')).length > 100) p.push('At most 100 baseline outputs.');
  if (d.idempotencyKey.trim().length > 120)
    p.push('The idempotency key is at most 120 characters.');
  return p;
}

export function evaluationBody(
  candidateEntryId: number,
  d: EvaluationDraft,
): RequestFeatureEvaluation {
  const baseline = lines(d.baseline.replace(/,/g, '\n'));
  return {
    candidateEntryId,
    researchStudyRevisionId: Number(d.revisionId.trim()),
    baseline: baseline.length ? baseline : null,
    symbol: opt(d.symbol)?.toUpperCase() ?? null,
    windows: d.windows,
    idempotencyKey: opt(d.idempotencyKey),
  };
}

/** One queueing INTENT: the body it was made for (without the key) and the idempotency key sent with it. */
export interface EvaluationIntent {
  fingerprint: string;
  key: string;
}

/** A fresh idempotency key for one evaluation intent (≤ 120 characters, the engine's limit). */
export function newEvaluationKey(): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `fc-eval:${rand}`;
}

/**
 * The key to send for this body (`POST features/evaluations` is idempotent by `idempotencyKey`; a queued evaluation charges
 * 2 trials). The SAME intent — a double click, a retry after a failure or a refusal — reuses its key, so the engine answers
 * the evaluation it already stored instead of charging twice; an edited body is a new intent with a new key. After a
 * success the caller drops the intent (`null`), so a deliberate repeat is a new one.
 */
export function evaluationIntent(
  prev: EvaluationIntent | null,
  body: RequestFeatureEvaluation,
  newKey: () => string = newEvaluationKey,
): EvaluationIntent {
  const fingerprint = JSON.stringify({ ...body, idempotencyKey: null });
  return prev && prev.fingerprint === fingerprint ? prev : { fingerprint, key: newKey() };
}

/** The typed refusal reasons of `POST features/evaluations` (`FeatureEvaluationRefusals`). */
export const EVALUATION_REFUSALS: Record<string, string> = {
  'features.diagnosticCandidate':
    'The candidate depends on observations after the decision (a diagnostic): evaluate its predictor variant.',
};

export interface EvaluationOutcome {
  /** `info` = a typed refusal: the engine's answer, not a failure. */
  tone: 'ok' | 'warn' | 'bad' | 'info';
  text: string;
  /** The typed refusal reason (`features.diagnosticCandidate`), when refused. */
  refusal: string | null;
  /** The evaluation the engine stored (queued, or refused and kept as `Refused`); null for data 0. */
  evaluationId: number | null;
}

/**
 * The answer to `POST features/evaluations` (feat/ri f70d554c1): `00` = queued; a typed refusal is a REFUSAL envelope
 * (`status:false`, `-11`, data = the stored evaluation id, message `<reason>: <text>`) and is shown as one, in the engine's
 * words; any other `-11` / `-14` (data 0) is a plain refusal; `-202-approval` is pending.
 */
export function evaluationOutcome(
  r:
    | {
        status?: boolean;
        responseCode?: string | null;
        message?: string | null;
        data?: number | null;
      }
    | null
    | undefined,
): EvaluationOutcome {
  const message = (r?.message ?? '').trim();
  const id = typeof r?.data === 'number' && r.data > 0 ? r.data : null;
  if (r?.status) {
    const m = message || 'Evaluation Queued';
    return {
      tone: 'ok',
      text: id ? `${m} (evaluation #${id})` : m,
      refusal: null,
      evaluationId: id,
    };
  }
  if (r?.responseCode === '-202-approval')
    return {
      tone: 'warn',
      text: message || 'Sent for approval.',
      refusal: null,
      evaluationId: null,
    };
  const typed = /^([a-z]+\.[A-Za-z]+):\s*(.*)$/s.exec(message);
  if (r?.responseCode === '-11' && typed) {
    const text = typed[2] || EVALUATION_REFUSALS[typed[1]] || message;
    // A typed refusal is the engine's ANSWER (stored as a Refused evaluation), not a failure: info, never red.
    return {
      tone: 'info',
      text: `Refused (${typed[1]}): ${text}${id ? ` — recorded as evaluation #${id}` : ''}`,
      refusal: typed[1],
      evaluationId: id,
    };
  }
  return {
    tone: 'bad',
    text: message || 'The engine refused the evaluation.',
    refusal: null,
    evaluationId: null,
  };
}

/** The declare answer states the timing class the code decided. */
export function declareNotice(
  message: string | null | undefined,
  id: number | null,
): { tone: 'ok' | 'warn'; text: string } {
  const m = (message ?? '').trim() || 'Declared.';
  return { tone: /diagnostic/i.test(m) ? 'warn' : 'ok', text: id ? `${m} (entry #${id})` : m };
}

export const REBUILD_WORD = 'REBUILD';

/** The console area (`/strategy-intelligence/features`). */
export const FC_AREA = '/strategy-intelligence/features';
