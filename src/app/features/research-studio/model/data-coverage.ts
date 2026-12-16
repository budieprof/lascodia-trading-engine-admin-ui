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
  StudyDataSource,
} from '../types/data.types';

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

/** A snapshot's stored coverage, when it has the `FeedCoverage` shape. */
export function snapshotCoverage(s: DatasetSnapshot): FeedCoverage | null {
  const o = asObject(s.coverage);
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
