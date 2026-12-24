import { describe, expect, it } from 'vitest';

import { bandLabel, reliabilityAlt, reliabilityOptions, reliabilityTable } from './ri-calibration';
import type { CalibrationBand } from '../types/ri-method.types';

const band = (over: Partial<CalibrationBand>): CalibrationBand => ({
  band: 0,
  from: 0,
  to: 0.1,
  n: 4,
  meanProbability: 0.05,
  observed: 0.25,
  wilsonLower: 0.05,
  wilsonUpper: 0.7,
  ...over,
});

const view = {
  calibration: [
    band({
      band: 3,
      from: 0.3,
      to: 0.4,
      n: 10,
      meanProbability: 0.35,
      observed: 0.4,
      wilsonLower: 0.17,
      wilsonUpper: 0.69,
    }),
    band({ band: 0 }),
    band({
      band: 5,
      from: 0.5,
      to: 0.6,
      n: 0,
      meanProbability: null,
      observed: null,
      wilsonLower: null,
      wilsonUpper: null,
    }),
    band({
      band: 7,
      from: 0.7,
      to: 0.8,
      n: 2,
      observed: null,
      wilsonLower: null,
      wilsonUpper: null,
    }),
  ],
};

describe('RI reliability chart', () => {
  it('draws only used bands in band order, in %, with the mean forecast as the reference and unknown as a gap', () => {
    const o = reliabilityOptions(view, false) as unknown as {
      xAxis: { data: string[] };
      yAxis: { min: number; max: number };
      series: { name: string; type: string; data: unknown[] }[];
    };
    expect(o.xAxis.data).toEqual(['0–10 %', '30–40 %', '70–80 %']);
    expect(o.yAxis.min).toBe(0);
    expect(o.yAxis.max).toBe(100);
    const observed = o.series.find((s) => s.name === 'Observed')!;
    expect(observed.data).toEqual([25, 40, null]);
    const ref = o.series.find((s) => s.name.startsWith('Mean forecast'))!;
    expect(ref.data).toEqual([5, 35, 5]);
    const iv = o.series.find((s) => s.type === 'custom')!;
    // A missing interval end is null (not drawn), never 0.
    expect(iv.data[2]).toEqual(['70–80 %', null, null, null]);
  });

  it('the table lists the same numbers as the band table; nothing to draw is empty', () => {
    const t = reliabilityTable(view)!;
    expect(t.columns).toEqual([
      'Band (%)',
      'Forecasts',
      'Mean forecast',
      'Observed',
      '95 % interval',
    ]);
    expect(t.rows).toHaveLength(3);
    expect(t.rows[1]).toEqual(['30 %–40 %', 10, '35.0 %', '40.0 %', '17.0 % … 69.0 %']);
    expect(t.rows[2][3]).toBe('—');
    expect(reliabilityTable({ calibration: [] })).toBeNull();
    expect(reliabilityOptions({ calibration: [] }, true)).toEqual({});
  });

  it('labels and the screen-reader sentence', () => {
    expect(bandLabel({ from: 0.9, to: 1 })).toBe('90–100 %');
    expect(reliabilityAlt(view, 'Decision change')).toContain('3 calibration bands');
    expect(reliabilityAlt(view, 'Decision change')).toContain('0–10 %');
    expect(reliabilityAlt({ calibration: [] }, 'Durability')).toBe(
      'Durability: no scored forecast yet.',
    );
  });
});
