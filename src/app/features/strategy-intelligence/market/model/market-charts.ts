/**
 * SX-2 chart option builders (pure; specs drive them). Each returns the echarts option AND the same numbers as a table
 * (`RkChartTable`) for the kit's Table toggle — the relief rule for palette slots under 3:1. Regimes keep a FIXED slot
 * (`regimeColor`); a null regime is hollow. Never two y-axes; an interval is never drawn zero-width.
 */
import type { EChartsOption } from 'echarts';

import {
  NOT_SENT,
  num,
  rkChrome,
  rkDiverging,
  rkStyleChart,
  utcStamp,
  type RkChartTable,
} from '@shared/components/research-kit';
import type { IntervalResultPayload } from '@features/portfolio-intelligence/types/pi-compare.types';

import type {
  RegimeDelayResult,
  RegimeDetectorError,
  RegimeEpisodeResult,
  RegimeLeaveOneOutResult,
  RegimeRecord,
  RegimeVersionSummary,
} from '../types/market.types';
import { consumerLabel, errorRateText, pct, regimeColor, regimeLabel } from './market-logic';

export interface MiChart {
  readonly options: EChartsOption;
  readonly table: RkChartTable;
  /** Nothing to draw (the page shows its empty sentence). */
  readonly empty: boolean;
}

const t = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : NaN);

type RenderApi = {
  value: (i: number) => number;
  coord: (v: number[]) => number[];
  size: (v: number[]) => number[];
  style: (o?: object) => object;
};

/** One rectangle per data item `[from, to, lane]`, lane height 60 %. */
function laneRect(_: unknown, api: RenderApi) {
  const a = api.coord([api.value(0), api.value(2)]);
  const b = api.coord([api.value(1), api.value(2)]);
  const h = api.size([0, 1])[1] * 0.6;
  return {
    type: 'rect',
    shape: { x: a[0], y: a[1] - h / 2, width: Math.max(2, b[0] - a[0]), height: h },
    style: api.style(),
  };
}

/** "Labels acted on, by consumer": one lane per consumer key on the page, one tick per record. */
export function recordBands(rows: readonly RegimeRecord[], dark: boolean): MiChart {
  const lanes = [...new Set(rows.map((r) => r.consumerKey))];
  const c = rkChrome(dark);
  const data = rows.map((r) => {
    const color = regimeColor(r.regime, dark);
    return {
      value: [t(r.atUtc), lanes.indexOf(r.consumerKey)],
      name: `#${r.id}`,
      itemStyle: color
        ? { color, borderColor: r.isStale ? '#8f5300' : color, borderWidth: r.isStale ? 2 : 0 }
        : {
            color: 'transparent',
            borderColor: c.ink,
            borderWidth: 1,
            borderType: 'dashed' as const,
          },
      regime: regimeLabel(r.regime),
      stale: r.isStale,
    };
  });
  const options = rkStyleChart(
    {
      tooltip: {
        trigger: 'item',
        formatter: (p: unknown) => {
          const d = (p as { data: (typeof data)[number] }).data;
          return `${d.name} · ${d.regime}${d.stale ? ' · stale' : ''}<br/>${utcStamp(new Date(d.value[0]).toISOString())}`;
        },
      },
      xAxis: { type: 'time' },
      yAxis: {
        type: 'category',
        data: lanes.map((k) => consumerLabel(k)),
        axisLabel: { width: 180, overflow: 'truncate' },
      },
      series: [{ type: 'scatter', symbol: 'rect', symbolSize: [4, 14], data }],
    } as unknown as EChartsOption,
    dark,
  );
  return {
    options,
    empty: !rows.length,
    table: {
      columns: ['Decided (UTC)', 'Consumer', 'Regime', 'Stale'],
      rows: rows.map((r) => [
        utcStamp(r.atUtc),
        consumerLabel(r.consumerKey),
        regimeLabel(r.regime),
        r.isStale ? 'stale' : 'fresh',
      ]),
    },
  };
}

