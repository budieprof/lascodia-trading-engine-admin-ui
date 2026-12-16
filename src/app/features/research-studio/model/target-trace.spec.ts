import { describe, expect, it } from 'vitest';

import type { BarInspection } from './bar-inspector';
import { ENGINE_TRACE_GAPS, inspectTarget, previewIndexAt, traceForDecision } from './target-trace';
import type { TargetTrace } from '../types/data.types';

const H = 3_600_000;
const T0 = Date.parse('2024-01-02T00:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const times = Array.from({ length: 10 }, (_, i) => iso(T0 + i * H));

function inspection(): BarInspection {
  return {
    index: 2,
    barOpenUtc: times[2],
    decisionUtc: iso(T0 + 3 * H),
    ohlc: { open: 1, high: 1, low: 1, close: 1 },
    inputs: [],
    target: {
      type: 'longBarrierFirst',
      outcome: 'Profit',
      label: 1,
      netR: 1.9,
      unlabelledReason: null,
      entryIndex: 3,
      entryUtc: times[3],
      entryPrice: 1.1001,
      profitPrice: 1.104,
      stopPrice: 1.098,
      exitPrice: 1.104,
      atr: 0.002,
      horizonEndIndex: 9,
      horizonEndUtc: iso(T0 + 10 * H),
      resolveIndex: 5,
      resolveUtc: iso(T0 + 6 * H),
      path: [{ index: 3, openUtc: times[3], open: 1.1, high: 1.101, low: 1.099, close: 1.1 }],
      pathTruncated: false,
      matchesEngine: false,
      reconstructedOutcome: 'Stop',
    },
    folds: [],
    outsideFolds: true,
    inHoldout: false,
    prediction: {
      state: 'notLoaded',
      trialKey: null,
      raw: null,
      calibrated: null,
      fold: null,
      label: null,
      outcome: null,
      decision: 'none',
      reason: '',
    },
  };
}

function trace(over: Partial<TargetTrace> = {}): TargetTrace {
  return {
    decisionIndex: 2,
    anchorUtc: iso(T0 + 3 * H),
    earliestEntryUtc: times[3],
    entryPrice: 1.10012,
    profitBarrier: 1.10412,
    stopBarrier: 1.09812,
    eventLevel: null,
    expiryUtc: iso(T0 + 27 * H),
    path: [
      {
        openTimeUtc: times[3],
        open: 1.1,
        high: 1.101,
        low: 1.099,
        close: 1.1,
        exitHigh: 1.101,
        exitLow: 1.099,
      },
    ],
    outcome: 'Profit',
    label: 1,
    className: 'longProfitFirst',
    value: null,
    netR: 1.88,
    reason: 'profit barrier first',
    finalObservationUtc: iso(T0 + 6 * H),
    costs: { entrySpread: 0.05, slippage: 0, commission: 0.01, financing: 0 },
    ...over,
  };
}

describe('bar inspector: the engine trace is authoritative', () => {
  it('finds the trace of the inspected decision (anchor = the bar close)', () => {
    expect(traceForDecision([trace()], iso(T0 + 3 * H))?.decisionIndex).toBe(2);
    expect(traceForDecision([trace()], iso(T0 + 4 * H))).toBeNull();
    expect(traceForDecision(null, iso(T0))).toBeNull();
  });

  it('shows the engine entry, barriers, expiry, path, costs and final observation; only the ATR stays reconstructed', () => {
    const t = inspectTarget(inspection(), trace(), { times, timeframe: 'H1' });
    expect(t.source).toBe('engine');
    expect(t.fallbackReason).toBeNull();
    expect(t.entryPrice).toBe(1.10012);
    expect(t.profitBarrier).toBe(1.10412);
    expect(t.className).toBe('longProfitFirst');
    expect(t.netR).toBe(1.88);
    expect(t.resolveIndex).toBe(5);
    expect(t.resolveIndexProvenance).toBe('engine');
    expect(t.path[0].exitHigh).toBe(1.101);
    expect(t.costs?.commission).toBe(0.01);
    expect(t.atr).toBe(0.002); // not sent by the engine
    expect(t.reconstructionDisagrees).toBe(false); // the engine trace replaces the disagreeing reconstruction
    expect(ENGINE_TRACE_GAPS).toContain('ATR value');
  });

  it('falls back to the flagged reconstruction without a trace, with a refused call, or for another decision', () => {
    const none = inspectTarget(inspection(), null, { times, timeframe: 'H1' });
    expect(none.source).toBe('reconstruction');
    expect(none.fallbackReason).toContain('sent no trace');
    expect(none.entryPrice).toBe(1.1001);
    expect(none.resolveIndexProvenance).toBe('reconstructed');
    expect(none.reconstructionDisagrees).toBe(true);
    expect(
      inspectTarget(inspection(), null, { times, timeframe: 'H1' }, 'needs studio.edit')
        .fallbackReason,
    ).toContain('needs studio.edit');
    const other = inspectTarget(inspection(), trace({ anchorUtc: iso(T0 + 5 * H) }), {
      times,
      timeframe: 'H1',
    });
    expect(other.source).toBe('reconstruction');
    expect(other.fallbackReason).toContain('another decision');
  });

  it('places a final observation on the preview bar whose close (or open) it is', () => {
    expect(previewIndexAt(times, 'H1', iso(T0 + 6 * H))).toBe(5);
    expect(previewIndexAt(times, 'H1', times[9])).toBe(8);
    expect(previewIndexAt(times, 'H1', iso(T0 + 99 * H))).toBeNull();
    expect(previewIndexAt(times, 'H1', null)).toBeNull();
  });
});
