/**
 * Signal → fill latency (engine `GET execution-quality/signal-latency`, 2026-12-05). Wire types and the pure
 * decisions the panel renders: the stage waterfall, the per-account / per-instance rows and the time format.
 */

/** `engine` both ends on the engine's clock, `ea` both on the EA's, `cross` one each (skew reads as 0). */
export type LatencyClock = 'engine' | 'ea' | 'cross';

export interface SignalLatencyStageInfo {
  key: string;
  label: string;
  clock: LatencyClock;
  description: string;
  /** Part of the approved → fill-recorded total. */
  inWaterfall: boolean;
}

export interface SignalLatencyStats {
  stage: string;
  samples: number;
  p50Ms: number | null;
  p95Ms: number | null;
  maxMs: number | null;
}

export type LatencyWindowName = '1h' | '24h' | '7d';

export interface SignalLatencyWindow {
  window: LatencyWindowName | string;
  orders: number;
  stages: SignalLatencyStats[];
}

export interface SignalLatencyGroup {
  tradingAccountId: number | null;
  instanceId: string | null;
  label: string;
  windows: SignalLatencyWindow[];
  /**
   * The EA's own "DLL receive → claim sent" time (heartbeat `moneyPath.signalLane`). Null until the engine reports it;
   * shown when present.
   */
  eaPickupP50Ms?: number | null;
  eaPickupP95Ms?: number | null;
}

export interface SignalLatencySample {
  orderId: number;
  tradeSignalId: number;
  tradingAccountId: number;
  instanceId: string | null;
  symbol: string;
  createdAt: string;
  approvedAt: string | null;
  fillRecordedAt: string | null;
  status: string;
  stagesMs: Record<string, number | null>;
  totalMs: number | null;
  slowestStage: string | null;
}

export interface SignalLatencyReport {
  generatedAtUtc: string;
  stages: SignalLatencyStageInfo[];
  overall: SignalLatencyWindow[];
  accounts: SignalLatencyGroup[];
  instances: SignalLatencyGroup[];
  slowest: SignalLatencySample[];
}

export type LatencyPercentile = 'p50' | 'p95' | 'max';

export const LATENCY_WINDOWS: readonly LatencyWindowName[] = ['1h', '24h', '7d'];

/** "850 ms", "1.24 s", "2 m 05 s"; "—" for nothing measured. */
export function fmtLatency(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return '—';
  const v = Math.max(0, Math.round(ms));
  if (v < 1000) return `${v} ms`;
  if (v < 60_000) return `${(v / 1000).toFixed(v < 10_000 ? 2 : 1)} s`;
  const m = Math.floor(v / 60_000);
  const s = Math.round((v % 60_000) / 1000);
  return `${m} m ${String(s).padStart(2, '0')} s`;
}

export function pickStat(
  stats: SignalLatencyStats | undefined,
  p: LatencyPercentile,
): number | null {
  if (!stats) return null;
  return p === 'p50' ? stats.p50Ms : p === 'p95' ? stats.p95Ms : stats.maxMs;
}

export function windowOf(
  windows: readonly SignalLatencyWindow[] | null | undefined,
  name: string,
): SignalLatencyWindow | null {
  return windows?.find((w) => w.window === name) ?? null;
}

export function statOf(
  window: SignalLatencyWindow | null,
  stage: string,
): SignalLatencyStats | undefined {
  return window?.stages.find((s) => s.stage === stage);
}

/** One bar of the waterfall: where it starts (sum of the stages before it) and how long it is, in ms. */
export interface WaterfallBar {
  key: string;
  label: string;
  clock: LatencyClock;
  description: string;
  startMs: number;
  durationMs: number | null;
  samples: number;
  /** Bar geometry as percentages of the longest of (sum of stages, measured total). */
  leftPct: number;
  widthPct: number;
}

/**
 * The waterfall at one percentile: the stages in order, each starting where the previous one ended. A percentile of
 * each stage is not a percentile of the sum, so the bars need not add up to the measured total — the total is drawn
 * as its own row and the scale is the longer of the two. A stage nothing measured has no bar (and does not move the
 * next one).
 */
export function waterfall(
  report: SignalLatencyReport | null,
  window: SignalLatencyWindow | null,
  p: LatencyPercentile,
): { bars: WaterfallBar[]; totalMs: number | null; totalSamples: number; scaleMs: number } {
  if (!report || !window) return { bars: [], totalMs: null, totalSamples: 0, scaleMs: 0 };
  let cursor = 0;
  const raw = report.stages
    .filter((s) => s.inWaterfall)
    .map((s) => {
      const stat = statOf(window, s.key);
      const duration = pickStat(stat, p);
      const bar = {
        key: s.key,
        label: s.label,
        clock: s.clock,
        description: s.description,
        startMs: cursor,
        durationMs: duration,
        samples: stat?.samples ?? 0,
      };
      if (duration != null) cursor += duration;
      return bar;
    });
  const total = statOf(window, 'total');
  const totalMs = pickStat(total, p);
  const scaleMs = Math.max(cursor, totalMs ?? 0);
  const pct = (v: number) => (scaleMs > 0 ? (v / scaleMs) * 100 : 0);
  return {
    bars: raw.map((b) => ({
      ...b,
      leftPct: pct(b.startMs),
      widthPct: b.durationMs == null ? 0 : Math.max(pct(b.durationMs), b.durationMs > 0 ? 0.5 : 0),
    })),
    totalMs,
    totalSamples: total?.samples ?? 0,
    scaleMs,
  };
}

/** Rows of the by-account / by-instance table restricted to the console's account scope (null = no restriction). */
export function inScope<T extends { tradingAccountId: number | null }>(
  rows: readonly T[] | null | undefined,
  accountIds: readonly number[] | null,
): T[] {
  if (!rows) return [];
  if (!accountIds) return rows.slice();
  const set = new Set(accountIds);
  return rows.filter((r) => r.tradingAccountId != null && set.has(r.tradingAccountId));
}

/** The stage's label for a key ("pickup" → "Pushed → claimed"). */
export function stageLabel(
  report: SignalLatencyReport | null,
  key: string | null | undefined,
): string {
  if (!key) return '—';
  return report?.stages.find((s) => s.key === key)?.label ?? key;
}

export const CLOCK_NOTE: Record<LatencyClock, string> = {
  engine: 'engine clock',
  ea: 'EA clock',
  cross: 'EA vs engine clock — skew reads as 0',
};
