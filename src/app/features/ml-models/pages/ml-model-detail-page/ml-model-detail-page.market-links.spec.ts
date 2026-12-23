import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import type { MLModelDto } from '@core/api/api.types';
import { MLModelsService } from '@core/services/ml-models.service';
import { NotificationService } from '@core/notifications/notification.service';

import { MLModelDetailPageComponent } from './ml-model-detail-page.component';

describe('MLModelDetailPageComponent — SX-2 market links (follow-ups 2026-12-23)', () => {
  function create() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        // An invalid id: the page reads nothing, so the spec can set the model itself.
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'x' })) } },
        { provide: MLModelsService, useValue: {} },
        {
          provide: NotificationService,
          useValue: { success: () => undefined, error: () => undefined },
        },
      ],
    });
    return TestBed.runInInjectionContext(() => new MLModelDetailPageComponent());
  }

  it('links the regime history of this model with its symbol and timeframe; none without a model', () => {
    const cmp = create();
    expect(cmp.marketLinks()).toEqual([]);
    cmp.model.set({ id: 12, symbol: 'GBPUSD', timeframe: 'H4' } as unknown as MLModelDto);
    const [rec] = cmp.marketLinks();
    expect(rec.testId).toBe('ml-model-market-records');
    expect(rec.route).toEqual(['/strategy-intelligence/market', 'records']);
    expect(rec.queryParams).toEqual({ modelId: 12, symbol: 'GBPUSD', timeframe: 'H4' });
  });

  it('a model over all symbols (symbol null) links by model only, never a guessed symbol', () => {
    const cmp = create();
    cmp.model.set({ id: 13, symbol: null, timeframe: 'H1' } as unknown as MLModelDto);
    expect(cmp.marketLinks()[0].queryParams).toEqual({ modelId: 13, timeframe: 'H1' });
  });
});
