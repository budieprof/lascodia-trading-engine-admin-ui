import { describe, expect, it } from 'vitest';

import { describeChartValues } from './chart-summary';

describe('describeChartValues', () => {
  it('lists a short categorical series value by value', () => {
    expect(
      describeChartValues({
        xAxis: { type: 'category', data: ['EURUSD', 'GBPUSD'] },
        series: [{ type: 'bar', name: 'Sharpe', data: [1.234567, 0.5] }],
      }),
    ).toBe('Sharpe: EURUSD 1.235, GBPUSD 0.5.');
  });

  it('names pie slices from their data items', () => {
    expect(
      describeChartValues({
        series: {
          type: 'pie',
          name: 'Allocation',
          data: [
            { name: 'A', value: 40 },
            { name: 'B', value: 60 },
          ],
        },
      }),
    ).toBe('Allocation: A 40, B 60.');
  });

  it('summarises a long time series by count, range, first and last', () => {
    const data = Array.from({ length: 30 }, (_, i) => [
      `2026-12-${String(i + 1).padStart(2, '0')}`,
      100 + i,
    ]);
    expect(describeChartValues({ series: [{ type: 'line', name: 'Equity', data }] })).toBe(
      'Equity: 30 values from 100 to 129; first 100 (2026-12-01), last 129 (2026-12-30).',
    );
  });

  it('skips series without numbers and answers null when nothing is plotted', () => {
    expect(describeChartValues({ series: [{ type: 'line', data: [null, '—'] }] })).toBeNull();
    expect(describeChartValues({})).toBeNull();
    expect(describeChartValues(null)).toBeNull();
  });

  it('falls back to a numbered series name', () => {
    expect(describeChartValues({ series: [{ type: 'scatter', data: [[1, 2]] }] })).toBe(
      'Series 1: 1 2.',
    );
  });
});
