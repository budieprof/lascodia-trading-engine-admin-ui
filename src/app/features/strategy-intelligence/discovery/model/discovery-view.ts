/**
 * SX-1 discovery views on the research kit (docs/design/research-ui-kit.md): ONE resource renderer (compute / tokens /
 * trials / buckets, each labelled with its unit, whole counts without decimals), ONE tone resolver per discovery enum
 * (kit tones only — a refusal or a ruled-out idea is a RESULT, info, never red), friendly labels for the engine's enum
 * names, the budget-use chart per resource, the finished months a report can be regenerated for, the answer to
 * `POST reports/generate` classified (-202 approval / -409 / step-up told apart) and the list query string (read AND
 * written). Pure: specs drive it. Nothing here computes a budget, a headroom or a decision — the engine's numbers are
 * shown as sent; sums say what they are summed over.
 */
import type { ParamMap } from '@angular/router';

import { isStepUpError } from '@core/auth/auth.service';
import type { ResponseData } from '@core/api/api.types';
import {
  NOT_SENT,
  duration,
  num,
  ratioPct,
  spaced,
  verdictState,
  type RkChartTable,
  type RkState,
} from '@shared/components/research-kit';
import { writeFailure } from '@features/research-studio/model/panel-state';

import type { DiscoveryReportSummary, DiscoveryResource } from '../types/discovery.types';

// ── One resource renderer ──

export type ResourceKey = keyof DiscoveryResource;

export interface ResourceDef {
  readonly key: ResourceKey;
  /** Column / tile label. */
  readonly label: string;
  /** The unit word after a whole count ('' for compute: the duration carries its own units). */
  readonly unit: string;
  /** The unit for exactly one ("1 trial"). */
  readonly one: string;
  /** What the resource is, for a tooltip. */
  readonly hint: string;
}

export const RESOURCES: readonly ResourceDef[] = [
  { key: 'computeSeconds', label: 'Compute', unit: '', one: '', hint: 'Compute time (s, min, h)' },
  {
    key: 'llmTokens',
    label: 'Tokens',
    unit: 'tokens',
    one: 'token',
    hint: 'Language-model tokens',
  },
  {
    key: 'trials',
    label: 'Trials',
    unit: 'trials',
    one: 'trial',
    hint: 'Backtest / evaluation trials',
  },
  {
    key: 'exposureBuckets',
    label: 'Buckets',
    unit: 'buckets',
    one: 'bucket',
    hint: 'History buckets exposed (instrument × month)',
  },
];

