import { map, of, throwError, type Observable } from 'rxjs';

import type { ResponseData, StrategyVersionDto } from '@core/api/api.types';
import type {
  ChartScriptVersionDetailDto,
  ChartScriptVersionDto,
  StrategyVersionScriptFields,
} from '@core/api/scripting.types';
import { diffInputValues, diffLines, type InputChange } from '@features/scripting/shared/text-diff';
import type { ChartScriptResult } from '../chart-script.model';

/**
 * C25: two revisions of a script side by side — the source, the inputs, the name — and, when the page holds a run of
 * each, what their outputs did differently. Reads only what the engine already keeps:
 *
 * - a "My scripts" script: `GET scripting/indicators/{id}/versions` (no sources) and `…/versions/{versionId}`;
 * - an engine strategy: `GET strategy/{id}/versions` (pre-edit snapshots, each with its script source).
 *
 * Engine gaps: runs are not stored (`scripting/run` persists nothing), so there is no run of an older revision to
 * read — a run comparison exists only for runs the page made itself; strategy versions carry no revision digest.
 * Nothing here runs a script, restores a version or writes anything. Pure apart from the readers' GETs.
 */

/** One stored revision of a script. */
export interface ScriptRevision {
  /** The version row's id (what `…/versions/{versionId}` takes). */
  versionId: number;
  versionNumber: number;
  /** The engine's digest of name + source + inputs; null when the record has none (strategy versions). */
  revision: string | null;
  name: string | null;
  /** ISO time it was recorded. */
  at: string | null;
  by: string | null;
  /** Its note or change reason. */
  note: string | null;
  /** `Saved`, `Restored`, … — or `Captured` for a strategy's pre-edit snapshot. */
  action: string;
  isCurrent: boolean;
  /** Its saved input overrides; null when none were stored. */
  inputs: Readonly<Record<string, unknown>> | null;
  /** Its source when the list carries it (strategy versions); undefined: read with {@link RevisionReader.side}. */
  source?: string | null;
}

/** One side of a comparison. */
export interface RevisionSide {
  label: string;
  name: string | null;
  /** Null: this revision has no script source (a strategy snapshot from before scripts, a DSL row). */
  source: string | null;
  inputs: Readonly<Record<string, unknown>> | null;
  revision: string | null;
  /** A run of exactly this side the page holds (the chart's own run for "On the chart now"); null: none. */
  result?: ChartScriptResult | null;
}

/** Reads a script's revisions (GETs only). */
export interface RevisionReader {
  /** What the history is ("My scripts" versions, the strategy's captured versions). */
  readonly label: string;
  list(): Observable<ScriptRevision[]>;
  side(rev: ScriptRevision): Observable<RevisionSide>;
}

export const NO_SOURCE =
  'This version has no script source (captured before the strategy had a script, or a legacy rules row).';

/** `GET scripting/indicators/{id}/versions` rows → revisions (newest first, as sent). */
export function fromChartScriptVersions(rows: readonly ChartScriptVersionDto[]): ScriptRevision[] {
  return rows.map((v) => ({
    versionId: v.id,
    versionNumber: v.versionNumber,
    revision: v.revision || null,
    name: v.name ?? null,
    at: v.createdAt ?? null,
    by: v.createdBy ?? null,
    note: v.note ?? null,
    action: v.action || 'Saved',
    isCurrent: v.isCurrent === true,
    inputs: v.inputs ?? null,
  }));
}

/** `GET strategy/{id}/versions` rows → revisions. A snapshot holds the state BEFORE the edit its reason names. */
export function fromStrategyVersions(
  rows: readonly (StrategyVersionDto & StrategyVersionScriptFields)[],
): ScriptRevision[] {
  return rows.map((v) => ({
    versionId: v.id,
    versionNumber: v.versionNumber,
    revision: null,
    name: v.name ?? null,
    at: v.capturedAt ?? null,
    by: v.createdBy ?? null,
    note: v.changeReason ?? null,
    action: 'Captured',
    isCurrent: false,
    inputs: parseInputs(v.scriptInputsJson),
    source: v.scriptSource ?? null,
  }));
}

