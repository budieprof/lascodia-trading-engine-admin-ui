import { describe, expect, it, vi } from 'vitest';

import { ChartAnalysisPageComponent } from './chart-analysis-page.component';

// P1-E / C22: "Show the bar on the chart" on an alert fire (built from the page's prototype, as the other page specs do).

type Page = any;

function page() {
  const p = Object.create(ChartAnalysisPageComponent.prototype) as Page;
  const host = { panToRange: vi.fn() };
  const notify = { info: vi.fn() };
  Object.assign(p, {
    symbol: () => 'EURUSD',
    resolution: () => '60',
    host: () => host,
    notify,
  });
  return { p, host, notify };
}

describe('alert fire → its bar on the chart (P1-E / C22)', () => {
  it('pans the fire bar into view on the same symbol, keeping the zoom (focusBar)', () => {
    const { p, host, notify } = page();
    const bar = Date.UTC(2026, 11, 24, 10);
    p.onAlertFireJump({ symbol: 'eurusd', barTimeMs: bar });
    expect(host.panToRange).toHaveBeenCalledWith(bar - 20 * 3_600_000, bar + 20 * 3_600_000);
    expect(notify.info).not.toHaveBeenCalled();
  });

  it('only says so for a fire on another symbol', () => {
    const { p, host, notify } = page();
    p.onAlertFireJump({ symbol: 'GBPUSD', barTimeMs: 1 });
    expect(host.panToRange).not.toHaveBeenCalled();
    expect(notify.info).toHaveBeenCalledWith(expect.stringContaining('GBPUSD'));
  });
});
