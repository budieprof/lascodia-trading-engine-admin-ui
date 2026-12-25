/**
 * Chart roles of the research kit (docs/design/research-ui-kit.md §8), from the dataviz method: a validated
 * categorical order (checked with its validator on the console's surfaces #ffffff and #1c1c1e — adjacent CVD ΔE ≥ 10.1,
 * normal-vision ΔE ≥ 20.5 in both modes; light slots 2–5 sit under 3:1 on white, so every kit chart ships with its
 * table view or direct labels), one sequential hue, one diverging pair with a grey midpoint, and recessive chrome.
 * Colour follows the ENTITY: give every series a stable key and the same key keeps its slot when a filter drops others.
 * Pure: specs drive it.
 */

export const RK_SERIES_LIGHT = [
  '#257de0',
  '#f47230',
  '#00b894',
  '#f2a600',
  '#ee7fac',
  '#008a17',
  '#6a4ce2',
  '#ec4647',
] as const;
export const RK_SERIES_DARK = [
  '#338ced',
  '#e76624',
  '#00a888',
  '#d28e05',
  '#e24d8b',
  '#0aac23',
  '#9887ef',
  '#eb6263',
] as const;

/** Chrome: hairline grid, baseline, secondary ink (dataviz "Chart chrome & ink"). */
export function rkChrome(dark: boolean) {
  return dark
    ? { grid: '#303030', axis: '#474747', ink: '#9c9c9c', text: '#efefef', surface: '#141416' }
    : { grid: '#e7e7e7', axis: '#c2c2c2', ink: '#666666', text: '#191919', surface: '#ffffff' };
}

/** The slot colour (0-based) in the fixed order. A 9th series is never generated: fold it into "Other". */
export function rkSeriesColor(slot: number, dark: boolean): string {
  const set = dark ? RK_SERIES_DARK : RK_SERIES_LIGHT;
  return set[Math.max(0, Math.min(set.length - 1, slot))];
}

/**
 * Stable slots for entity keys: keys already known keep their slot; new keys take the next free one. `known` is the
 * page's memory of earlier assignments (pass the same map across re-reads so a filter never repaints survivors).
 */
export function rkAssignSlots(
  keys: readonly string[],
  known: Map<string, number> = new Map(),
): Map<string, number> {
  const used = new Set(known.values());
  for (const k of keys) {
    if (known.has(k)) continue;
    let slot = 0;
    while (used.has(slot) && slot < 7) slot++;
    known.set(k, slot);
    used.add(slot);
  }
  return known;
}

/** Status colours are reserved for state, never for a series (they pair with a glyph and a word). */
export const RK_STATUS = {
  good: '#0aac23',
  warning: '#fbb315',
  serious: '#f18a59',
  critical: '#dc3c3d',
} as const;

/** Sequential (magnitude) — one hue, light → dark; on light start no lighter than step 250 for ordinal marks. */
export const RK_SEQUENTIAL = [
  '#cce3fd',
  '#9dc8f7',
  '#6aabf1',
  '#338ced',
  '#2370cd',
  '#1757ac',
  '#0e3d7e',
] as const;

/** Diverging (polarity): blue ↔ red with a neutral grey midpoint. */
export function rkDiverging(dark: boolean) {
  return { negative: '#dc3c3d', mid: dark ? '#383838' : '#efefef', positive: '#257de0' };
}

/** Base ECharts pieces the kit's charts share: thin marks, hairline grid, no dual axis, tabular tooltip. */
export function rkBaseOption(dark: boolean, unit = '') {
  const c = rkChrome(dark);
  return {
    animationDuration: 250,
    grid: { top: 18, right: 12, bottom: 22, left: 8, containLabel: true },
    tooltip: {
      trigger: 'axis' as const,
      confine: true,
      valueFormatter: (v: unknown) =>
        typeof v === 'number' ? `${v.toLocaleString('en-GB')}${unit ? ` ${unit}` : ''}` : String(v),
    },
    textStyle: { color: c.ink, fontSize: 11 },
    xAxis: {
      axisLine: { lineStyle: { color: c.axis } },
      axisTick: { show: false },
      axisLabel: { color: c.ink, fontSize: 10.5, hideOverlap: true },
      splitLine: { show: false },
    },
    yAxis: {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: c.ink, fontSize: 10.5 },
      splitLine: { lineStyle: { color: c.grid } },
      name: unit || undefined,
      nameTextStyle: { color: c.ink, fontSize: 10.5, align: 'left' as const },
    },
  };
}

/**
 * Restyles an existing ECharts option to the kit's chart language WITHOUT touching its data: the validated palette in
 * fixed order, hairline grid and recessive axes, 2 px lines, ≥ 8 px markers on hover only, bars with 3 px rounded data
 * ends and a 1 px surface gap between stacked segments, a compact legend. A feature's own chart builders stay the truth
 * for what is plotted; this is how a page adopts the kit's look in phase 1.
 */
export interface RkStyleOptions {
  /** Kit v3: the legend under the plot (long series names, narrow cards) instead of above it. */
  readonly legend?: 'top' | 'bottom' | 'none';
}

