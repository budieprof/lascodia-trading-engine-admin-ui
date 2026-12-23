/**
 * Reading W3 data evidence (engine `Core/StudyCoverage.cs`, `Core/StudyInputs.cs`, `ResearchStudioCostsAndData.cs`):
 * coverage of a feed against its trading calendar — closed slots, missing slots, stale bars and bars present while the
 * calendar says closed are DIFFERENT things and are never summed into one "gaps" figure — plus the correction notices
 * and identity a dataset snapshot stores as raw JSON. Pure.
 */
import type {
  DataIdentity,
  DatasetSnapshot,
  FeedCoverage,
  SessionCoverage,
  SideInputJoinStats,
  ContextAlignmentStats,
  FeatureValueReport,
  StudyDataSource,
  StudyDataSources,
  DataSourceSortKey,
  DataSourceSortTimeframe,
} from '../types/data.types';
import { DATA_SOURCE_SORT_KEYS, DATA_SOURCE_SORT_TIMEFRAMES } from '../types/data.types';
import type { PagedData } from '@core/api/api.types';
import { formatUtc } from './studio-format';

export interface CoverageRead {
  /** Slots the calendar expects the market open for (present + missing). */
  expectedOpen: number;
  present: number;
  missing: number;
  stale: number;
  closed: number;
  presentWhileClosed: number;
  /** present ÷ expected open slots (null when nothing was expected). */
  completeness: number | null;
  /** One sentence per anomaly class that is non-zero. */
  notes: string[];
}

export function readCoverage(c: FeedCoverage): CoverageRead {
  const expectedOpen = c.present - c.presentWhileClosed + c.missingSlots;
  const notes: string[] = [];
  if (c.missingSlots)
    notes.push(
      `${c.missingSlots} open-market slot(s) have no bar (missing): those decisions are excluded, never filled.`,
    );
  if (c.staleBars)
    notes.push(`${c.staleBars} bar(s) repeat the previous price with no update (stale).`);
  if (c.presentWhileClosed)
    notes.push(
      `${c.presentWhileClosed} bar(s) arrived while the ${c.calendar} calendar says the market is closed (present-while-closed): check the calendar or the feed.`,
    );
  if (c.closedSlots)
    notes.push(`${c.closedSlots} slot(s) fall in closed sessions (expected, not missing).`);
  return {
    expectedOpen,
    present: c.present,
    missing: c.missingSlots,
    stale: c.staleBars,
    closed: c.closedSlots,
    presentWhileClosed: c.presentWhileClosed,
    completeness: expectedOpen > 0 ? (c.present - c.presentWhileClosed) / expectedOpen : null,
    notes,
  };
}

export function sessionCompleteness(s: SessionCoverage): number | null {
  return s.expected > 0 ? s.present / s.expected : null;
}

