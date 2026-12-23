import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { OrderDto } from '@core/api/api.types';
import { MarketDataService } from '@core/services/market-data.service';
import { OrdersService } from '@core/services/orders.service';
import { EA_OPERATOR, EA_READ_ONLY, renderEa } from '../../testing/ea-access.testing';
import { EATradeChartModalComponent } from '../ea-trade-chart-modal/ea-trade-chart-modal.component';
import { EaTradeChartModalStubComponent } from '../ea-trade-chart-modal/ea-trade-chart-modal.stub';
import { EAPendingOrdersPanelComponent } from './ea-pending-orders-panel.component';

const ORDER = {
  id: 77,
  tradeSignalId: 5,
  tradingAccountId: 3,
  symbol: 'GBPUSD',
  orderType: 'Buy',
  executionType: 'Limit',
  quantity: 0.2,
  price: 1.27,
  stopLoss: 1.26,
  takeProfit: 1.29,
  status: 'Pending',
  createdAt: '2026-12-23T08:00:00Z',
} as unknown as OrderDto;

/** Gaps round 2: on the EA page, cancelling an order or dragging its SL/TP needs `access.operator`. */
describe('EAPendingOrdersPanelComponent — the chart for ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const open = async (permissions: readonly string[]) => {
    const cancel = vi.fn();
    const { fixture, render } = await renderEa(EAPendingOrdersPanelComponent, {
      permissions,
      providers: [
        {
          provide: OrdersService,
          useValue: { list: () => of(null), getTiming: () => of(null), cancel },
        },
        { provide: MarketDataService, useValue: { getAccountLivePrice: () => of(null) } },
      ],
      before: () =>
        TestBed.overrideComponent(EAPendingOrdersPanelComponent, {
          remove: { imports: [EATradeChartModalComponent] },
          add: { imports: [EaTradeChartModalStubComponent] },
        }),
    });
    const cmp = fixture.componentInstance as unknown as {
      openChart(o: OrderDto): void;
      onCancelOrder(): void;
    };
    cmp.openChart(ORDER);
    await render();
    const modal = fixture.debugElement.query(By.directive(EaTradeChartModalStubComponent))
      .componentInstance as EaTradeChartModalStubComponent;
    return { modal, cmp, cancel };
  };

  it('opens the chart read-only for an ea.read viewer: no cancel action, no SL/TP drag', async () => {
    const { modal, cmp, cancel } = await open(EA_READ_ONLY);
    expect(modal.selection?.symbol).toBe('GBPUSD');
    expect(modal.selection?.takeProfit).toBe(1.29);
    expect(modal.selection?.action).toBeNull();
    expect(modal.selection?.editable ?? null).toBeNull();
    cmp.onCancelOrder();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('keeps Cancel order and the SL/TP drag for an operator', async () => {
    const { modal } = await open(EA_OPERATOR);
    expect(modal.selection?.action?.label).toBe('Cancel order');
    expect(modal.selection?.editable).toEqual({ kind: 'order', id: 77 });
  });
});