export function rkStyleChart<T extends object>(
  option: T,
  dark: boolean,
  opts: RkStyleOptions = {},
): T {
  const o = option as Record<string, unknown>;
  const c = rkChrome(dark);
  const axis = (a: unknown) => {
    if (!a || typeof a !== 'object') return a;
    const ax = a as Record<string, unknown>;
    return {
      ...ax,
      axisLine: { show: ax['type'] === 'category', lineStyle: { color: c.axis } },
      axisTick: { show: false },
      axisLabel: {
        color: c.ink,
        fontSize: 10.5,
        hideOverlap: true,
        ...(ax['axisLabel'] as object),
      },
      splitLine: { show: ax['type'] !== 'category', lineStyle: { color: c.grid } },
      nameTextStyle: { color: c.ink, fontSize: 10.5 },
      // The unit sits in the chart's title (rk-mini-chart): an axis name collides with the legend.
      ...(ax['type'] === 'value' ? { name: undefined } : {}),
    };
  };
  const series = Array.isArray(o['series']) ? (o['series'] as Record<string, unknown>[]) : [];
  return {
    ...o,
    color: [...(dark ? RK_SERIES_DARK : RK_SERIES_LIGHT)],
    textStyle: { color: c.ink, fontSize: 11 },
    grid: {
      left: 16,
      right: 14,
      top: opts.legend === 'bottom' || opts.legend === 'none' ? 10 : 30,
      bottom: opts.legend === 'bottom' ? 30 : 6,
      containLabel: true,
    },
    legend: {
      ...((o['legend'] as object) ?? {}),
      ...(opts.legend === 'bottom' ? { bottom: 0, top: 'auto' } : { top: 0 }),
      ...(opts.legend === 'none' ? { show: false } : {}),
      left: 0,
      itemWidth: 10,
      itemHeight: 10,
      icon: 'roundRect',
      textStyle: { color: c.ink, fontSize: 11 },
    },
    tooltip: {
      ...((o['tooltip'] as object) ?? {}),
      confine: true,
      backgroundColor: dark ? '#242426' : '#ffffff',
      borderColor: dark ? '#3a3a3c' : '#e5e5ea',
      textStyle: { color: c.text, fontSize: 12 },
    },
    xAxis: Array.isArray(o['xAxis']) ? (o['xAxis'] as unknown[]).map(axis) : axis(o['xAxis']),
    yAxis: Array.isArray(o['yAxis']) ? (o['yAxis'] as unknown[]).map(axis) : axis(o['yAxis']),
    series: series.map((s) =>
      s['type'] === 'bar'
        ? {
            ...s,
            barMaxWidth: 14,
            itemStyle: {
              ...((s['itemStyle'] as object) ?? {}),
              borderRadius: s['stack'] ? 0 : [3, 3, 0, 0],
              borderColor: c.surface,
              borderWidth: s['stack'] ? 1 : 0,
            },
          }
        : {
            ...s,
            symbolSize: 8,
            lineStyle: { width: 2, ...((s['lineStyle'] as object) ?? {}) },
            ...(s['areaStyle'] ? { areaStyle: { opacity: 0.14 } } : {}),
          },
    ),
  } as T;
}

/** One interval: x, the low and high ends, and the point estimate (null = none drawn). */
export interface RkInterval {
  readonly x: string | number;
  readonly low: number | null;
  readonly high: number | null;
  readonly mid?: number | null;
}

/**
 * Kit v3: interval whiskers (a confidence or Wilson band per category) as an ECharts `custom` series on the category
 * axis: a vertical 1.5 px line from low to high, 8 px caps, and a 3.5 px dot at the estimate. A null end is not drawn
 * (missing, never zero). Pair it with the estimate's own series or use `mid`. The table view must list low / mid / high.
 */
export function rkIntervalSeries(
  name: string,
  intervals: readonly RkInterval[],
  dark: boolean,
  slot = 0,
): Record<string, unknown> {
  const color = rkSeriesColor(slot, dark);
  return {
    name,
    type: 'custom',
    data: intervals.map((iv) => [iv.x, iv.low, iv.high, iv.mid ?? null]),
    encode: { x: 0, y: [1, 2] },
    z: 3,
    tooltip: {
      valueFormatter: (v: unknown) => (v == null ? 'not recorded' : String(v)),
    },
    renderItem: (
      _params: unknown,
      api: {
        value: (i: number) => number | string | null;
        coord: (p: [unknown, unknown]) => [number, number];
      },
    ) => {
      const x = api.value(0);
      const lo = api.value(1);
      const hi = api.value(2);
      const mid = api.value(3);
      const children: Record<string, unknown>[] = [];
      const style = { stroke: color, lineWidth: 1.5 };
      if (lo != null && hi != null && lo !== '' && hi !== '') {
        const [cx, yLo] = api.coord([x, lo]);
        const [, yHi] = api.coord([x, hi]);
        children.push(
          { type: 'line', shape: { x1: cx, y1: yLo, x2: cx, y2: yHi }, style },
          { type: 'line', shape: { x1: cx - 4, y1: yLo, x2: cx + 4, y2: yLo }, style },
          { type: 'line', shape: { x1: cx - 4, y1: yHi, x2: cx + 4, y2: yHi }, style },
        );
      }
      if (mid != null && mid !== '') {
        const [mx, my] = api.coord([x, mid]);
        children.push({
          type: 'circle',
          shape: { cx: mx, cy: my, r: 3.5 },
          style: { fill: color },
        });
      }
      return { type: 'group', children };
    },
  };
}
