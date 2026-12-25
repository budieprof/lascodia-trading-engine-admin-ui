/**
 * Research performance view helpers (redesign brief "performance"): every window the engine sent per subject is kept
 * (the trend), the latest one leads the matrix. Pure: `ri-view-performance.spec.ts` drives it.
 */
import { PERFORMANCE_METRICS, type ResearchPerformanceRecord } from '../types/ri.types';
import { formatMetric, recordMetrics, type MetricView } from './ri-logic';

export interface SubjectWindows {
  /** `subject|subjectKey`. */
  key: string;
  subject: string;
  subjectKey: string;
  /** Newest window first. */
  windows: ResearchPerformanceRecord[];
  latest: ResearchPerformanceRecord;
  /** The latest window's metrics by key. */
  metrics: Record<string, MetricView>;
}

function newer(a: ResearchPerformanceRecord, b: ResearchPerformanceRecord): number {
  return b.windowEndUtc.localeCompare(a.windowEndUtc) || b.id - a.id;
}

/** Every window per subject + key, newest first; subjects in subject / key order. Nothing is dropped. */
export function subjectWindows(records: readonly ResearchPerformanceRecord[]): SubjectWindows[] {
  const groups = new Map<string, ResearchPerformanceRecord[]>();
  for (const r of records) {
    const k = `${r.subject}|${r.subjectKey}`;
    const g = groups.get(k);
    if (g) g.push(r);
    else groups.set(k, [r]);
  }
  return [...groups.entries()]
    .map(([key, ws]) => {
      const windows = [...ws].sort(newer);
      const latest = windows[0];
      const metrics: Record<string, MetricView> = {};
      for (const m of recordMetrics(latest)) metrics[m.key] = m;
      return {
        key,
        subject: latest.subject,
        subjectKey: latest.subjectKey,
        windows,
        latest,
        metrics,
      };
    })
    .sort((a, b) => a.subject.localeCompare(b.subject) || a.subjectKey.localeCompare(b.subjectKey));
}

export interface MetricColumn {
  key: string;
  label: string;
  /** Unit words for the header ("%", "s", "USD"); null for counts. */
  unit: string | null;
}

const UNIT_WORDS: Record<string, string | null> = {
  rate: '%',
  seconds: 'time',
  usd: 'USD',
  error: 'error',
  tokens: 'tokens',
  buckets: 'buckets',
  count: null,
};

/** The metric columns present in the latest windows: catalogue order, unknown names after. */
export function metricColumns(groups: readonly SubjectWindows[]): MetricColumn[] {
  const keys = new Set<string>();
  for (const g of groups) for (const k of Object.keys(g.metrics)) keys.add(k);
  const known = Object.keys(PERFORMANCE_METRICS);
  return [...keys]
    .sort((a, b) => {
      const ia = known.indexOf(a);
      const ib = known.indexOf(b);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b);
    })
    .map((key) => {
      const def = PERFORMANCE_METRICS[key];
      return { key, label: def?.label ?? key, unit: def ? (UNIT_WORDS[def.unit] ?? null) : null };
    });
}

/** One metric across a subject's windows, oldest first (the trend chart and its table). */
export function metricTrend(
  g: SubjectWindows,
  metric: string,
): { windowEndUtc: string; value: number | null; text: string }[] {
  return [...g.windows].reverse().map((w) => {
    const m = recordMetrics(w).find((x) => x.key === metric);
    return {
      windowEndUtc: w.windowEndUtc,
      value: m ? m.value : null,
      text: m ? formatMetric(metric, m.value) : 'not recorded',
    };
  });
}

/** The chart value of a metric (rates as %, the rest as sent). */
export function chartValue(metric: string, v: number | null): number | null {
  if (v === null) return null;
  return PERFORMANCE_METRICS[metric]?.unit === 'rate' ? Math.round(v * 1000) / 10 : v;
}

/** Mean of the non-null values; null when there are none (never 0). */
export function meanOf(values: readonly (number | null | undefined)[]): number | null {
  const xs = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}
