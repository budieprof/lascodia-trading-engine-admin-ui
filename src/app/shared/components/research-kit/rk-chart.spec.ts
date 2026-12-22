import { describe, expect, it } from 'vitest';

import { RK_SERIES_DARK, RK_SERIES_LIGHT, rkAssignSlots, rkSeriesColor, rkStyleChart } from './rk-chart';

describe('rk-chart (dataviz: fixed order, colour follows the entity, never two y-axes)', () => {
  it('eight validated slots per mode, clamped — a 9th series never gets a generated hue', () => {
    expect(RK_SERIES_LIGHT).toHaveLength(8);
    expect(RK_SERIES_DARK).toHaveLength(8);
    expect(rkSeriesColor(0, false)).toBe('#257de0');
    expect(rkSeriesColor(12, true)).toBe(RK_SERIES_DARK[7]);
  });

  it('keeps a survivor on its slot when others are filtered out', () => {
    const known = rkAssignSlots(['EUR', 'USD', 'GBP']);
    expect(known.get('GBP')).toBe(2);
    rkAssignSlots(['GBP'], known);
    expect(known.get('GBP')).toBe(2);
    rkAssignSlots(['JPY'], known);
    expect(known.get('JPY')).toBe(3);
  });

  it('restyles without touching the data, and keeps one y-axis', () => {
    const o = rkStyleChart(
      {
        xAxis: { type: 'category', data: ['a', 'b'] },
        yAxis: { type: 'value', name: 'USD' },
        series: [
          { name: 'Equity', type: 'line', data: [1, null] },
          { name: 'Fees', type: 'bar', stack: 's', data: [2, 3] },
        ],
      },
      false,
    ) as unknown as {
      color: string[];
      yAxis: { name: string };
      series: { data: unknown[]; lineStyle?: { width: number }; itemStyle?: { borderWidth: number } }[];
    };
    expect(o.color[0]).toBe('#257de0');
    expect(o.yAxis.name).toBe('USD');
    expect(o.series[0].data).toEqual([1, null]);
    expect(o.series[0].lineStyle?.width).toBe(2);
    expect(o.series[1].itemStyle?.borderWidth).toBe(1);
  });
});
