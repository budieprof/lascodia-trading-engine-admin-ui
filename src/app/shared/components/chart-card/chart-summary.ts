import type { EChartsOption } from 'echarts';

/** Most points listed one by one; a longer series is summarised (count, range, first, last). */
const LIST_LIMIT = 12;

type Datum =
  number | string | null | undefined | readonly unknown[] | { name?: unknown; value?: unknown };

function asArray<T>(v: T | readonly T[] | undefined | null): readonly T[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v as T];
}

function fmt(n: number): string {
  return Number.isInteger(n)
    ? n.toLocaleString('en-US')
    : Number(n.toPrecision(4)).toLocaleString('en-US');
}

/** The plotted number of one data item: a bare number, the last of `[x, y]`, or `{ value }`. */
function valueOf(d: Datum): number | null {
  if (typeof d === 'number') return Number.isFinite(d) ? d : null;
  if (typeof d === 'string') {
    const n = Number(d);
    return d.trim() !== '' && Number.isFinite(n) ? n : null;
  }
  if (Array.isArray(d)) return valueOf(d[d.length - 1] as Datum);
  if (d && typeof d === 'object' && 'value' in d)
    return valueOf((d as { value?: unknown }).value as Datum);
  return null;
}

function labelOf(d: Datum, i: number, categories: readonly unknown[]): string | null {
  if (d && typeof d === 'object' && !Array.isArray(d) && 'name' in d && d.name != null)
    return String(d.name);
  if (Array.isArray(d) && d.length > 1 && d[0] != null) return String(d[0]);
  const c = categories[i];
  if (c === undefined || c === null) return null;
  return typeof c === 'object' && 'value' in (c as object)
    ? String((c as { value: unknown }).value)
    : String(c);
}

/**
 * A sentence per series with the values an ECharts option plots — the text equivalent of a chart for anyone
 * who cannot see the canvas (WCAG 1.1.1; the chart card's `aria-describedby`). Short series are listed
 * value by value ("EURUSD 40, GBPUSD 60"); longer ones are summarised by count, range, first and last.
 * Null when the option plots no numbers.
 */
export function describeChartValues(options: EChartsOption | null | undefined): string | null {
  if (!options) return null;
  const xAxes = asArray(options.xAxis as unknown) as { data?: readonly unknown[] }[];
  const yAxes = asArray(options.yAxis as unknown) as { data?: readonly unknown[] }[];
  const categories = xAxes[0]?.data ?? yAxes[0]?.data ?? [];
  const sentences: string[] = [];
  for (const [index, raw] of asArray(options.series as unknown).entries()) {
    const series = raw as { name?: unknown; type?: unknown; data?: readonly Datum[] };
    const data = series?.data ?? [];
    const points = data
      .map((d, i) => ({ v: valueOf(d), label: labelOf(d, i, categories) }))
      .filter((p): p is { v: number; label: string | null } => p.v !== null);
    if (points.length === 0) continue;
    const name =
      series.name != null && String(series.name).trim()
        ? String(series.name)
        : `Series ${index + 1}`;
    if (points.length <= LIST_LIMIT && points.every((p) => p.label !== null)) {
      sentences.push(`${name}: ${points.map((p) => `${p.label} ${fmt(p.v)}`).join(', ')}.`);
      continue;
    }
    const values = points.map((p) => p.v);
    const first = points[0];
    const last = points[points.length - 1];
    const at = (p: { label: string | null }) => (p.label !== null ? ` (${p.label})` : '');
    sentences.push(
      `${name}: ${points.length} values from ${fmt(Math.min(...values))} to ${fmt(Math.max(...values))}; ` +
        `first ${fmt(first.v)}${at(first)}, last ${fmt(last.v)}${at(last)}.`,
    );
  }
  return sentences.length ? sentences.join(' ') : null;
}
