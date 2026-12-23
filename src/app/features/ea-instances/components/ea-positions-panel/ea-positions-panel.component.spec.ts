import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PositionDto } from '@core/api/api.types';
import { MarketDataService } from '@core/services/market-data.service';
import { PositionsService } from '@core/services/positions.service';
import { EA_OPERATOR, EA_READ_ONLY, renderEa } from '../../testing/ea-access.testing';
import { EATradeChartModalComponent } from '../ea-trade-chart-modal/ea-trade-chart-modal.component';
import { EaTradeChartModalStubComponent } from '../ea-trade-chart-modal/ea-trade-chart-modal.stub';
import { EAPositionsPanelComponent } from './ea-positions-panel.component';

const POSITION = {
  id: 41,
  tradingAccountId: 3,
  symbol: 'EURUSD',
  direction: 'Long',
  openLots: 0.5,
  tradedLots: 0.5,
  pnlUnreconciledAt: null,
  averageEntryPrice: 1.1,
  currentPrice: 1.101,
  unrealizedPnL: 5,
  realizedPnL: 0,
  stopLoss: 1.09,
  takeProfit: 1.12,
  openedAt: '2026-12-23T09:00:00Z',
} as unknown as PositionDto;

/** Gaps round 2: on the EA page, closing a position or dragging its SL/TP needs `access.operator`. */
describe('EAPositionsPanelComponent — the chart for ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const open = async (permissions: readonly string[]) => {
    const close = vi.fn();
    const { fixture, render } = await renderEa(EAPositionsPanelComponent, {
      permissions,
      providers: [
        provideRouter([]),
        {
          provide: PositionsService,
          useValue: { list: () => of(null), getTiming: () => of(null), close },
        },
        { provide: MarketDataService, useValue: { getAccountLivePrice: () => of(null) } },
      ],
      before: () =>
        TestBed.overrideComponent(EAPositionsPanelComponent, {
          remove: { imports: [EATradeChartModalComponent] },
          add: { imports: [EaTradeChartModalStubComponent] },
        }),
    });
    const cmp = fixture.componentInstance as unknown as {
      openChart(p: PositionDto): void;
      onClosePosition(): void;
    };
    cmp.openChart(POSITION);
    await render();
    const modal = fixture.debugElement.query(By.directive(EaTradeChartModalStubComponent))
      .componentInstance as EaTradeChartModalStubComponent;
    return { modal, cmp, close };
  };

  it('opens the chart read-only for an ea.read viewer: no close action, no SL/TP drag', async () => {
    const { modal, cmp, close } = await open(EA_READ_ONLY);
    expect(modal.selection?.symbol).toBe('EURUSD');
    expect(modal.selection?.stopLoss).toBe(1.09);
    expect(modal.selection?.action).toBeNull();
    expect(modal.selection?.editable ?? null).toBeNull();
    cmp.onClosePosition();
    expect(close).not.toHaveBeenCalled();
  });

  it('keeps Close position and the SL/TP drag for an operator', async () => {
    const { modal } = await open(EA_OPERATOR);
    expect(modal.selection?.action?.label).toBe('Close position');
    expect(modal.selection?.editable).toEqual({ kind: 'position', id: 41 });
  });
});
