import { describe, expect, it } from 'vitest';

import { veilStartX } from './cut-veil-primitive';
import { bandXs } from './selection-primitive';
import { firstBarAfter, logicalAtUtc, shiftMsOf, type AxisFrame } from './time-map';

const H = 3600;
/** Six H1 bars from 2025-11-24 16:00 UTC, plotted in a zone one hour ahead (display = UTC + 1 h). */
const UTC0 = 1764000000;
const times = Array.from({ length: 6 }, (_, i) => UTC0 + H + i * H);
const SHIFT = 3_600_000;
/** 10 px per bar, bar 0 at x = 5. */
const frame: AxisFrame = { timesSec: times, shiftMs: SHIFT, xAt: (l) => 5 + l * 10 };

describe('chart-lab selection axis mapping (A-2)', () => {
  it('derives the zone shift from the visible range edge', () => {
    expect(shiftMsOf(times, 2.4, (UTC0 + 2 * H) * 1000)).toBe(SHIFT);
    expect(shiftMsOf([], 0, 0)).toBeNull();
  });

  it('maps UTC instants to logical indexes, interpolated and extrapolated', () => {
    expect(logicalAtUtc(times, SHIFT, UTC0 * 1000)).toBe(0);
    expect(logicalAtUtc(times, SHIFT, (UTC0 + 2.5 * H) * 1000)).toBe(2.5);
    expect(logicalAtUtc(times, SHIFT, (UTC0 + 7 * H) * 1000)).toBe(7);
    expect(logicalAtUtc(times, SHIFT, (UTC0 - H) * 1000)).toBe(-1);
  });

  it('draws the band from half a bar before its first bar to half a bar after its last', () => {
    expect(bandXs(frame, { fromMs: (UTC0 + H) * 1000, toMs: (UTC0 + 3 * H) * 1000 })).toEqual({
      x1: 10,
      x2: 40,
    });
  });

  it('veils from the first bar strictly after the cut; nothing when no bar is after it', () => {
    expect(firstBarAfter(times, SHIFT, (UTC0 + 2 * H) * 1000)).toBe(3);
    expect(veilStartX(frame, (UTC0 + 2 * H) * 1000)).toBe(30);
    expect(veilStartX(frame, (UTC0 + 2 * H + 60) * 1000)).toBe(30);
    expect(veilStartX(frame, (UTC0 + 9 * H) * 1000)).toBeNull();
    expect(veilStartX(frame, (UTC0 - 5 * H) * 1000)).toBe(0);
  });

  it('fails closed: without an axis the veil covers the whole pane', () => {
    expect(veilStartX(null, 0)).toBe(0);
  });
});
