import { describe, expect, it, vi } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { of, type Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';

import { RI_BASE } from './ri-api.service';
import { RiDeployApiService } from './ri-deploy-api.service';

describe('RiDeployApiService (wave C routes)', () => {
  const okEnv = { data: null, status: true, message: null, responseCode: '00' };
  const http = { get: vi.fn(() => of(okEnv)), post: vi.fn(() => of(okEnv)) };
  const injector = Injector.create({
    providers: [
      { provide: ApiService, useValue: http },
      { provide: RiDeployApiService, useClass: RiDeployApiService },
    ],
  });
  const api = runInInjectionContext(injector, () => injector.get(RiDeployApiService));

  const cases: {
    name: string;
    call: () => Observable<unknown>;
    method: string;
    url: string;
    body?: unknown;
  }[] = [
    {
      name: 'confirmations',
      call: () => api.confirmations({ status: 'Confirmed', registrationId: 9 }),
      method: 'GET',
      url: '/confirmations/list?status=Confirmed&registrationId=9&currentPage=1&itemCountPerPage=20',
    },
    {
      name: 'confirmation',
      call: () => api.confirmation(5),
      method: 'GET',
      url: '/confirmations/5',
    },
    {
      name: 'handoffs',
      call: () => api.handoffs(),
      method: 'GET',
      url: '/handoffs/list?currentPage=1&itemCountPerPage=20',
    },
    { name: 'handoff', call: () => api.handoff(7), method: 'GET', url: '/handoffs/7' },
    {
      name: 'handoffOfStrategy',
      call: () => api.handoffOfStrategy(901),
      method: 'GET',
      url: '/handoffs?strategyId=901',
    },
    {
      name: 'accountability',
      call: () => api.accountability({ handoffId: 7, verdict: 'Diverged' }),
      method: 'GET',
      url: '/accountability/list?handoffId=7&verdict=Diverged&currentPage=1&itemCountPerPage=50',
    },
    { name: 'status', call: () => api.status(), method: 'GET', url: '/deployment/status' },
    {
      name: 'status(account)',
      call: () => api.status(27),
      method: 'GET',
      url: '/deployment/status?tradingAccountId=27',
    },
    {
      name: 'haltHandoff',
      call: () => api.haltHandoff(7, 'diverging badly'),
      method: 'POST',
      url: '/handoffs/7/halt',
      body: { reason: 'diverging badly' },
    },
    {
      name: 'retireHandoff',
      call: () => api.retireHandoff(7, 'diverging badly'),
      method: 'POST',
      url: '/handoffs/7/retire',
      body: { reason: 'diverging badly' },
    },
    {
      name: 'haltDeployment',
      call: () => api.haltDeployment('incident drill'),
      method: 'POST',
      url: '/deployment/halt',
      body: { reason: 'incident drill' },
    },
    {
      name: 'resumeDeployment',
      call: () => api.resumeDeployment('incident over'),
      method: 'POST',
      url: '/deployment/resume',
      body: { reason: 'incident over' },
    },
  ];

  for (const c of cases)
    it(`${c.name}: ${c.method} ${c.url}`, () => {
      http.get.mockClear();
      http.post.mockClear();
      c.call().subscribe();
      const fn = c.method === 'GET' ? http.get : http.post;
      expect(fn).toHaveBeenCalledTimes(1);
      const args = fn.mock.calls[0] as unknown[];
      expect(args[0]).toBe(`${RI_BASE}${c.url}`);
      if (c.body !== undefined) expect(args[1]).toEqual(c.body);
      expect(args[c.method === 'GET' ? 1 : 2]).toEqual({ silent: true });
    });
});