/** Stored input overrides (JSON object text) → an object; anything else → null. */
export function parseInputs(json: string | null | undefined): Record<string, unknown> | null {
  if (!json) return null;
  try {
    const v: unknown = JSON.parse(json);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** "v3" or "v3 (current)". */
export function revisionLabel(r: ScriptRevision): string {
  return `v${r.versionNumber}${r.isCurrent ? ' (current)' : ''}`;
}

/** A "My scripts" script's history, through `ChartScriptService.versions` / `.version`. */
export function chartScriptRevisionReader(
  scripts: {
    versions(id: string): Observable<ChartScriptVersionDto[]>;
    version(id: string, versionId: number): Observable<ChartScriptVersionDetailDto>;
  },
  scriptId: string,
): RevisionReader {
  return {
    label: 'Saved versions',
    list: () => scripts.versions(scriptId).pipe(map((rows) => fromChartScriptVersions(rows ?? []))),
    side: (rev) =>
      scripts.version(scriptId, rev.versionId).pipe(
        map((d) => ({
          label: revisionLabel(rev),
          name: d.name ?? rev.name,
          source: d.pineSource ?? null,
          inputs: d.inputs ?? rev.inputs,
          revision: d.revision || rev.revision,
        })),
      ),
  };
}

/** An engine strategy's captured versions, through `StrategiesService.getVersions` (sources come in the list). */
export function strategyRevisionReader(
  strategies: {
    getVersions(
      id: number,
      limit?: number,
    ): Observable<ResponseData<(StrategyVersionDto & StrategyVersionScriptFields)[]>>;
  },
  strategyId: number,
): RevisionReader {
  return {
    label: 'Captured versions',
    list: () =>
      strategies.getVersions(strategyId, 100).pipe(
        map((res) => {
          if (!res || res.status === false)
            throw new Error(res?.message || 'The versions could not be loaded.');
          return fromStrategyVersions(res.data ?? []);
        }),
      ),
    side: (rev) =>
      rev.source === undefined
        ? throwError(() => new Error('This version carries no source.'))
        : of({
            label: revisionLabel(rev),
            name: rev.name,
            source: rev.source,
            inputs: rev.inputs,
            revision: rev.revision,
          }),
  };
}

// ── Comparing ───────────────────────────────────────────────────────────────────────────────

export interface RevisionComparison {
  sameSource: boolean;
  /** Null when a side has no source. */
  linesAdded: number | null;
  linesRemoved: number | null;
  approximate: boolean;
  inputChanges: InputChange[];
  nameChange: { before: string; after: string } | null;
  /** One sentence: what differs. */
  summary: string;
}

/** What differs between two revisions, as text. */
export function compareSides(before: RevisionSide, after: RevisionSide): RevisionComparison {
  const inputChanges = diffInputValues(before.inputs, after.inputs);
  const nb = before.name?.trim() ?? null;
  const na = after.name?.trim() ?? null;
  const nameChange = nb !== null && na !== null && nb !== na ? { before: nb, after: na } : null;
  if (before.source === null || after.source === null) {
    return {
      sameSource: false,
      linesAdded: null,
      linesRemoved: null,
      approximate: false,
      inputChanges,
      nameChange,
      summary: `${before.source === null ? before.label : after.label}: ${NO_SOURCE}`,
    };
  }
  const d = diffLines(before.source, after.source);
  const sameSource = d.added === 0 && d.removed === 0;
  const parts: string[] = [];
  parts.push(sameSource ? 'Same source' : `Source −${d.removed} +${d.added} lines`);
  parts.push(
    inputChanges.length
      ? `${inputChanges.length} input override${inputChanges.length === 1 ? ' differs' : 's differ'}`
      : 'same input overrides',
  );
  if (nameChange) parts.push('renamed');
  if (sameSource && before.revision && after.revision && before.revision !== after.revision)
    parts.push('different revisions (name or inputs)');
  return {
    sameSource,
    linesAdded: d.added,
    linesRemoved: d.removed,
    approximate: d.approximate,
    inputChanges,
    nameChange,
    summary: parts.join(' · ') + '.',
  };
}

/** How one output differs between two runs, on the bars both hold. */
export interface PlotDifference {
  title: string;
  /** Bars where the values differ, of `common`. */
  differing: number;
  common: number;
  /** First differing bar (Unix ms); null: none differ. */
  firstMs: number | null;
}

export interface MetricDifference {
  label: string;
  before: number | null;
  after: number | null;
  /** after − before; null when either is not reported. */
  delta: number | null;
}

export type RunComparison =
  | { state: 'missing'; reason: string }
  | { state: 'incomparable'; reason: string }
  | {
      state: 'compared';
      commonBars: number;
      plots: PlotDifference[];
      onlyBefore: string[];
      onlyAfter: string[];
      metrics: MetricDifference[];
    };

export const NO_STORED_RUN =
  'No run of this revision: the engine keeps no run results, so only runs made on this chart can be compared.';

const EPS = 1e-9;
function sameValue(x: number | null | undefined, y: number | null | undefined): boolean {
  const xn = x === null || x === undefined || !Number.isFinite(x);
  const yn = y === null || y === undefined || !Number.isFinite(y);
  if (xn || yn) return xn && yn;
  const diff = Math.abs((x as number) - (y as number));
  return diff <= EPS || diff <= EPS * Math.max(Math.abs(x as number), Math.abs(y as number));
}

/** Plot values and strategy figures of two runs, compared on the bars (open times) both hold. Never changes either. */
export function compareRuns(
  before: ChartScriptResult | null | undefined,
  after: ChartScriptResult | null | undefined,
): RunComparison {
  if (!before?.run || !after?.run) return { state: 'missing', reason: NO_STORED_RUN };
  const bo = before.run.outputs;
  const ao = after.run.outputs;
  if (!bo || !ao)
    return {
      state: 'incomparable',
      reason: 'A run has no outputs (it failed): there is nothing to compare.',
    };
  if (bo.bars.timeframe !== ao.bars.timeframe)
    return {
      state: 'incomparable',
      reason: `The runs were calculated on different timeframes (${bo.bars.timeframe} and ${ao.bars.timeframe}).`,
    };
  const afterSlot = new Map<number, number>();
  ao.bars.times.forEach((t, i) => afterSlot.set(t, i));
  const pairs: [number, number][] = [];
  bo.bars.times.forEach((t, i) => {
    const j = afterSlot.get(t);
    if (j !== undefined) pairs.push([i, j]);
  });
  if (!pairs.length)
    return {
      state: 'incomparable',
      reason: 'The two runs share no bar: they cover different periods.',
    };

  const titleOf = (p: { title?: string | null; plotNumber: number }) =>
    p.title?.trim() || `Plot ${p.plotNumber}`;
  // Matched by title (ids move when a plot is added above), then by position among same-titled plots.
  const keyed = (list: typeof bo.plots) => {
    const seen = new Map<string, number>();
    return list.map((p) => {
      const t = titleOf(p);
      const n = seen.get(t) ?? 0;
      seen.set(t, n + 1);
      return { key: n ? `${t}#${n + 1}` : t, title: n ? `${t} (${n + 1})` : t, p };
    });
  };
  const bk = keyed(bo.plots);
  const ak = new Map(keyed(ao.plots).map((x) => [x.key, x]));
  const plots: PlotDifference[] = [];
  const onlyBefore: string[] = [];
  for (const b of bk) {
    const a = ak.get(b.key);
    if (!a) {
      onlyBefore.push(b.title);
      continue;
    }
    ak.delete(b.key);
    let differing = 0;
    let firstMs: number | null = null;
    for (const [i, j] of pairs) {
      if (sameValue(b.p.values[i], a.p.values[j])) continue;
      differing++;
      if (firstMs === null) firstMs = bo.bars.times[i];
    }
    plots.push({ title: b.title, differing, common: pairs.length, firstMs });
  }
  const onlyAfter = [...ak.values()].map((x) => x.title);

  const metrics: MetricDifference[] = [];
  const bm = before.strategy?.metrics;
  const am = after.strategy?.metrics;
  if (bm || am) {
    const add = (label: string, x: number | null | undefined, y: number | null | undefined) => {
      const bx = typeof x === 'number' && Number.isFinite(x) ? x : null;
      const ay = typeof y === 'number' && Number.isFinite(y) ? y : null;
      metrics.push({
        label,
        before: bx,
        after: ay,
        delta: bx !== null && ay !== null ? ay - bx : null,
      });
    };
    add('Net profit', bm?.netProfit, am?.netProfit);
    add('Closed trades', bm?.totalClosedTrades, am?.totalClosedTrades);
    add('Percent profitable', bm?.winRatePercent, am?.winRatePercent);
    add('Profit factor', bm?.profitFactor, am?.profitFactor);
    add('Max drawdown', bm?.maxDrawdown, am?.maxDrawdown);
  }
  return { state: 'compared', commonBars: pairs.length, plots, onlyBefore, onlyAfter, metrics };
}
