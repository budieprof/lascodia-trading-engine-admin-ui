import type { ISeriesPrimitive, Time } from 'lightweight-charts';

import type { ChartHostComponent } from '../chart/chart-host.component';
import { resolutionSource, type TvResolution } from '../datafeed/resolution';
import { timezoneOffsetMinutes } from '../workspace/layout-store.service';
import type { ChartLabPort, ChartViewportTarget } from './chart-lab.contracts';

/** What the page hands the port: live readers of its state and its two navigation calls. */
export interface ChartLabPortDeps {
  host: () => ChartHostComponent | undefined;
  symbol: () => string;
  resolution: () => TvResolution;
  /** The chart's display zone (`UTC` or an IANA name). */
  timezone: () => string;
  replayHeadMs: () => number | null;
  isolatedStrategyIds: () => readonly number[];
  selectSymbol: (symbol: string) => void;
  selectResolution: (resolution: TvResolution) => void;
}

/** Session resolutions the laboratory names by an engine timeframe. */
const SESSION_TIMEFRAMES: Readonly<Record<string, string>> = { '240': 'H4', '1D': 'D1' };
/** The chart resolution of a laboratory timeframe. */
const RESOLUTION_OF: Readonly<Record<string, TvResolution>> = {
  M1: '1',
  M5: '5',
  M15: '15',
  H1: '60',
  H4: '240',
  D1: '1D',
};

/** The engine timeframe of a chart resolution ('' when the laboratory has none for it, e.g. 45 minutes). */
export function labTimeframeOf(resolution: TvResolution): string {
  const source = resolutionSource(resolution);
  if (source?.kind === 'stored' && source.aggregate === 1) return source.timeframe;
  return SESSION_TIMEFRAMES[resolution] ?? '';
}

export function resolutionOfLabTimeframe(timeframe: string): TvResolution | null {
  return RESOLUTION_OF[timeframe.toUpperCase()] ?? null;
}

/** The page's `ChartLabPort` (P2 lead). Reads only; `goTo` moves the view, nothing else. */
export function chartLabPort(d: ChartLabPortDeps): ChartLabPort {
  let pendingRange: ChartViewportTarget | null = null;
  const applyRange = (t: ChartViewportTarget): boolean => {
    const host = d.host();
    if (!host) return false;
    return host.glideToRange(t.fromMs, t.toMs);
  };
  return {
    symbol: () => d.symbol(),
    timeframe: () => labTimeframeOf(d.resolution()),
    visibleRangeMs: () => d.host()?.visibleRangeMs() ?? null,
    replayHeadMs: () => d.replayHeadMs(),
    isolatedStrategyIds: () => [...d.isolatedStrategyIds()],
    pickPoint: async (kind) => {
      const p = await d.host()?.pickPoint(kind);
      return p ? { timeMs: p.time, price: kind === 'price' ? p.price : null } : null;
    },
    cancelPick: () => d.host()?.cancelPick(),
    attachPricePrimitive: (primitive: ISeriesPrimitive<Time>) =>
      d.host()?.attachPricePrimitive(primitive) ?? (() => undefined),
    goTo: (target) => {
      const symbolChanges = target.symbol && target.symbol !== d.symbol();
      const resolution = resolutionOfLabTimeframe(target.timeframe);
      const resolutionChanges = resolution !== null && resolution !== d.resolution();
      if (symbolChanges) d.selectSymbol(target.symbol);
      if (resolutionChanges && resolution) d.selectResolution(resolution);
      if (symbolChanges || resolutionChanges || !applyRange(target)) {
        // The new series loads first; retry the range until the host has bars (≤ 5 s).
        pendingRange = target;
        let tries = 0;
        const retry = () => {
          if (pendingRange !== target) return;
          if (applyRange(target) || ++tries > 25) {
            pendingRange = null;
            return;
          }
          setTimeout(retry, 200);
        };
        setTimeout(retry, 200);
      }
    },
    timezoneShiftMs: (utcMs) => {
      const zone = d.timezone();
      return zone === 'UTC' ? 0 : timezoneOffsetMinutes(zone, utcMs) * 60_000;
    },
    snapshotCanvas: (title) => d.host()?.snapshotCanvas(title) ?? null,
  };
}