/** "Detector said" vs "Realised" lanes: each judgement a segment over its error window; errors flagged under. */
export function predictedRealisedBands(
  rows: readonly RegimeDetectorError[],
  dark: boolean,
): MiChart {
  const c = rkChrome(dark);
  const lanes = ['Detector said', 'Realised'];
  const seg = (e: RegimeDetectorError, lane: number, regime: string | null) => {
    const color = regimeColor(regime, dark);
    return {
      value: [t(e.windowFromUtc), t(e.windowToUtc), lane],
      name: `${lanes[lane]}: ${regime === null && lane === 1 ? 'unscorable' : regimeLabel(regime)}`,
      itemStyle: color
        ? { color }
        : { color: 'transparent', stroke: c.ink, lineDash: [3, 2], borderColor: c.ink },
    };
  };
  const data = rows.flatMap((e) => [seg(e, 0, e.predicted), seg(e, 1, e.realised)]);
  const errors = rows
    .filter((e) => e.isError)
    .map((e) => ({ value: [t(e.windowFromUtc), 1.45], name: 'wrong' }));
  const options = rkStyleChart(
    {
      tooltip: { trigger: 'item', formatter: (p: unknown) => (p as { name: string }).name },
      xAxis: { type: 'time' },
      yAxis: { type: 'category', data: lanes, inverse: true },
      series: [
        { type: 'custom', renderItem: laneRect as never, encode: { x: [0, 1], y: 2 }, data },
        {
          type: 'scatter',
          name: 'Wrong',
          symbol: 'triangle',
          symbolSize: 8,
          itemStyle: { color: dark ? '#eb6263' : '#c0392b' },
          data: errors,
        },
      ],
    } as unknown as EChartsOption,
    dark,
  );
  return {
    options,
    empty: !rows.length,
    table: {
      columns: ['Window from (UTC)', 'Detector said', 'Realised', 'Result'],
      rows: rows.map((e) => [
        utcStamp(e.windowFromUtc),
        regimeLabel(e.predicted),
        e.realised ? regimeLabel(e.realised) : 'unscorable',
        e.realised === null ? 'unscorable' : e.isError ? 'wrong' : 'right',
      ]),
    },
  };
}

/** Error rate by version (first-seen order), direct labels "6 of 50"; 0 scorable is "not scorable", not 0. */
export function errorRateBars(versions: readonly RegimeVersionSummary[], dark: boolean): MiChart {
  const ordered = [...versions].sort(
    (a, b) => (t(a.firstSeenUtc) || Infinity) - (t(b.firstSeenUtc) || Infinity),
  );
  const options = rkStyleChart(
    {
      tooltip: { trigger: 'axis' },
      xAxis: {
        type: 'category',
        data: ordered.map((v) => v.classifierVersion),
        axisLabel: { width: 120, overflow: 'truncate' },
      },
      yAxis: { type: 'value', min: 0, max: 100 },
      series: [
        {
          type: 'bar',
          data: ordered.map((v) =>
            v.errorRate === null || v.scorable === 0
              ? {
                  value: null,
                  label: { show: true, position: 'insideBottom', formatter: 'not scorable' },
                }
              : {
                  value: Math.round(v.errorRate * 1000) / 10,
                  label: { show: true, position: 'top', formatter: `${v.errors} of ${v.scorable}` },
                },
          ),
        },
      ],
    } as unknown as EChartsOption,
    dark,
  );
  return {
    options,
    empty: !ordered.length,
    table: {
      columns: ['Version', 'Error rate', 'Errors', 'Scorable'],
      rows: ordered.map((v) => [
        v.classifierVersion,
        errorRateText(v.errors, v.scorable, v.errorRate),
        v.errors,
        v.scorable,
      ]),
    },
  };
}

/** Two bars (baseline, decline) with a threshold line — one chart per measure, never two y-axes. */
export function pairedBars(
  labels: [string, string],
  values: [number | null, number | null],
  captions: [string, string],
  unit: string,
  threshold: { value: number; label: string } | null,
  dark: boolean,
): MiChart {
  const options = rkStyleChart(
    {
      tooltip: { trigger: 'axis' },
      xAxis: { type: 'category', data: labels },
      yAxis: { type: 'value' },
      series: [
        {
          type: 'bar',
          data: values.map((v, i) => ({
            value: v,
            label: {
              show: true,
              position: 'top',
              formatter: v === null ? 'not sent' : `${num(v, 2)} ${unit} · ${captions[i]}`,
            },
          })),
          ...(threshold
            ? {
                markLine: {
                  symbol: 'none',
                  lineStyle: { type: 'dashed', color: rkChrome(dark).ink },
                  label: { formatter: threshold.label, color: rkChrome(dark).ink },
                  data: [{ yAxis: threshold.value }],
                },
              }
            : {}),
        },
      ],
    } as unknown as EChartsOption,
    dark,
  );
  return {
    options,
    empty: values.every((v) => v === null),
    table: {
      columns: ['Window', `Value (${unit})`, 'Rests on'],
      rows: labels.map((l, i) => [
        l,
        values[i] === null ? NOT_SENT : num(values[i], 2),
        captions[i],
      ]),
    },
  };
}

