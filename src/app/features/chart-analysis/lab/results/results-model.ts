/**
 * P2-C · laboratory results on the chart (plan `docs/chart-impl/P2-PLAN.md` §4 P2-C). Pure: specs drive it.
 *
 * Everything here maps the engine's records as sent (`AlphaLabAttributionDto`, `AlphaLabTrialDto`, `LabFirstLoss`) to
 * display values and to chart marks. Nothing is evaluated: no share, value, residual or count is computed here — the
 * geometry is the engine's own instants, clipped at the information cut.
 */
import {
  attributionOf,
  firstLossOf,
  jsonOf,
  numOf,
  pick,
  strOf,
} from '@features/research-studio/laboratory/model/lab-wire';
import type {
  LabAttributionWire,
  LabInvestigation,
  LabShare,
} from '@features/research-studio/laboratory/types/lab.types';

import type { ChartSelection, ChartViewportTarget } from '../chart-lab.contracts';

/** Every record shown here was run on a seen window: never a confirmation or holdout window. */
export const DEVELOPMENT_DATA = 'development data';

export const AL2_WAITING = "Not available yet: waits for the laboratory's scanner (AL-2)";

export const EMPTY_TEXT = 'Explain a window from the Laboratory tab';

/** An engine instant (ISO, zone written or implied UTC) as epoch ms; null when absent or unreadable. */
export function utcMs(v: unknown): number | null {
  const s = strOf(v);
  if (!s) return null;
  const zoned = /[zZ]$|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z';
  const ms = Date.parse(zoned);
  return Number.isFinite(ms) ? ms : null;
}

