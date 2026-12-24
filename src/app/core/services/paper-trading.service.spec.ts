import { Injector, runInInjectionContext } from '@angular/core';
import { describe, it, expect, vi } from 'vitest';
import { ApiService } from '@core/api/api.service';

import { normalisePaperStatus, PaperTradingService } from './paper-trading.service';

it('keeps the chart GET unchanged unless strategy IDs are supplied', () => {
  const get = vi.fn();
  const injector = Injector.create({ providers: [{ provide: ApiService, useValue: { get } }] });
  const service = runInInjectionContext(injector, () => new PaperTradingService());
  service.getChartTrades('EURUSD');
  service.getChartTrades('EUR/USD', 30, [1208, 1209, 1208]);
  expect(get.mock.calls).toEqual([
    ['/paper-trading/executions/chart?symbol=EURUSD&days=30', { silent: true }],
    [
      '/paper-trading/executions/chart?symbol=EUR%2FUSD&days=30&strategyIds=1208&strategyIds=1209',
      { silent: true },
    ],
  ]);
});

describe('normalisePaperStatus', () => {
  it('turns the engine’s bare boolean into a status (true = paper mode)', () => {
    expect(normalisePaperStatus(true)).toEqual({ isPaperMode: true });
  });

  it('keeps live mode (false is a value, not "no data")', () => {
    expect(normalisePaperStatus(false)).toEqual({ isPaperMode: false });
  });

  it('passes a full status object through', () => {
    const dto = { isPaperMode: true, reason: 'drill', changedAt: '2026-11-16T00:00:00Z' };
    expect(normalisePaperStatus(dto)).toBe(dto);
  });

  it('rejects anything else', () => {
    expect(normalisePaperStatus(null)).toBeNull();
    expect(normalisePaperStatus(undefined)).toBeNull();
    expect(normalisePaperStatus({} as never)).toBeNull();
  });
});