/** The forest-style interval: estimate dot on its low–high line, a zero line, leave-one-out min–max beneath. */
export function intervalForest(
  interval: IntervalResultPayload | null | undefined,
  loo: RegimeLeaveOneOutResult | null | undefined,
  currency: string,
  dark: boolean,
): MiChart | null {
  if (!interval || interval.low == null || interval.high == null || interval.low === interval.high)
    return null;
  const c = rkChrome(dark);
  const rows = [
    {
      y: 'Difference over episodes',
      lo: interval.low,
      hi: interval.high,
      est: interval.estimate ?? null,
    },
    ...(loo
      ? [{ y: 'Leave one episode out', lo: loo.min, hi: loo.max, est: null as number | null }]
      : []),
  ];
  const options = rkStyleChart(
    {
      tooltip: { trigger: 'item' },
      xAxis: { type: 'value', scale: true },
      yAxis: { type: 'category', data: rows.map((r) => r.y), inverse: true },
      series: [
        {
          type: 'custom',
          renderItem: ((_: unknown, api: RenderApi) => {
            const a = api.coord([api.value(0), api.value(2)]);
            const b = api.coord([api.value(1), api.value(2)]);
            return {
              type: 'line',
              shape: { x1: a[0], y1: a[1], x2: b[0], y2: b[1] },
              style: { stroke: '#257de0', lineWidth: api.value(2) === 0 ? 3 : 1.5 },
            };
          }) as never,
          encode: { x: [0, 1], y: 2 },
          data: rows.map((r, i) => [r.lo, r.hi, i]),
          markLine: {
            symbol: 'none',
            lineStyle: { color: c.axis },
            label: { formatter: 'zero', color: c.ink },
            data: [{ xAxis: 0 }],
          },
        },
        {
          type: 'scatter',
          symbolSize: 9,
          itemStyle: { color: '#257de0' },
          data: rows.filter((r) => r.est !== null).map((r) => [r.est, r.y]),
        },
      ],
    } as unknown as EChartsOption,
    dark,
  );
  return {
    options,
    empty: false,
    table: {
      columns: ['Range', `Low (${currency})`, `Estimate (${currency})`, `High (${currency})`],
      rows: rows.map((r) => [
        r.y,
        num(r.lo, 2),
        r.est === null ? NOT_SENT : num(r.est, 2),
        num(r.hi, 2),
      ]),
    },
  };
}

/** Per-episode difference in time order, blue / red by sign; the top-share and flipping episodes named. */
export function episodeBars(
  episodes: readonly RegimeEpisodeResult[],
  flipping: string | null | undefined,
  currency: string,
  dark: boolean,
): MiChart {
  const ordered = [...episodes].sort((a, b) => t(a.fromUtc) - t(b.fromUtc));
  const div = rkDiverging(dark);
  const top = ordered.reduce<RegimeEpisodeResult | null>(
    (m, e) => (!m || Math.abs(e.difference) > Math.abs(m.difference) ? e : m),
    null,
  );
  const options = rkStyleChart(
    {
      tooltip: { trigger: 'axis' },
      xAxis: {
        type: 'category',
        data: ordered.map((e) => `${regimeLabel(e.regime)} · ${e.symbol} ${e.timeframe}`),
        axisLabel: { width: 110, overflow: 'truncate' },
      },
      yAxis: { type: 'value' },
      series: [
        {
          type: 'bar',
          data: ordered.map((e) => ({
            value: e.difference,
            itemStyle: {
              color: e.difference >= 0 ? div.positive : div.negative,
              borderColor: e === top || e.key === flipping ? rkChrome(dark).text : undefined,
              borderWidth: e === top || e.key === flipping ? 2 : 0,
            },
          })),
        },
      ],
    } as unknown as EChartsOption,
    dark,
  );
  return {
    options,
    empty: !ordered.length,
    table: {
      columns: ['Episode', `Difference (${currency})`, 'Note'],
      rows: ordered.map((e) => [
        `${regimeLabel(e.regime)} · ${e.symbol} ${e.timeframe} · ${utcStamp(e.fromUtc)}`,
        num(e.difference, 2),
        [e === top ? 'largest' : '', e.key === flipping ? 'flips the sign when left out' : '']
          .filter(Boolean)
          .join(', ') || '—',
      ]),
    },
  };
}

/** Difference at 0..3 bars of recognition delay. */
export function delayLine(
  rows: readonly RegimeDelayResult[],
  currency: string,
  dark: boolean,
): MiChart {
  const ordered = [...rows].sort((a, b) => a.delayBars - b.delayBars);
  const options = rkStyleChart(
    {
      tooltip: { trigger: 'axis' },
      xAxis: {
        type: 'category',
        data: ordered.map((r) => `${r.delayBars} bar${r.delayBars === 1 ? '' : 's'}`),
      },
      yAxis: { type: 'value' },
      series: [
        {
          type: 'line',
          name: 'Difference',
          data: ordered.map((r) => r.difference),
          showSymbol: true,
        },
      ],
    } as unknown as EChartsOption,
    dark,
  );
  return {
    options,
    empty: !ordered.length,
    table: {
      columns: ['Delay (bars)', `Difference (${currency})`, `Aware net (${currency})`, 'Switches'],
      rows: ordered.map((r) => [r.delayBars, num(r.difference, 2), num(r.awareNet, 2), r.switches]),
    },
  };
}

/** Records per consumer as a bar list share (≤ 13 bars) — helper for the overview's table toggle. */
export function shareOf(n: number, total: number): string {
  return total > 0 ? pct(n / total) : NOT_SENT;
}
