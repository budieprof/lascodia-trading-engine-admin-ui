import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { of, type Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';

import { PI_BASE, PiApiService, PiCompareApiService, piQuery } from './pi-api.service';
import { piObjectiveDocument } from '../testing/pi-fixtures';

describe('piQuery', () => {
  it('drops null, undefined and empty values and encodes the rest', () => {
    expect(piQuery({ a: null, b: undefined, c: '' })).toBe('');
    expect(piQuery({ from: '2026-12-01T00:00:00Z', limit: 0, fresh: false })).toBe(
      '?from=2026-12-01T00%3A00%3A00Z&limit=0&fresh=false',
    );
  });
});

describe('Portfolio Intelligence API services (routes, verbs, bodies — engine PI-1 / PI-2 contracts)', () => {
  const okEnv = { data: null, status: true, message: null, responseCode: '00' };
  const api = {
    get: vi.fn((..._a: unknown[]) => of(okEnv)),
    post: vi.fn((..._a: unknown[]) => of(okEnv)),
    put: vi.fn((..._a: unknown[]) => of(okEnv)),
  };
  let pi: PiApiService;
  let cmp: PiCompareApiService;

  beforeEach(() => {
    vi.clearAllMocks();
    const injector = Injector.create({ providers: [{ provide: ApiService, useValue: api }] });
    runInInjectionContext(injector, () => {
      pi = new PiApiService();
      cmp = new PiCompareApiService();
    });
  });

  const cases: {
    name: string;
    call: () => Observable<unknown>;
    method: 'get' | 'post' | 'put';
    url: string;
    body?: unknown;
  }[] = [
    {
      name: 'objective',
      call: () => pi.objective(7),
      method: 'get',
      url: `${PI_BASE}/accounts/7/objective`,
    },
    {
      name: 'history',
      call: () => pi.objectiveHistory(7),
      method: 'get',
      url: `${PI_BASE}/accounts/7/objective/history`,
    },
    {
      name: 'update objective',
      call: () =>
        pi.updateObjective(7, {
          document: piObjectiveDocument(),
          reason: 'why',
          expectedVersion: 2,
        }),
      method: 'put',
      url: `${PI_BASE}/accounts/7/objective`,
      body: { document: piObjectiveDocument(), reason: 'why', expectedVersion: 2 },
    },
    { name: 'rules', call: () => pi.rules(7), method: 'get', url: `${PI_BASE}/accounts/7/rules` },
    {
      name: 'timeline window',
      call: () => pi.timeline(7, { from: '2026-12-01T00:00:00Z', to: null }),
      method: 'get',
      url: `${PI_BASE}/accounts/7/timeline?from=2026-12-01T00%3A00%3A00Z`,
    },
    {
      name: 'opportunities with stage and limit',
      call: () => pi.opportunities(7, { stage: 'Blocked', limit: 500 }),
      method: 'get',
      url: `${PI_BASE}/accounts/7/opportunities?stage=Blocked&limit=500`,
    },
    {
      name: 'cost model',
      call: () => pi.costModel(7),
      method: 'get',
      url: `${PI_BASE}/accounts/7/cost-model`,
    },
    {
      name: 'stored reconciliation',
      call: () => pi.reconciliation(7),
      method: 'get',
      url: `${PI_BASE}/accounts/7/reconciliation`,
    },
    {
      name: 'fresh reconciliation',
      call: () => pi.reconciliation(7, { fresh: true, from: '2026-11-01T00:00:00Z' }),
      method: 'get',
      url: `${PI_BASE}/accounts/7/reconciliation?fresh=true&from=2026-11-01T00%3A00%3A00Z`,
    },
    {
      name: 'statistic',
      call: () => pi.statistic(301),
      method: 'get',
      url: `${PI_BASE}/statistics/301`,
    },
    { name: 'status', call: () => pi.status(), method: 'get', url: `${PI_BASE}/admin/status` },
    {
      name: 'pause (organisation)',
      call: () => pi.setPause(true, { scope: 'tenant', reason: 'incident' }),
      method: 'post',
      url: `${PI_BASE}/admin/pause`,
      body: { scope: 'tenant', reason: 'incident' },
    },
    {
      name: 'resume (platform-wide)',
      call: () => pi.setPause(false, { scope: 'global', reason: 'over' }),
      method: 'post',
      url: `${PI_BASE}/admin/resume`,
      body: { scope: 'global', reason: 'over' },
    },
    {
      name: 'comparison list',
      call: () => cmp.list({ strategyId: 3, itemCountPerPage: 10 }),
      method: 'get',
      url: `${PI_BASE}/comparisons/list?strategyId=3&itemCountPerPage=10`,
    },
    {
      name: 'comparison',
      call: () => cmp.get(91),
      method: 'get',
      url: `${PI_BASE}/comparisons/91`,
    },
    {
      name: 'first divergences',
      call: () => cmp.divergences(91, { alternativeId: 403, firstOnly: true }),
      method: 'get',
      url: `${PI_BASE}/comparisons/91/divergences?alternativeId=403&firstOnly=true`,
    },
    {
      name: 'attribution',
      call: () => cmp.attribution(91),
      method: 'get',
      url: `${PI_BASE}/comparisons/91/attribution`,
    },
    {
      name: 'queue',
      call: () =>
        cmp.queue({ kind: 'WhatDidThisAdd', tradingAccountId: 7, subjectStrategyIds: [3] }),
      method: 'post',
      url: `${PI_BASE}/comparisons`,
      body: { kind: 'WhatDidThisAdd', tradingAccountId: 7, subjectStrategyIds: [3] },
    },
  ];

  for (const c of cases) {
    it(`${c.name}: ${c.method.toUpperCase()} ${c.url}`, () => {
      c.call().subscribe();
      const fn = api[c.method];
      expect(fn).toHaveBeenCalledTimes(1);
      const args = fn.mock.calls[0];
      expect(args[0]).toBe(c.url);
      if (c.body !== undefined) expect(args[1]).toEqual(c.body);
      // Every call is silent: the page shows the engine's words in place.
      expect(args[args.length - 1]).toEqual({ silent: true });
    });
  }
});
