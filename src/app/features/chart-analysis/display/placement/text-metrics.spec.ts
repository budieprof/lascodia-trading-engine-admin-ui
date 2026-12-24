import { describe, expect, it, vi } from 'vitest';
import { LabelMetrics } from './text-metrics';

describe('label measurements', () => {
  it('caches by font and text and remeasures after a font load and a DPR change', () => {
    const fonts = new EventTarget();
    const measure = vi.fn(() => 10);
    const metrics = new LabelMetrics(measure, fonts);
    metrics.width('12px Arial', 'A');
    metrics.width('12px Arial', 'A');
    metrics.width('13px Arial', 'A');
    expect(measure).toHaveBeenCalledTimes(2);
    fonts.dispatchEvent(new Event('loadingdone'));
    metrics.width('12px Arial', 'A');
    metrics.setPixelRatio(2);
    metrics.width('12px Arial', 'A');
    metrics.setPixelRatio(2);
    metrics.width('12px Arial', 'A');
    expect(measure).toHaveBeenCalledTimes(4);
    metrics.destroy();
  });

  it('keeps exactly the most recent 5000 labels', () => {
    const measure = vi.fn(() => 1);
    const metrics = new LabelMetrics(measure);
    for (let n = 0; n < 5000; n++) metrics.width('f', String(n));
    metrics.width('f', '0');
    metrics.width('f', '5000');
    metrics.width('f', '0');
    expect(measure).toHaveBeenCalledTimes(5001);
    metrics.width('f', '1');
    expect(measure).toHaveBeenCalledTimes(5002);
  });

  it('caps at 220px without splitting a surrogate pair or shortening the exact fit', () => {
    const metrics = new LabelMetrics((_, s) => Array.from(s).length * 10);
    const exact = '📈'.repeat(22);
    expect(metrics.label('f', exact)).toEqual({ text: exact, width: 220 });
    expect(metrics.label('f', exact + 'z')).toEqual({ text: '📈'.repeat(21) + '…', width: 220 });
  });
});
