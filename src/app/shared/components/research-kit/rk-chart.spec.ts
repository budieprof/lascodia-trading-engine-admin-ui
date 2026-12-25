import { describe, expect, it } from 'vitest';

import {
  RK_SERIES_DARK,
  RK_SERIES_LIGHT,
  rkAssignSlots,
  rkIntervalSeries,
  rkSeriesColor,
  rkStyleChart,
} from './rk-chart';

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
      yAxis: { name?: string };
      series: {
        data: unknown[];
        lineStyle?: { width: number };
        itemStyle?: { borderWidth: number };
      }[];
    };
    expect(o.color[0]).toBe('#257de0');
    // The value axis name is dropped on purpose (rk-chart.ts, kit §8): the unit sits in the chart's title, where an
    // axis name would collide with the top legend.
    expect(o.yAxis.name).toBeUndefined();
    expect(o.series[0].data).toEqual([1, null]);
    expect(o.series[0].lineStyle?.width).toBe(2);
    expect(o.series[1].itemStyle?.borderWidth).toBe(1);
  });

  it('kit v3: the legend can sit below the plot, or be hidden', () => {
    const below = rkStyleChart({ series: [] }, false, { legend: 'bottom' }) as unknown as {
      legend: { bottom: number; top: string };
      grid: { bottom: number };
    };
    expect(below.legend.bottom).toBe(0);
    expect(below.legend.top).toBe('auto');
    expect(below.grid.bottom).toBe(30);
    const none = rkStyleChart({ series: [] }, false, { legend: 'none' }) as unknown as {
      legend: { show: boolean };
    };
    expect(none.legend.show).toBe(false);
  });

  it('kit v3: interval whiskers keep missing ends as null (never zero)', () => {
    const s = rkIntervalSeries(
      'Brier 95 %',
      [
        { x: 'EURUSD', low: 0.18, high: 0.24, mid: 0.21 },
        { x: 'GBPUSD', low: null, high: null },
      ],
      false,
    ) as { type: string; data: unknown[][] };
    expect(s.type).toBe('custom');
    expect(s.data[0]).toEqual(['EURUSD', 0.18, 0.24, 0.21]);
    expect(s.data[1]).toEqual(['GBPUSD', null, null, null]);
  });
});
