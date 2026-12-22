import { describe, expect, it, vi } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { of, type Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';

import { RI_BASE } from './ri-api.service';
import { RiJudgmentApiService } from './ri-judgment-api.service';

interface Case {
  name: string;
  call: () => Observable<unknown>;
  method: 'GET' | 'POST';
  url: string;
  body?: unknown;
}

/**
 * Every RI-8 route (engine `ResearchIntelligenceJudgmentController`): verb, path, FLAT query parameters (these routes bind
 * `[FromQuery]`, never a nested `filter`), defaults and bodies — and every call silent (the pages show the engine's words).
 * The HTTP round trip, envelopes, refusals and paging are exercised by the page specs.
 */
describe('RiJudgmentApiService (RI-8 routes, verbs, bodies)', () => {
  const okEnv = { data: null, status: true, message: null, responseCode: '00' };
  const api = { get: vi.fn(() => of(okEnv)), post: vi.fn(() => of(okEnv)) };
  const injector = Injector.create({
    providers: [
      { provide: ApiService, useValue: api },
      { provide: RiJudgmentApiService, useClass: RiJudgmentApiService },
    ],
  });
  const j = runInInjectionContext(injector, () => injector.get(RiJudgmentApiService));

  const cases: Case[] = [
    {
      name: 'descriptors (defaults: current only, page 1 of 20)',
      call: () => j.descriptors(),
      method: 'GET',
      url: '/descriptors/list?currentOnly=true&currentPage=1&itemCountPerPage=20',
    },
    {
      name: 'descriptors filtered',
      call: () =>
        j.descriptors({
          sourceKind: 'LedgerUnit',
          status: 'Ambiguous',
          search: 'T33 & co',
          currentOnly: false,
          currentPage: 3,
          itemCountPerPage: 50,
        }),
      method: 'GET',
      url: '/descriptors/list?sourceKind=LedgerUnit&status=Ambiguous&search=T33%20%26%20co&currentOnly=false&currentPage=3&itemCountPerPage=50',
    },
    { name: 'descriptor', call: () => j.descriptor(31), method: 'GET', url: '/descriptors/31' },
    {
      name: 'backfill',
      call: () => j.backfillDescriptors(),
      method: 'POST',
      url: '/descriptors/backfill',
      body: {},
    },
    {
      name: 'related by question',
      call: () => j.related({ q: 'compression EURUSD' }),
      method: 'GET',
      url: '/related?q=compression%20EURUSD&take=10',
    },
    {
      name: 'related by record',
      call: () => j.related({ subjectKind: 'descriptor', subjectId: 31, take: 25 }),
      method: 'GET',
      url: '/related?subjectKind=descriptor&subjectId=31&take=25',
    },
    { name: 'suites', call: () => j.benchmarkSuites(), method: 'GET', url: '/benchmark/suites' },
    {
      name: 'runs',
      call: () => j.benchmarkRuns({ currentPage: 2 }),
      method: 'GET',
      url: '/benchmark/runs/list?currentPage=2&itemCountPerPage=20',
    },
    { name: 'run', call: () => j.benchmarkRun(4), method: 'GET', url: '/benchmark/runs/4' },
    {
      name: 'results (defaults)',
      call: () => j.benchmarkResults(4),
      method: 'GET',
      url: '/benchmark/runs/4/results?currentPage=1&itemCountPerPage=50',
    },
    {
      name: 'results filtered (passed=false keeps the false)',
      call: () =>
        j.benchmarkResults(4, { passed: false, variant: 'NoMatchControl', currentPage: 2 }),
      method: 'GET',
      url: '/benchmark/runs/4/results?passed=false&variant=NoMatchControl&currentPage=2&itemCountPerPage=50',
    },
    {
      name: 'start run',
      call: () =>
        j.startBenchmarkRun({
          mode: 'realModel',
          retrieval: 'memorySearch',
          label: 'baseline',
          mandateId: 12,
        }),
      method: 'POST',
      url: '/benchmark/runs',
      body: { mode: 'realModel', retrieval: 'memorySearch', label: 'baseline', mandateId: 12 },
    },
    { name: 'sealed (all kinds)', call: () => j.sealed(), method: 'GET', url: '/sealing/list' },
    {
      name: 'sealed (one kind)',
      call: () => j.sealed('benchmarkCase'),
      method: 'GET',
      url: '/sealing/list?kind=benchmarkCase',
    },
    {
      name: 'seal',
      call: () => j.setSeal(true, { kind: 'question', id: 77, reason: 'held out' }),
      method: 'POST',
      url: '/sealing/seal',
      body: { kind: 'question', id: 77, reason: 'held out' },
    },
    {
      name: 'unseal',
      call: () => j.setSeal(false, { kind: 'finding', id: 5, reason: 'released' }),
      method: 'POST',
      url: '/sealing/unseal',
      body: { kind: 'finding', id: 5, reason: 'released' },
    },
  ];

  it('every call hits its route with its verb and body, silently', () => {
    for (const c of cases) {
      api.get.mockClear();
      api.post.mockClear();
      c.call();
      const fn = c.method === 'GET' ? api.get : api.post;
      expect(fn, c.name).toHaveBeenCalledTimes(1);
      const args = fn.mock.calls[0] as unknown[];
      expect(args[0], c.name).toBe(`${RI_BASE}${c.url}`);
      if (c.method === 'GET') expect(args[1], c.name).toEqual({ silent: true });
      else {
        expect(args[1], c.name).toEqual(c.body);
        expect(args[2], c.name).toEqual({ silent: true });
      }
    }
  });

  it('covers all 12 RI-8 method/path combinations of the engine reference', () => {
    const combos = new Set(
      cases.map((c) => `${c.method} ${c.url.split('?')[0].replace(/\/\d+/g, '/{id}')}`),
    );
    expect([...combos].sort()).toEqual(
      [
        'GET /benchmark/runs/list',
        'GET /benchmark/runs/{id}',
        'GET /benchmark/runs/{id}/results',
        'GET /benchmark/suites',
        'GET /descriptors/list',
        'GET /descriptors/{id}',
        'GET /related',
        'GET /sealing/list',
        'POST /benchmark/runs',
        'POST /descriptors/backfill',
        'POST /sealing/seal',
        'POST /sealing/unseal',
      ].sort(),
    );
  });
});