/** "2026-12-20 10:00 UTC" (the zone is always written). */
export function utcText(ms: number | null): string {
  if (ms === null) return 'not sent';
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

// ── the attribution, as sent ──

export interface ChainTick {
  atMs: number;
  label: string;
  detail: string | null;
}

export interface ResultsFirstLoss {
  stage: string;
  rule: string | null;
  responsibleStep: string | null;
  atMs: number | null;
  firstDivergenceLabel: string | null;
  fillDivergenceCause: string | null;
  opportunityId: string | null;
  chain: ChainTick[];
  residual: number | null;
  residualExplained: boolean | null;
  unmatchedLabels: string[];
  /** The engine's trace-basis sentence (`FirstLossAnalyzer.TraceBasis`), shown beside the mark as sent. */
  trace: string | null;
}

export interface HiddenSection {
  name: string;
  /** "hidden: needs smx.read" — the engine's `hiddenReason` when it sent one. */
  text: string;
}

export interface ResultsAttribution {
  id: number;
  investigationId: number | null;
  status: string | null;
  subjectKind: string | null;
  subjectId: number | null;
  symbol: string;
  timeframe: string;
  fromMs: number | null;
  toMs: number | null;
  familyKey: string | null;
  lossStage: string | null;
  idealisedValue: number | null;
  realisticValue: number | null;
  method: string | null;
  shares: LabShare[];
  /** The shares document as the engine sent it (shown when it has no `shares` list the console can read). */
  sharesRaw: string | null;
  total: number | null;
  interactionResidual: number | null;
  efficiencyError: number | null;
  opportunityCount: number | null;
  trialCount: number | null;
  computeSeconds: number | null;
  firstLoss: ResultsFirstLoss | null;
  hidden: HiddenSection[];
  refusal: { code: string | null; reason: string } | null;
  completedAtMs: number | null;
}

/** The source permission behind each composed section (engine `AlphaLabAttributionSections`). */
export const SECTION_PERMISSION: Readonly<Record<string, string>> = {
  executionchains: 'smx.read',
  crossinvestigation: 'smx.read',
  portfoliodivergences: 'portfolio.read',
  portfoliodivergenceids: 'portfolio.read',
  sdcomparison: 'sd.read',
};

export const SECTION_LABEL: Readonly<Record<string, string>> = {
  executionchains: 'Execution chains',
  crossinvestigation: 'Cross-investigation',
  portfoliodivergences: 'Portfolio divergences',
  portfoliodivergenceids: 'Portfolio divergences',
  sdcomparison: 'Discovery trade comparison',
};

/** `hiddenSections` worded per section: "hidden: needs smx.read" (the engine's own reason first). */
export function hiddenSectionsOf(names: readonly string[], links: unknown): HiddenSection[] {
  const out: HiddenSection[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const section = pick(jsonOf(links), name);
    const reason = strOf(pick(section, 'hiddenReason'));
    const permission = SECTION_PERMISSION[key];
    const needs = reason ?? (permission ? `needs ${permission}` : 'not visible to you');
    out.push({ name: SECTION_LABEL[key] ?? name, text: `hidden: ${needs}` });
  }
  return out;
}

function chainOf(v: unknown): ChainTick[] {
  const fl = jsonOf(v);
  const raw = pick(fl, 'chain');
  const mapped = firstLossOf(fl)?.chain ?? [];
  if (!Array.isArray(raw)) return [];
  const out: ChainTick[] = [];
  mapped.forEach((c, i) => {
    const atMs = utcMs(c.atUtc ?? pick(raw[i], 'atUtc'));
    if (atMs !== null) out.push({ atMs, label: c.label, detail: c.detail });
  });
  return out;
}

/** `GET alpha-lab/attributions/{id}` (raw `AlphaLabAttributionDto`) for the Results tab. */
export function resultsAttributionOf(w: Record<string, unknown>): ResultsAttribution {
  const v = attributionOf(w as LabAttributionWire);
  const flRaw = w['firstLoss'] ?? w['firstLossJson'];
  const fl = v.firstLoss;
  const sharesDoc = jsonOf(w['shares'] ?? w['sharesJson']);
  const hiddenNames = Array.isArray(w['hiddenSections'])
    ? (w['hiddenSections'] as unknown[]).map(strOf).filter((s): s is string => !!s)
    : [];
  return {
    id: v.attributionId,
    investigationId: v.investigationId,
    status: v.status,
    subjectKind: strOf(w['subjectKind']),
    subjectId: numOf(w['subjectId']),
    symbol: (strOf(w['symbol']) ?? '').toUpperCase(),
    timeframe: (strOf(w['timeframe']) ?? '').toUpperCase(),
    fromMs: utcMs(w['windowFromUtc']),
    toMs: utcMs(w['windowToUtc']),
    familyKey: strOf(w['familyKey']),
    lossStage: strOf(w['lossStage']) ?? fl?.stage ?? null,
    idealisedValue: v.idealisedValue,
    realisticValue: v.realisticValue,
    method: v.method,
    shares: v.shares,
    sharesRaw: v.shares.length === 0 && sharesDoc !== null ? JSON.stringify(sharesDoc) : null,
    total: v.total,
    interactionResidual: v.interactionResidual,
    efficiencyError: v.efficiencyError,
    opportunityCount: v.opportunityCount,
    trialCount: numOf(w['trialCount']),
    computeSeconds: numOf(w['computeSeconds']),
    firstLoss: fl
      ? {
          stage: fl.stage,
          rule: fl.rule,
          responsibleStep: fl.responsibleStep,
          atMs: utcMs(fl.firstFillDivergenceUtc),
          firstDivergenceLabel: fl.firstDivergenceLabel,
          fillDivergenceCause: fl.fillDivergenceCause,
          opportunityId: fl.opportunityId,
          chain: chainOf(flRaw),
          residual: fl.residual,
          residualExplained: fl.residualExplained,
          unmatchedLabels: fl.unmatchedLabels,
          trace: fl.trace,
        }
      : null,
    hidden: hiddenSectionsOf(hiddenNames, w['links']),
    refusal: v.refusal,
    completedAtMs: utcMs(w['completedAtUtc']),
  };
}

// ── trials, as sent ──

export interface ResultsTrial {
  id: number;
  kind: string | null;
  symbol: string;
  timeframe: string;
  fromMs: number | null;
  toMs: number | null;
  purpose: string | null;
  familyKey: string | null;
  outcomeFamily: string | null;
  tradeCount: number | null;
  measuredValueR: number | null;
  failure: string | null;
  ledgerState: string | null;
  recordedAtMs: number | null;
}

/** One `AlphaLabTrialDto` (raw: the console's mapped trial drops `tradeCount`). */
export function resultsTrialOf(w: Record<string, unknown>): ResultsTrial {
  return {
    id: numOf(w['id'] ?? w['trialId']) ?? 0,
    kind: strOf(w['kind']),
    symbol: (strOf(w['symbol']) ?? '').toUpperCase(),
    timeframe: (strOf(w['timeframe']) ?? '').toUpperCase(),
    fromMs: utcMs(w['fromUtc']),
    toMs: utcMs(w['toUtc']),
    purpose: strOf(w['purpose']),
    familyKey: strOf(w['familyKey']),
    outcomeFamily: strOf(w['outcomeFamily']),
    tradeCount: numOf(w['tradeCount']),
    measuredValueR: numOf(w['measuredValueR']),
    failure: strOf(w['failure']),
    ledgerState: strOf(w['ledgerState']),
    recordedAtMs: utcMs(w['recordedAtUtc']),
  };
}

// ── the geometry: records + cut → marks (C-1, C-2) ──

export interface WindowBand {
  fromMs: number;
  toMs: number;
  /** True when the band was cut at the information cut. */
  clipped: boolean;
  label: string;
}

export interface LossMark {
  atMs: number;
  label: string;
}

export interface ResultMarks {
  attributionBand: WindowBand | null;
  firstLoss: LossMark | null;
  ticks: ChainTick[];
  trialBands: (WindowBand & { trialId: number })[];
  /** Trials on another symbol: listed with "Go to", never drawn. */
  elsewhere: ResultsTrial[];
  /** What the cut hid, worded (empty when nothing was hidden). */
  hiddenByCut: string[];
}

export interface MarksInput {
  attribution: ResultsAttribution | null;
  trials: readonly ResultsTrial[];
  chartSymbol: string;
  /** The information cut (replay head, or a read-only selection's clock); null = none. */
  cutMs: number | null;
}

export const NO_MARKS: ResultMarks = {
  attributionBand: null,
  firstLoss: null,
  ticks: [],
  trialBands: [],
  elsewhere: [],
  hiddenByCut: [],
};

function band(
  fromMs: number | null,
  toMs: number | null,
  cutMs: number | null,
  label: string,
): WindowBand | 'after-cut' | null {
  if (fromMs === null || toMs === null || toMs <= fromMs) return null;
  if (cutMs === null) return { fromMs, toMs, clipped: false, label };
  if (fromMs >= cutMs) return 'after-cut';
  return toMs > cutMs
    ? { fromMs, toMs: cutMs, clipped: true, label }
    : { fromMs, toMs, clipped: false, label };
}

/** The first-loss mark's text: the responsible step, then the first divergence's label (as sent). */
export function lossLabel(fl: ResultsFirstLoss): string {
  const parts = [fl.responsibleStep, fl.firstDivergenceLabel].filter((s): s is string => !!s);
  return parts.length ? parts.join(' · ') : 'First fill divergence';
}

/**
 * The marks to draw. Only records on the chart's symbol are drawn; nothing at or after the cut is drawn (a window that
 * crosses it is clipped to it). Times are the engine's, untouched.
 */
export function resultMarks(i: MarksInput): ResultMarks {
  const symbol = i.chartSymbol.toUpperCase();
  const cut = i.cutMs;
  const hiddenByCut: string[] = [];
  let attributionBand: WindowBand | null = null;
  let firstLoss: LossMark | null = null;
  let ticks: ChainTick[] = [];
  const a = i.attribution;
  if (a && a.symbol === symbol) {
    const b = band(a.fromMs, a.toMs, cut, `Attribution #${a.id} · ${DEVELOPMENT_DATA}`);
    if (b === 'after-cut') hiddenByCut.push('the attribution window');
    else attributionBand = b;
    const fl = a.firstLoss;
    if (fl?.atMs !== null && fl?.atMs !== undefined) {
      if (cut !== null && fl.atMs > cut) hiddenByCut.push('the first-loss mark');
      else firstLoss = { atMs: fl.atMs, label: lossLabel(fl) };
    }
    if (fl) {
      ticks = fl.chain.filter((t) => cut === null || t.atMs <= cut);
      const dropped = fl.chain.length - ticks.length;
      if (dropped > 0) hiddenByCut.push(`${dropped} chain step${dropped === 1 ? '' : 's'}`);
    }
  }
  const trialBands: ResultMarks['trialBands'] = [];
  const elsewhere: ResultsTrial[] = [];
  let trialsAfter = 0;
  for (const t of i.trials) {
    if (t.symbol !== symbol) {
      elsewhere.push(t);
      continue;
    }
    const trades = t.tradeCount === null ? 'trades not sent' : `${t.tradeCount} trades`;
    const b = band(t.fromMs, t.toMs, cut, `Trial #${t.id} · ${trades}`);
    if (b === 'after-cut') trialsAfter++;
    else if (b) trialBands.push({ ...b, trialId: t.id });
  }
  if (trialsAfter > 0)
    hiddenByCut.push(`${trialsAfter} trial window${trialsAfter === 1 ? '' : 's'}`);
  return { attributionBand, firstLoss, ticks, trialBands, elsewhere, hiddenByCut };
}

export function hasMarks(m: ResultMarks): boolean {
  return !!(m.attributionBand || m.firstLoss || m.ticks.length || m.trialBands.length);
}

/** The information cut: the replay head, and a read-only selection's clock (the earlier wins). */
export function cutOf(
  replayHeadMs: number | null,
  selection: ChartSelection | null,
  readOnly: boolean,
): number | null {
  const sel = readOnly && selection ? selection.clockCutoffMs : null;
  if (replayHeadMs === null) return sel;
  return sel === null ? replayHeadMs : Math.min(replayHeadMs, sel);
}

// ── return to viewport (C-3) ──

export function attributionTarget(a: ResultsAttribution): ChartViewportTarget | null {
  if (!a.symbol || a.fromMs === null || a.toMs === null) return null;
  return {
    symbol: a.symbol,
    timeframe: a.timeframe,
    fromMs: a.fromMs,
    toMs: a.toMs,
    focusMs: a.firstLoss?.atMs ?? null,
    label: `Attribution #${a.id} (${DEVELOPMENT_DATA})`,
  };
}

export function trialTarget(t: ResultsTrial): ChartViewportTarget | null {
  if (!t.symbol || t.fromMs === null || t.toMs === null) return null;
  return {
    symbol: t.symbol,
    timeframe: t.timeframe,
    fromMs: t.fromMs,
    toMs: t.toMs,
    focusMs: null,
    label: `Trial #${t.id} (${DEVELOPMENT_DATA})`,
  };
}

export function selectionTarget(s: ChartSelection): ChartViewportTarget {
  return {
    symbol: s.symbol,
    timeframe: s.timeframe,
    fromMs: s.fromMs,
    toMs: s.toMs,
    focusMs: null,
    label: `Selection ${s.digest} (${DEVELOPMENT_DATA})`,
  };
}

// ── links ──

export interface RecordLink {
  label: string;
  /** Router commands; null when there is no record to open (the text says why). */
  link: (string | number)[] | null;
  text: string;
}

function linkStateText(state: string, what: string): string {
  if (state === 'withheld') return `${what}: withheld from you`;
  if (state === 'none') return `${what}: none yet`;
  return `${what}: not sent`;
}

/** The investigation's finding, stop record and closest prior, linked when present, worded when not. */
export function investigationLinks(inv: LabInvestigation): RecordLink[] {
  const out: RecordLink[] = [];
  out.push(
    inv.finding.id !== null
      ? {
          label: 'Finding',
          link: ['/research-studio/intelligence/findings', inv.finding.id],
          text: `Finding #${inv.finding.id}`,
        }
      : { label: 'Finding', link: null, text: linkStateText(inv.finding.state, 'Finding') },
  );
  out.push(
    inv.stop.id !== null
      ? {
          label: 'Stop record',
          link: ['/research-studio/intelligence/stops', inv.stop.id],
          text: `Stop record #${inv.stop.id}`,
        }
      : { label: 'Stop record', link: null, text: linkStateText(inv.stop.state, 'Stop record') },
  );
  const p = inv.closestPrior;
  if (p.findingId !== null)
    out.push({
      label: 'Closest prior',
      link: ['/research-studio/intelligence/findings', p.findingId],
      text: `Closest prior: finding #${p.findingId}${p.summary ? ` · ${p.summary}` : ''}`,
    });
  else
    out.push({
      label: 'Closest prior',
      link: null,
      text:
        p.state === 'Fresh'
          ? 'Closest prior: none found (fresh question)'
          : p.state === 'None'
            ? 'Closest prior: no check stored'
            : 'Closest prior: not sent',
    });
  return out;
}

export function labInvestigationLink(id: number): (string | number)[] {
  return ['/research-studio/lab/investigations', id];
}

/** An attribution opens on its investigation's attribution tab; without one, the laboratory's home. */
export function labAttributionLink(a: ResultsAttribution): (string | number)[] {
  return a.investigationId !== null
    ? ['/research-studio/lab/investigations', a.investigationId, 'attribution']
    : ['/research-studio/lab'];
}

// ── redacted snapshot (C-5) ──

export interface SnapshotCaptionInput {
  symbol: string;
  timeframe: string;
  fromMs: number | null;
  toMs: number | null;
  investigationId: number | null;
  attributionId: number | null;
  nowMs: number;
}

/**
 * The caption's fields, in order. Built from these fields ONLY: no account id, login, balance, P&L or position size
 * can reach it (the spec asserts the exact keys).
 */
export function snapshotCaption(i: SnapshotCaptionInput): [string, string][] {
  return [
    ['Symbol', i.symbol || 'not set'],
    ['Timeframe', i.timeframe || 'no laboratory timeframe'],
    [
      'Window',
      i.fromMs !== null && i.toMs !== null
        ? `${utcText(i.fromMs)} → ${utcText(i.toMs)}`
        : 'not set',
    ],
    ['Investigation', i.investigationId !== null ? `#${i.investigationId}` : 'none'],
    ['Attribution', i.attributionId !== null ? `#${i.attributionId}` : 'none'],
    ['Taken', utcText(i.nowMs)],
    ['Data', DEVELOPMENT_DATA],
  ];
}

export function captionText(fields: readonly [string, string][]): string {
  return fields.map(([k, v]) => `${k}: ${v}`).join('  ·  ');
}

export function snapshotFileName(i: SnapshotCaptionInput): string {
  const stamp = new Date(i.nowMs).toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const ids = [
    i.investigationId !== null ? `inv${i.investigationId}` : null,
    i.attributionId !== null ? `attr${i.attributionId}` : null,
  ]
    .filter(Boolean)
    .join('-');
  return `lab-${(i.symbol || 'chart').toLowerCase()}-${ids || 'results'}-${stamp}Z.png`;
}