export function resourceValue(
  r: DiscoveryResource | null | undefined,
  key: ResourceKey,
): number | null {
  const v = r ? r[key] : null;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** The figure alone: "1 h 23 min" for compute, "12,000" for a whole count (never "12,000.00"); "—" when not sent. */
export function resourceFigure(key: ResourceKey, v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return NOT_SENT;
  if (key === 'computeSeconds') return v < 0 ? `−${duration(-v)}` : duration(v);
  return v < 0 ? `−${num(-v, 0)}` : num(v, 0);
}

/** The figure with its unit: "1 h 23 min", "12,000 tokens", "4 trials". */
export function resourceCell(key: ResourceKey, v: number | null | undefined): string {
  const f = resourceFigure(key, v);
  const unit = resourceUnit(key, v);
  return f === NOT_SENT || !unit ? f : `${f} ${unit}`;
}

/** The unit word for a value: "trial" for exactly one, else "trials"; '' for compute. */
export function resourceUnit(key: ResourceKey, v: number | null | undefined): string {
  const d = RESOURCES.find((x) => x.key === key);
  if (!d) return '';
  return v === 1 ? d.one : d.unit;
}

/** Screen-reader / tooltip sentence of all four resources ("1 h 23 min · 12,000 tokens · 4 trials · 3 buckets"). */
export function resourceSentence(r: DiscoveryResource | null | undefined): string {
  if (!r) return NOT_SENT;
  return RESOURCES.map((d) => resourceCell(d.key, resourceValue(r, d.key))).join(' · ');
}

/** The resources whose headroom is at or below zero — named, so "exhausted" says WHICH. */
export function exhaustedResources(headroom: DiscoveryResource | null | undefined): string[] {
  if (!headroom) return [];
  return RESOURCES.filter((d) => (resourceValue(headroom, d.key) ?? 1) <= 0).map((d) =>
    d.label.toLowerCase(),
  );
}

/** "25 %" of allotted, "—" when nothing is allotted (never 0 %). */
export function usedPct(
  charged: DiscoveryResource | null | undefined,
  allotted: DiscoveryResource | null | undefined,
  key: ResourceKey,
): string {
  return ratioPct(resourceValue(charged, key), resourceValue(allotted, key));
}

export function sumResources(
  rows: readonly (DiscoveryResource | null | undefined)[],
): DiscoveryResource {
  const out: DiscoveryResource = { computeSeconds: 0, llmTokens: 0, trials: 0, exposureBuckets: 0 };
  for (const r of rows) for (const d of RESOURCES) out[d.key] += resourceValue(r, d.key) ?? 0;
  return out;
}

// ── Budget use per queue (charged | open reserved | headroom of allotted), one chart per resource ──

export interface BudgetUseRow {
  readonly queue: string;
  readonly allotted: DiscoveryResource;
  readonly charged: DiscoveryResource;
  readonly openReserved: DiscoveryResource;
  readonly headroom: DiscoveryResource;
}

export interface BudgetChart {
  readonly key: ResourceKey;
  readonly title: string;
  readonly unit: string;
  /** Raw ECharts option (the page styles it with `rkStyleChart`). */
  readonly option: Record<string, unknown>;
  readonly table: RkChartTable;
  /** The empty sentence, or null when there is something to draw. */
  readonly empty: string | null;
  readonly alt: string;
}

/** Compute is drawn in the largest unit that keeps the bars readable; counts are drawn as sent. */
function computeScale(max: number): { div: number; unit: string } {
  if (max >= 3600 * 2) return { div: 3600, unit: 'hours' };
  if (max >= 120) return { div: 60, unit: 'minutes' };
  return { div: 1, unit: 'seconds' };
}

export function budgetCharts(rows: readonly BudgetUseRow[]): BudgetChart[] {
  return RESOURCES.map((d) => {
    const v = (r: DiscoveryResource) => resourceValue(r, d.key) ?? 0;
    const max = Math.max(0, ...rows.map((r) => v(r.allotted)));
    const scale = d.key === 'computeSeconds' ? computeScale(max) : { div: 1, unit: d.unit };
    const val = (n: number) => Math.round((n / scale.div) * 100) / 100;
    const queues = rows.map((r) => r.queue);
    const series = [
      { name: 'Charged', data: rows.map((r) => val(v(r.charged))) },
      { name: 'Open reserved', data: rows.map((r) => val(v(r.openReserved))) },
      { name: 'Headroom', data: rows.map((r) => val(v(r.headroom))) },
    ];
    const nothing =
      !rows.length ||
      rows.every((r) => v(r.allotted) === 0 && v(r.charged) === 0 && v(r.openReserved) === 0);
    const unitWord = scale.unit;
    return {
      key: d.key,
      title: `${d.label}: charged, open reserved and headroom of the allotment`,
      unit: unitWord,
      option: {
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          valueFormatter: (x: unknown) =>
            typeof x === 'number' ? `${x.toLocaleString('en-GB')} ${unitWord}` : String(x),
        },
        legend: { data: series.map((s) => s.name) },
        xAxis: { type: 'value' },
        yAxis: { type: 'category', data: queues, inverse: true },
        series: series.map((s) => ({
          type: 'bar',
          stack: 'allotment',
          name: s.name,
          data: s.data,
        })),
      },
      table: {
        columns: ['Queue', 'Charged', 'Open reserved', 'Headroom', 'Allotted', 'Used of allotted'],
        rows: rows.map((r) => [
          r.queue,
          resourceCell(d.key, v(r.charged)),
          resourceCell(d.key, v(r.openReserved)),
          resourceCell(d.key, v(r.headroom)),
          resourceCell(d.key, v(r.allotted)),
          usedPct(r.charged, r.allotted, d.key),
        ]),
      },
      empty: nothing
        ? `Nothing was allotted or charged for ${d.label.toLowerCase()} in any queue.`
        : null,
      alt: rows
        .map(
          (r) =>
            `${r.queue}: charged ${resourceCell(d.key, v(r.charged))}, reserved ${resourceCell(d.key, v(r.openReserved))}, headroom ${resourceCell(d.key, v(r.headroom))} of ${resourceCell(d.key, v(r.allotted))}`,
        )
        .join('; '),
    };
  });
}

