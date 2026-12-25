import { toChartScriptResult, type ChartScriptResult } from '../chart-script.model';

/** Test runs for the C25 diagnostics specs: `scripting/run` `data` shapes, normalised as the page does. */

export const H = 3_600_000;
export const T0 = Date.UTC(2026, 9, 5, 0);

export interface RunOptions {
  bars?: number;
  firstIndex?: number;
  timeframe?: string;
  overlay?: boolean;
  values?: (number | null)[];
  callSites?: { function: string; title: string | null; line: number; column: number }[] | null;
  diagnostics?: unknown[];
  runtimeError?: unknown;
  report?: unknown;
  declarationTimeframe?: string | null;
  inputs?: unknown[];
  outputs?: 'none';
  elapsedMs?: number;
  extraPlot?: boolean;
}

/** An indicator run: one "Fast" plot, a plotshape "Cross", an hline and a fill over `bars` hourly bars. */
export function rawRun(o: RunOptions = {}): Record<string, unknown> {
  const n = o.bars ?? 5;
  const first = o.firstIndex ?? 0;
  const times = Array.from({ length: n }, (_, i) => T0 + (first + i) * H);
  const plots: unknown[] = [
    {
      id: 0,
      title: 'Fast',
      plotNumber: 0,
      forceOverlay: false,
      display: ['all'],
      offset: 0,
      values: o.values ?? times.map((_, i) => 1 + i / 10),
    },
  ];
  if (o.extraPlot)
    plots.push({
      id: 3,
      title: 'Slow',
      plotNumber: 3,
      forceOverlay: true,
      display: ['all'],
      offset: 0,
      values: times.map(() => 2),
    });
  return {
    compile: {
      success: !(o.diagnostics ?? []).some((d) => (d as { severity: string }).severity === 'error'),
      diagnostics: o.diagnostics ?? [],
      declaration: {
        kind: o.report ? 'strategy' : 'indicator',
        title: 'Test script',
        overlay: o.overlay ?? false,
        timeframe: o.declarationTimeframe ?? null,
      },
      inputs: o.inputs ?? [
        { id: 'Length', kind: 'int', title: 'Length', defaultValue: 14, line: 3, column: 10 },
        { id: 'Source', kind: 'source', title: 'Source', defaultValue: 'close' },
      ],
      requestCount: 1,
      plots:
        o.callSites === null
          ? undefined
          : (o.callSites ?? [
              { function: 'plot', title: 'Fast', count: 1, line: 5, column: 1 },
              { function: 'plotshape', title: 'Cross', count: 1, line: 6, column: 1 },
              { function: 'hline', title: 'Zero', count: 1, line: 7, column: 1 },
              { function: 'fill', title: null, count: 1, line: 8, column: 1 },
            ]),
    },
    bars: times.map((t) => ({ t, o: 1, h: 1, l: 1, c: 1, v: 0 })),
    outputs:
      o.outputs === 'none'
        ? null
        : {
            schemaVersion: 1,
            bars: { firstIndex: first, times, timeframe: o.timeframe ?? '60' },
            plots,
            markers: [
              {
                id: 1,
                title: 'Cross',
                plotNumber: 1,
                kind: 'shape',
                forceOverlay: true,
                display: ['all'],
                offset: 0,
                points: [],
              },
            ],
            hlines: [{ id: 0, title: 'Zero', price: 0, display: ['all'] }],
            fills: [{ id: 0, kind: 'hlines', from: 0, to: 0, display: ['all'] }],
          },
    report: o.report ?? null,
    runtimeError: o.runtimeError ?? null,
    elapsedMs: o.elapsedMs ?? 12,
  };
}

export function run(o: RunOptions = {}): ChartScriptResult {
  return toChartScriptResult(rawRun(o));
}

/** A strategy report with one closed trade (bars 1 → 3) and one open trade (bar 4). */
export function rawReport(netProfit = 10): Record<string, unknown> {
  return {
    meta: { accountCurrency: 'USD', initialCapital: 1000 },
    performance: {
      all: { netProfit, totalClosedTrades: 1, percentProfitable: 100, profitFactor: 2 },
    },
    equity: { maxDrawdown: 3 },
    trades: [
      {
        number: 1,
        isOpen: false,
        direction: 'long',
        entryId: 'L',
        entrySignal: 'L',
        entryTime: T0 + H,
        entryBarIndex: 1,
        entryPrice: 1,
        exitId: 'X',
        exitTime: T0 + 3 * H,
        exitBarIndex: 3,
        exitPrice: 1.1,
        qty: 1,
        profit: netProfit,
      },
      {
        number: 2,
        isOpen: true,
        direction: 'short',
        entryId: 'S',
        entrySignal: 'S',
        entryTime: T0 + 4 * H,
        entryBarIndex: 4,
        entryPrice: 1.2,
        qty: 1,
        profit: 0,
      },
    ],
  };
}
