import { describe, expect, it, vi } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { of } from 'rxjs';

import { ApiService } from '@core/api/api.service';

import { StudioDataApiService } from './studio-data-api.service';

function make() {
  const ok = () => of({ data: null, status: true, message: null, responseCode: '00' });
  const api = { get: vi.fn(ok), post: vi.fn(ok), put: vi.fn(ok) };
  const injector = Injector.create({
    providers: [
      { provide: ApiService, useValue: api },
      { provide: StudioDataApiService, useClass: StudioDataApiService },
    ],
  });
  const svc = runInInjectionContext(injector, () => injector.get(StudioDataApiService));
  return { svc, api };
}

describe('StudioDataApiService (W3/W4 routes)', () => {
  it('reads data sources, a run dataset and cost scenarios silently', () => {
    const { svc, api } = make();
    svc.dataSources();
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/data-sources', { silent: true });
    svc.dataSources('EUR/USD');
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/data-sources?symbol=EUR%2FUSD', {
      silent: true,
    });
    svc.searchDataSources({ search: ' EUR/USD ', currentPage: 3, itemCountPerPage: 200 });
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/data-sources?search=EUR%2FUSD&currentPage=3&itemCountPerPage=200',
      { silent: true },
    );
    svc.searchDataSources({});
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/data-sources?currentPage=1&itemCountPerPage=50',
      { silent: true },
    );
    // Gaps round 2: the engine's sort keys; the timeframe rides only with the coverage keys.
    svc.searchDataSources({
      currentPage: 2,
      itemCountPerPage: 25,
      sortBy: 'lastUpdate',
      sortDirection: 'desc',
      sortTimeframe: 'D1',
    });
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/data-sources?currentPage=2&itemCountPerPage=25&sortBy=lastUpdate&sortDirection=desc&sortTimeframe=D1',
      { silent: true },
    );
    svc.searchDataSources({ sortBy: 'symbol', sortDirection: 'asc', sortTimeframe: 'D1' });
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/data-sources?currentPage=1&itemCountPerPage=50&sortBy=symbol&sortDirection=asc',
      { silent: true },
    );
    svc.searchDataSources({ sortDirection: 'desc', sortTimeframe: 'H4' });
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/data-sources?currentPage=1&itemCountPerPage=50',
      { silent: true },
    );
    svc.runDataset(41);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/runs/41/dataset', { silent: true });
    svc.costScenarios(41);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/runs/41/cost-scenarios', {
      silent: true,
    });
    svc.replayCostScenarios(41, [{ id: 'wide', spreadPips: 3 }]);
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/runs/41/cost-scenarios',
      { scenarios: [{ id: 'wide', spreadPips: 3 }] },
      { silent: true },
    );
  });

  it('sends only the diagnostics and target-preview fields that are set', () => {
    const { svc, api } = make();
    svc.featureDiagnostics(7, { studyJson: '{}', featureSource: 's', horizons: [], maxBars: null });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/feature-diagnostics',
      { studyJson: '{}', featureSource: 's' },
      { silent: true },
    );
    svc.featureDiagnostics(7, {
      studyJson: '{}',
      featureSource: 's',
      horizons: [1, 24],
      maxBars: 2000,
      symbol: 'GBPUSD',
      fromUtc: '2020-01-01T00:00:00Z',
    });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/feature-diagnostics',
      {
        studyJson: '{}',
        featureSource: 's',
        symbol: 'GBPUSD',
        fromUtc: '2020-01-01T00:00:00Z',
        maxBars: 2000,
        horizons: [1, 24],
      },
      { silent: true },
    );
    svc.targetPreview(7, {
      studyJson: '{}',
      featureSource: 's',
      fromUtc: '2020-01-01T00:00:00Z',
      take: 1,
    });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/target-preview',
      { studyJson: '{}', featureSource: 's', fromUtc: '2020-01-01T00:00:00Z', take: 1 },
      { silent: true },
    );
  });

  it('lists and copies mined features, reads the target catalogue and saves a target alone', () => {
    const { svc, api } = make();
    svc.minedFeatures({ symbol: 'EURUSD', timeframe: 'H1', status: null, take: 100 });
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/mined-features?symbol=EURUSD&timeframe=H1&take=100',
      { silent: true },
    );
    svc.minedFeatures();
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/mined-features', { silent: true });
    svc.copyMinedFeature(12, { studyId: 7, draftVersion: 4, outputName: 'm12' });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/mined-features/12/copy-as-draft',
      { studyId: 7, draftVersion: 4, outputName: 'm12' },
      { silent: true },
    );
    svc.targetCatalog();
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/target-catalog', { silent: true });
    svc.saveTarget(7, 4, { type: 'longBarrierFirst', horizonBars: 48 });
    expect(api.put).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/draft/target',
      { draftVersion: 4, target: { type: 'longBarrierFirst', horizonBars: 48 } },
      { silent: true },
    );
  });
});