// ── One tone resolver per discovery enum (kit tones only) ──

export function admissionState(decision: string | null | undefined): RkState {
  switch (decision) {
    case 'Admitted':
      return { tone: 'ok', label: 'Admitted' };
    case 'Refused':
      return {
        tone: 'info',
        label: 'Refused',
        hint: 'A result: the queue rule refused it. A refusal at framing created no question and spent nothing.',
      };
    default:
      return { tone: 'neutral', label: decision ? spaced(decision) : 'No decision' };
  }
}

export const WOULD_REFUSE: RkState = {
  tone: 'warn',
  label: 'Would refuse (Report mode)',
  hint: 'Report mode recorded what Enforce would refuse and let it through.',
};

export function reservationState(s: string | null | undefined): RkState {
  switch (s) {
    case 'Reserved':
      return {
        tone: 'info',
        label: 'Reserved',
        hint: 'Held on the queue until the investigation ends.',
      };
    case 'Settled':
      return {
        tone: 'ok',
        label: 'Settled',
        hint: 'The investigation ended; the reservation was settled.',
      };
    case 'None':
      return { tone: 'neutral', label: 'None', hint: 'Nothing reserved.' };
    default:
      return { tone: 'neutral', label: s ? spaced(s) : 'Not sent' };
  }
}

export const OUTCOME_LABEL: Readonly<Record<string, string>> = {
  Supported: 'Supported',
  RuledOut: 'Ruled out',
  Inconclusive: 'Inconclusive',
  NoDecisionChange: 'No decision change',
  Unanswerable: 'Unanswerable',
  Stopped: 'Stopped',
  Refused: 'Refused',
  ConfirmationRequested: 'Confirmation requested',
  Amended: 'Amended',
};

export function outcomeLabel(kind: string | null | undefined): string {
  return kind ? (OUTCOME_LABEL[kind] ?? spaced(kind)) : 'Not sent';
}

/** Negative and inconclusive results are valid outcomes: never red. Stopped / Refused are neutral everywhere. */
export function outcomeState(kind: string | null | undefined): RkState {
  const label = outcomeLabel(kind);
  switch (kind) {
    case 'Supported':
    case 'ConfirmationRequested':
      return { tone: 'ok', label };
    case 'RuledOut':
      return {
        tone: 'info',
        label,
        hint: 'A result: the idea was ruled out and the finding kept.',
      };
    case 'Amended':
      return { tone: 'info', label };
    case 'Inconclusive':
      return { tone: 'warn', label, hint: 'Kept: the evidence did not decide it.' };
    default:
      return { tone: 'neutral', label };
  }
}

/** An RI evidence state (RejectedInScope, Inconclusive …) through the kit's verdict resolver. */
export function evidenceState(v: string | null | undefined): RkState | null {
  return v ? verdictState(v) : null;
}

export const REOPEN_LABEL: Readonly<Record<string, string>> = {
  Reopened: 'Reopened',
  NotMaterial: 'Not material',
  AlreadyOpen: 'Already open',
  AlreadyRevisited: 'Already revisited',
};

export function reopenState(d: string | null | undefined): RkState {
  const label = d ? (REOPEN_LABEL[d] ?? spaced(d)) : 'Not sent';
  switch (d) {
    case 'Reopened':
      return { tone: 'info', label, hint: 'One new Revisit investigation was queued.' };
    case 'NotMaterial':
      return {
        tone: 'info',
        label,
        hint: 'A result: the correction did not touch the deciding finding.',
      };
    default:
      return { tone: 'neutral', label };
  }
}

export const CHARGE_SOURCE_LABEL: Readonly<Record<string, string>> = {
  Exposure: 'Exposure ledger',
  Budget: 'Mandate budget',
  RefusedAttempt: 'Refused attempt',
};

export function chargeSourceLabel(k: string | null | undefined): string {
  return k ? (CHARGE_SOURCE_LABEL[k] ?? spaced(k)) : 'Not sent';
}

export const SOURCE_LABEL: Readonly<Record<string, string>> = {
  Framing: 'Framing',
  Ranking: 'Ranking',
  Reopen: 'Reopen',
};

export function basisState(verified: boolean): RkState {
  return verified
    ? { tone: 'ok', label: 'Verified' }
    : { tone: 'neutral', label: 'Failed', hint: 'This basis was not verified.' };
}