/** Stored JSON (`JsonNode`) as an object, or null. */
function asObject(v: unknown): Record<string, unknown> | null {
  if (typeof v === 'string') {
    try {
      return asObject(JSON.parse(v));
    } catch {
      return null;
    }
  }
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/**
 * A snapshot's FEED coverage (`FeedCoverage`: present / missing / stale / sessions…). The engine sends it as `coverage`;
 * an older engine sent the stored wrapper `{coverage: FeedCoverage, sideInputs, …}` there, which made every fresh run
 * look "pre per-session" — the wrapper's inner `coverage` is read too. Null only for a snapshot written before
 * per-session coverage existed.
 */
export function snapshotCoverage(s: DatasetSnapshot): FeedCoverage | null {
  const o = asObject(s.coverage);
  return feedCoverageOf(o, s) ?? feedCoverageOf(asObject(o?.['coverage']), s);
}

function feedCoverageOf(
  o: Record<string, unknown> | null,
  s: DatasetSnapshot,
): FeedCoverage | null {
  if (!o || typeof o['present'] !== 'number' || typeof o['missingSlots'] !== 'number') return null;
  return {
    feed: String(o['feed'] ?? s.feed ?? s.source),
    symbol: String(o['symbol'] ?? s.symbol),
    timeframe: String(o['timeframe'] ?? s.timeframe),
    calendar: String(o['calendar'] ?? s.calendar ?? ''),
    warmupBars: Number(o['warmupBars'] ?? s.warmupBars),
    present: Number(o['present']),
    closedSlots: Number(o['closedSlots'] ?? 0),
    missingSlots: Number(o['missingSlots']),
    staleBars: Number(o['staleBars'] ?? 0),
    presentWhileClosed: Number(o['presentWhileClosed'] ?? 0),
    recordedSpreadBars: Number(o['recordedSpreadBars'] ?? 0),
    sessions: Array.isArray(o['sessions']) ? (o['sessions'] as SessionCoverage[]) : [],
    longestMissing: Array.isArray(o['longestMissing'])
      ? (o['longestMissing'] as FeedCoverage['longestMissing'])
      : [],
    publication: String(o['publication'] ?? ''),
  };
}

export function snapshotIdentity(s: DatasetSnapshot): DataIdentity | null {
  const o = asObject(s.identity);
  return o && typeof o['symbol'] === 'string' ? (o as unknown as DataIdentity) : null;
}

export interface CorrectionNotice {
  /** Month (or segment) whose content changed, when the engine names it. */
  segment: string | null;
  detail: string;
}

/**
 * Correction notices of a snapshot: the engine records monthly segment hashes and, when a later load hashes a segment
 * differently, a detected correction (`data.correctionDetected`). The stored JSON is read defensively — a list of
 * notices, an object of segments, or a single message — and shown verbatim; never interpreted beyond that.
 */
export function correctionNotices(s: DatasetSnapshot): CorrectionNotice[] {
  const raw = typeof s.corrections === 'string' ? safeParse(s.corrections) : s.corrections;
  if (raw == null) return [];
  if (Array.isArray(raw))
    return raw.map((x) => {
      if (typeof x === 'string') return { segment: null, detail: x };
      const o = asObject(x) ?? {};
      return {
        segment:
          typeof o['segment'] === 'string'
            ? o['segment']
            : typeof o['month'] === 'string'
              ? o['month']
              : null,
        detail: describe(o),
      };
    });
  const o = asObject(raw);
  if (!o) return [{ segment: null, detail: String(raw) }];
  if (Array.isArray(o['changed']) || Array.isArray(o['segments'])) {
    const list = (o['changed'] ?? o['segments']) as unknown[];
    return list.map((x) =>
      typeof x === 'string'
        ? { segment: x, detail: 'segment content changed since an earlier snapshot' }
        : { segment: null, detail: describe(asObject(x) ?? {}) },
    );
  }
  if (Object.keys(o).length === 0) return [];
  return [{ segment: null, detail: describe(o) }];
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

function describe(o: Record<string, unknown>): string {
  if (typeof o['message'] === 'string') return o['message'];
  if (typeof o['detail'] === 'string') return o['detail'];
  return Object.entries(o)
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' · ');
}

/** "2017-01 → 2024-12 (H1, D1)" from a source's stored coverage. */
export function coverageSpan(
  src: StudyDataSource,
): { timeframe: string; first: string | null; last: string | null }[] {
  return Object.entries(src.coverage ?? {})
    .map(([timeframe, c]) => ({ timeframe, first: c.firstUtc, last: c.lastUtc }))
    .sort((a, b) => TF_ORDER.indexOf(a.timeframe) - TF_ORDER.indexOf(b.timeframe));
}

const TF_ORDER = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'];

/**
 * Re-review B5: a row's stored history from ITS OWN `coverage` (the engine sends it on every list row since 2026-12-16;
 * every coverage timeframe is listed, null/null = nothing stored at that timeframe). `none` only when the engine says so
 * (every timeframe null/null, or an empty map); `notReported` when the row carries no coverage at all (an older engine) —
 * said as such, never a placeholder.
 */
export type StoredHistory =
  | { kind: 'spans'; spans: { timeframe: string; first: string | null; last: string | null }[] }
  | { kind: 'none' }
  | { kind: 'notReported' };

export function storedHistory(src: StudyDataSource): StoredHistory {
  if (!src.coverage) return { kind: 'notReported' };
  const spans = coverageSpan(src).filter((c) => c.first !== null || c.last !== null);
  return spans.length ? { kind: 'spans', spans } : { kind: 'none' };
}

/** Instruments matching a free-text filter (symbol, asset class, source, settlement currency). */
export function filterSources(list: readonly StudyDataSource[], q: string): StudyDataSource[] {
  const t = q.trim().toUpperCase();
  if (!t) return [...list];
  return list.filter((s) =>
    [s.symbol, s.assetClass, s.source, s.settlementCurrency, s.priceBasis].some((x) =>
      (x ?? '').toUpperCase().includes(t),
    ),
  );
}

/** One page of the data-source list as shown: rows, "from–to of total", page count — the engine's pager when it sent one. */
export interface SourcesPageView {
  rows: StudyDataSource[];
  page: number;
  pages: number;
  total: number;
  /** 1-based index of the first and last row shown (0 when none). */
  from: number;
  to: number;
  /** The search the rows answer ('' for none). */
  search: string;
  /** True when the engine searched and paged (`pager`); false for an older engine's whole list, filtered here. */
  server: boolean;
}

/**
 * The page to show of a `GET data-sources` answer. A paged answer (`pager`) is shown as the engine sent it — its total,
 * its page. An older engine answered the whole (capped) list without a pager: that list is filtered and paged locally.
 */
export function sourcesPage(
  d: StudyDataSources | null | undefined,
  search: string,
  page: number,
  size: number,
): SourcesPageView {
  const term = search.trim();
  if (!d)
    return { rows: [], page: 1, pages: 0, total: 0, from: 0, to: 0, search: term, server: true };
  if (d.pager) {
    const per = Math.max(1, d.pager.itemCountPerPage || size);
    const total = Math.max(0, d.pager.totalItemCount);
    const current = Math.max(1, d.pager.currentPage || page);
    const from = total === 0 || !d.instruments.length ? 0 : (current - 1) * per + 1;
    return {
      rows: d.instruments,
      page: current,
      pages: Math.ceil(total / per),
      total,
      from,
      to: from === 0 ? 0 : from + d.instruments.length - 1,
      search: term,
      server: true,
    };
  }
  const all = filterSources(d.instruments, term);
  const per = Math.max(1, size);
  const pages = Math.ceil(all.length / per);
  const current = Math.min(Math.max(1, page), Math.max(1, pages));
  const rows = all.slice((current - 1) * per, current * per);
  const from = rows.length ? (current - 1) * per + 1 : 0;
  return {
    rows,
    page: current,
    pages,
    total: all.length,
    from,
    to: from ? from + rows.length - 1 : 0,
    search: term,
    server: false,
  };
}

/** What else a snapshot's stream read (`inputsCoverage`; an older engine kept it beside `coverage` in one wrapper). */
export interface SnapshotInputs {
  sideInputs: SideInputJoinStats[];
  context: ContextAlignmentStats[];
  contextCoverage: FeedCoverage[];
  featureValues: FeatureValueReport[];
  contextExcludedRows: number;
  costUnavailableRows: number;
  providerReads: number;
}

/**
 * A snapshot's `inputsCoverage` (engine 2026-12-16: `GET runs/{id}/dataset` splits the stored wrapper into the FEED
 * coverage, `coverage`, and the rest, `inputsCoverage`). An older engine sent the whole wrapper as `coverage` — its
 * non-coverage members are read the same way. Null when neither carries anything.
 */
export function snapshotInputs(s: DatasetSnapshot): SnapshotInputs | null {
  let o = asObject(s.inputsCoverage);
  if (!o) {
    const wrapper = asObject(s.coverage);
    if (wrapper && asObject(wrapper['coverage'])) o = wrapper;
  }
  if (!o) return null;
  const arr = <T>(k: string): T[] => (Array.isArray(o![k]) ? (o![k] as T[]) : []);
  const num = (k: string): number => (typeof o![k] === 'number' ? (o![k] as number) : 0);
  const out: SnapshotInputs = {
    sideInputs: arr<SideInputJoinStats>('sideInputs'),
    context: arr<ContextAlignmentStats>('context'),
    contextCoverage: arr<unknown>('contextCoverage')
      .map((c) => feedCoverageOf(asObject(c), s))
      .filter((c): c is FeedCoverage => c !== null),
    featureValues: arr<FeatureValueReport>('featureValues'),
    contextExcludedRows: num('contextExcludedRows'),
    costUnavailableRows: num('costUnavailableRows'),
    providerReads: num('providerReads'),
  };
  const anything =
    out.sideInputs.length ||
    out.context.length ||
    out.contextCoverage.length ||
    out.featureValues.length ||
    out.contextExcludedRows ||
    out.costUnavailableRows ||
    out.providerReads;
  return anything ? out : null;
}

// ── The instrument catalogue as a server-paged grid (follow-up 2026-12-23) ────

/** A row's stored history in one line, as the grid cell shows it ("H1: Jan 2015 → 15 Dec 2026 · D1: …"). */
export function storedHistoryText(src: StudyDataSource): string {
  const h = storedHistory(src);
  if (h.kind === 'none') return 'none stored';
  if (h.kind === 'notReported') return 'not reported by this engine';
  return h.spans
    .map(
      (c) =>
        `${c.timeframe}: ${c.first ? formatUtc(c.first, 'MMM y', false) : '—'} → ${c.last ? formatUtc(c.last, 'd MMM y', false) : '—'}`,
    )
    .join(' · ');
}

/** The grid's row id: one instrument per symbol AND feed. */
export function sourceRowId(src: Pick<StudyDataSource, 'symbol' | 'source'>): string {
  return `${src.symbol}|${src.source}`;
}

/**
 * One engine answer as the shared grid's page (`app-data-table` reads `pager.totalItemCount` and `pager.pageNo` = the
 * page count). The engine's pager is used as sent; only an older engine that answered the whole list without one is
 * paged here (its own documented limit) — `view.server` says which.
 */
export function sourcesGridPage(
  d: StudyDataSources | null | undefined,
  search: string,
  page: number,
  size: number,
): { view: SourcesPageView; page: PagedData<StudyDataSource> } {
  const view = sourcesPage(d, search, page, size);
  return {
    view,
    page: {
      pager: {
        totalItemCount: view.total,
        filter: view.search || null,
        currentPage: view.page,
        itemCountPerPage: d?.pager?.itemCountPerPage || size,
        pageNo: Math.max(1, view.pages),
        pageSize: d?.pager?.itemCountPerPage || size,
      },
      data: view.rows,
    },
  };
}

// ── Gaps round 2: the engine sorts the data-source list ─────────────────────

/** The grid's sort as the engine takes it and the URL keeps it (`?dsSort=&dsDir=&dsTf=`). */
export interface DataSourceSort {
  /** Null = no column sort (the engine's search ranking). */
  readonly by: DataSourceSortKey | null;
  readonly direction: 'asc' | 'desc' | null;
  /** What the span and last-candle columns read (and sort on). */
  readonly timeframe: DataSourceSortTimeframe;
}

export const DEFAULT_SOURCE_SORT: DataSourceSort = { by: null, direction: null, timeframe: 'H1' };

/** A sort from the URL's `dsSort` / `dsDir` / `dsTf` — anything the engine would refuse is dropped, never sent. */
export function parseSourceSort(
  by: string | null | undefined,
  dir: string | null | undefined,
  tf: string | null | undefined,
): DataSourceSort {
  const key = (DATA_SOURCE_SORT_KEYS as readonly string[]).includes(by ?? '')
    ? (by as DataSourceSortKey)
    : null;
  const direction = key && (dir === 'asc' || dir === 'desc') ? dir : null;
  const timeframe = (DATA_SOURCE_SORT_TIMEFRAMES as readonly string[]).includes(tf ?? '')
    ? (tf as DataSourceSortTimeframe)
    : 'H1';
  return { by: key, direction, timeframe };
}

/** The URL keys of a sort (null removes a key: no sort, the default direction, the default H1). */
export function sourceSortQuery(s: DataSourceSort): Record<string, string | null> {
  return {
    dsSort: s.by,
    dsDir: s.by ? s.direction : null,
    dsTf: s.timeframe === 'H1' ? null : s.timeframe,
  };
}

export function sameSourceSort(a: DataSourceSort, b: DataSourceSort): boolean {
  return a.by === b.by && a.direction === b.direction && a.timeframe === b.timeframe;
}

/** The grid's column id → the engine's sort key (the columns the engine can sort; every other column is not sortable). */
export function sourceSortKeyOf(colId: string | null | undefined): DataSourceSortKey | null {
  return (DATA_SOURCE_SORT_KEYS as readonly string[]).includes(colId ?? '')
    ? (colId as DataSourceSortKey)
    : null;
}

/** "Last candle on H1, newest first" — the sort the engine applied, in words. */
export function sourceSortText(s: DataSourceSort): string | null {
  if (!s.by) return null;
  // The engine's default direction: asc for symbol, desc otherwise.
  const desc = s.direction ? s.direction === 'desc' : s.by !== 'symbol';
  switch (s.by) {
    case 'symbol':
      return `symbol, ${desc ? 'Z → A' : 'A → Z'}`;
    case 'timeframes':
      return `timeframes stored, ${desc ? 'most first' : 'fewest first'}`;
    case 'coverage':
      return `stored span on ${s.timeframe}, ${desc ? 'longest first' : 'shortest first'}`;
    case 'lastUpdate':
      return `last candle on ${s.timeframe}, ${desc ? 'newest first' : 'oldest first'}`;
  }
}

/**
 * How many timeframes have stored history (what the engine's `timeframes` key counts: a timeframe with a last closed
 * candle). Null when the row carries no coverage (an older engine) — never 0.
 */
export function timeframesStored(src: StudyDataSource): number | null {
  if (!src.coverage) return null;
  return Object.values(src.coverage).filter((c) => c.lastUtc !== null).length;
}

/** The stored span on a timeframe in days (first → last closed candle, the engine's `coverage` key); null when none. */
export function storedSpanDays(src: StudyDataSource, timeframe: string): number | null {
  const c = src.coverage?.[timeframe];
  if (!c?.firstUtc || !c.lastUtc) return null;
  const ms = Date.parse(c.lastUtc) - Date.parse(c.firstUtc);
  return Number.isFinite(ms) ? Math.round((ms / 86_400_000) * 10) / 10 : null;
}

/** The last closed candle on a timeframe (the engine's `lastUpdate` key); null when nothing is stored there. */
export function lastCandle(src: StudyDataSource, timeframe: string): string | null {
  return src.coverage?.[timeframe]?.lastUtc ?? null;
}
