import { describe, expect, it, vi } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { of } from 'rxjs';

import { ApiService } from '@core/api/api.service';

import { StudioDeployApiService } from './studio-deploy-api.service';

function make() {
  const ok = () => of({ data: null, status: true, message: null, responseCode: '00' });
  const api = { get: vi.fn(ok), post: vi.fn(ok), put: vi.fn(ok) };
  const injector = Injector.create({
    providers: [
      { provide: ApiService, useValue: api },
      { provide: StudioDeployApiService, useClass: StudioDeployApiService },
    ],
  });
  const svc = runInInjectionContext(injector, () => injector.get(StudioDeployApiService));
  return { svc, api };
}

const S = { silent: true };

describe('StudioDeployApiService (W6)', () => {
  it('reads bindings, candidates, inspector, decisions and evidence on the engine routes', () => {
    const { svc, api } = make();
    svc.bindings();
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/bindings', S);
    svc.bindings({ includeArchived: true, strategyId: 9 });
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/bindings?includeArchived=true&strategyId=9',
      S,
    );
    svc.binding(4);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/bindings/4', S);
    svc.candidate(70);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/candidates/70', S);
    svc.candidate(70, 4);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/candidates/70?bindingId=4', S);
    svc.inspector(4);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/bindings/4/inspector', S);
    svc.decisions(4, { strategyId: 2, skip: 50, take: 50 });
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/bindings/4/decisions?strategyId=2&skip=50&take=50',
      S,
    );
    svc.decisions(4);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/bindings/4/decisions', S);
    svc.evidence(4, 70, 'Live');
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/bindings/4/evidence?releaseId=70&phase=Live',
      S,
    );
  });

  it('sends the documented write bodies', () => {
    const { svc, api } = make();
    svc.createBinding({ alias: 'a', trialId: 3, usage: 'Required' });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/bindings',
      { alias: 'a', trialId: 3, usage: 'Required' },
      S,
    );
    svc.updateBinding(4, { expectedVersion: 2, archive: true });
    expect(api.put).toHaveBeenLastCalledWith(
      '/research-studio/bindings/4',
      { expectedVersion: 2, archive: true },
      S,
    );
    svc.createCandidate({ trialId: 3, bindingId: 4 });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/candidates',
      { trialId: 3, bindingId: 4 },
      S,
    );
    svc.qualify(4, {
      releaseId: 70,
      phase: 'Paper',
      expectedVersion: 2,
      reason: 'shadow ok',
      promotionPolicy: 'Auto',
    });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/bindings/4/qualify',
      {
        releaseId: 70,
        phase: 'Paper',
        expectedVersion: 2,
        reason: 'shadow ok',
        promotionPolicy: 'Auto',
      },
      S,
    );
    svc.rollback(4, { phase: 'Live', reason: 'drift' });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/bindings/4/rollback',
      { phase: 'Live', reason: 'drift' },
      S,
    );
    svc.checkAliases({ source: 'x', symbol: 'EURUSD', timeframe: 'H1' });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/aliases/check',
      { source: 'x', symbol: 'EURUSD', timeframe: 'H1' },
      S,
    );
  });
});