/** Short basis names; the engine's full rule stays as the hint. */
export const BASIS_SHORT: Readonly<Record<string, string>> = {
  newData: 'New data',
  correctedAssumption: 'Corrected assumption',
  materialControl: 'Different control',
};

export function modeHint(mode: string | null | undefined): string {
  return mode === 'Report'
    ? 'Report mode: records what Enforce would refuse; nothing is refused.'
    : mode === 'Enforce'
      ? 'Enforce: refused revisits and over-budget dispatches are refused.'
      : '';
}

// ── Months ──

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "2026-11" → "November 2026"; the key itself when it is not a month. */
export function monthName(key: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})$/.exec(key ?? '');
  if (!m) return key ?? NOT_SENT;
  const i = Number(m[2]) - 1;
  return i >= 0 && i < 12 ? `${MONTH_NAMES[i]} ${m[1]}` : (key ?? NOT_SENT);
}

/** The finished months (UTC), newest first: only these can be regenerated (the engine refuses the month to date). */
export function finishedMonths(now: number = Date.now(), count = 24): string[] {
  const d = new Date(now);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth(); // 0-based current month → the previous month is the newest finished one
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    m -= 1;
    if (m < 0) {
      m = 11;
      y -= 1;
    }
    out.push(`${y}-${String(m + 1).padStart(2, '0')}`);
  }
  return out;
}

// ── POST reports/generate, classified ──

export type GenerateOutcome =
  | { kind: 'done'; text: string; summary: DiscoveryReportSummary }
  | { kind: 'pending'; text: string }
  | { kind: 'conflict'; text: string }
  | { kind: 'stepUp'; text: string }
  | { kind: 'refused'; text: string };

export const STEP_UP_TEXT =
  'This needs a fresh sign-in with your second factor. The console is taking you there; the regeneration is offered again when you come back.';

export function generateAnswer(
  r: ResponseData<DiscoveryReportSummary> | null | undefined,
  month: string,
): GenerateOutcome {
  const m = (r?.message ?? '').trim();
  if (r?.status && r.data)
    return {
      kind: 'done',
      text: `${m || 'Report generated.'} ${month} is at version ${r.data.version}.`,
      summary: r.data,
    };
  if (r?.responseCode === '-202-approval')
    return { kind: 'pending', text: m || 'Sent for approval: a second person must approve it.' };
  if (r?.responseCode === '-409')
    return {
      kind: 'conflict',
      text: `${m || 'Another regeneration of this month ran at the same time.'} The list was read again: check the newest version before regenerating again.`,
    };
  return { kind: 'refused', text: m || 'The engine refused to generate the report.' };
}

export function generateFailure(e: unknown): GenerateOutcome {
  if (isStepUpError(e)) return { kind: 'stepUp', text: STEP_UP_TEXT };
  const status = (e as { status?: number } | null)?.status;
  const body = (e as { error?: { message?: unknown } } | null)?.error;
  if (status === 409)
    return {
      kind: 'conflict',
      text: `${(typeof body?.message === 'string' && body.message) || 'Another regeneration of this month ran at the same time.'} The list was read again: check the newest version before regenerating again.`,
    };
  return {
    kind: 'refused',
    text: writeFailure(e, 'The engine refused to generate the report.').message,
  };
}

// ── The list query string (read AND written; defaults are left out so a bare tab URL stays bare) ──

export type QueryValue = string | number | boolean | null | undefined;

/** Query params with the defaults dropped (empty, false, page 1). */
export function cleanQuery(q: Record<string, QueryValue>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(q)) {
    if (v === null || v === undefined || v === '' || v === false) out[k] = null;
    else if (k === 'page' && Number(v) <= 1) out[k] = null;
    else out[k] = String(v);
  }
  return out;
}

/** A stable key of the params a page reads, to tell its own navigation from a new one. */
export function queryKey(map: ParamMap | null | undefined, keys: readonly string[]): string {
  return keys.map((k) => `${k}=${map?.get(k) ?? ''}`).join('&');
}

export function keyOf(q: Record<string, string | null>, keys: readonly string[]): string {
  return keys.map((k) => `${k}=${q[k] ?? ''}`).join('&');
}

/** `?page=` → a page number ≥ 1. */
export function pageOf(v: string | null | undefined): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/** An ISO instant from the URL → the value of a `datetime-local` input read as UTC ("2026-12-01T00:00"). */
export function asOfInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 16);
}
