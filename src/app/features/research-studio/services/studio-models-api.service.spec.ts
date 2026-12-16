import { describe, expect, it, vi } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { of } from 'rxjs';

import { ApiService } from '@core/api/api.service';

import { StudioModelsApiService } from './studio-models-api.service';

function make() {
  const env = { data: null, status: true, message: null, responseCode: '00' };
  const api = { get: vi.fn(() => of(env)), post: vi.fn(() => of(env)) };
  const injector = Injector.create({
    providers: [
      { provide: ApiService, useValue: api },
      { provide: StudioModelsApiService, useClass: StudioModelsApiService },
    ],
  });
  const svc = runInInjectionContext(injector, () => injector.get(StudioModelsApiService));
  return { svc, api };
}

describe('StudioModelsApiService', () => {
  it('reads the W5 routes silently', () => {
    const { svc, api } = make();
    svc.capabilities();
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/capabilities', { silent: true });
    svc.searches(41);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/runs/41/searches', { silent: true });
    svc.reproductions(41);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/runs/41/reproductions', {
      silent: true,
    });
    svc.significance(41);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/runs/41/significance', {
      silent: true,
    });
    svc.champion(501);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/trials/501/champion', {
      silent: true,
    });
    svc.champion(501, 'GBP/USD');
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/trials/501/champion?symbol=GBP%2FUSD',
      { silent: true },
    );
  });

  it('reproduces with the idempotency key and the optional tolerances', () => {
    const { svc, api } = make();
    svc.reproduce(41, {
      idempotencyKey: 'k-1',
      probabilityTolerance: 1e-6,
      metricTolerance: null,
      requireIdenticalModels: true,
    });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/runs/41/reproduce',
      {
        idempotencyKey: 'k-1',
        probabilityTolerance: 1e-6,
        metricTolerance: null,
        requireIdenticalModels: true,
      },
      { silent: true },
    );
  });

  it('reads a page of training examples with fold, partition, excluded and paging (W11d)', () => {
    const { svc, api } = make();
    svc.trialExamples(501, {
      fold: 2,
      partition: 'calibration',
      excluded: true,
      currentPage: 3,
      itemCountPerPage: 200,
    });
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/trials/501/examples?fold=2&partition=calibration&excluded=true&currentPage=3&itemCountPerPage=200',
      { silent: true },
    );
    svc.trialExamples(501, {
      fold: null,
      partition: 'fit',
      excluded: false,
      currentPage: 1,
      itemCountPerPage: 50,
    });
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/trials/501/examples?partition=fit&excluded=false&currentPage=1&itemCountPerPage=50',
      { silent: true },
    );
  });
});
