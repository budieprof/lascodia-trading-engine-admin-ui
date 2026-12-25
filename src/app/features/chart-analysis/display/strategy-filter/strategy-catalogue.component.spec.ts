import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { StrategiesService } from '@core/services/strategies.service';
import { strategyCatalogueFor } from './strategy-catalogue';
import { searchCandidates, strategyCandidates } from './strategy-filter';

function setup(permitted = true) {
  const symbol = signal('eurusd');
  const allowed = signal(permitted);
  const scope = signal('71');
  const user = signal({ userKey: 'u1', tenantId: 35 });
  const requests: Subject<unknown>[] = [];
  const list = vi.fn(() => {
    const result = new Subject<unknown>();
    requests.push(result);
    return result;
  });
  TestBed.configureTestingModule({
    providers: [
      {
        provide: AuthService,
        useValue: {
          hasPermission: (key: string) => allowed() && key === 'strategies.read',
          storageIdentity: user,
        },
      },
      { provide: AccountScopeService, useValue: { accountIdsKey: scope } },
      { provide: StrategiesService, useValue: { list } },
    ],
  });
  const catalogue = TestBed.runInInjectionContext(() => strategyCatalogueFor(symbol));
  TestBed.tick();
  return { catalogue, requests, list, symbol, scope, user, allowed };
}
const response = {
  status: true,
  data: {
    pager: { totalItemCount: 1004 },
    data: [
      { id: 1, symbol: 'EURUSD', name: 'Morning', scriptSource: 'private' },
      { id: 2, symbol: 'GBPUSD', name: 'Evening' },
    ],
  },
};

afterEach(() => TestBed.resetTestingModule());

describe('symbol strategy catalogue', () => {
  it('loads by symbol and keeps only names and ids, without reloading on local filtering or selection', () => {
    const { catalogue, requests, list } = setup();
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({
        filter: { symbol: 'EURUSD', search: '' },
        sortBy: 'name',
        sortDirection: 'asc',
      }),
    );
    requests[0].next(response);
    expect(catalogue.candidates()).toEqual([{ id: 1, name: 'Morning' }]);
    expect(catalogue.notice()).toContain('capped');
    expect(searchCandidates(catalogue.candidates(), 'MORNING')).toHaveLength(1);
    catalogue.accept({ id: 1, name: null, unavailable: true });
    expect(strategyCandidates('EURUSD', [], null, catalogue.candidates())).toEqual([
      { id: 1, name: null, unavailable: true },
    ]);
    TestBed.tick();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('clears old data synchronously and cancels on symbol, scope and identity changes', () => {
    const { catalogue, requests, symbol, scope, user } = setup();
    for (const change of [
      () => symbol.set('GBPUSD'),
      () => scope.set('22'),
      () => user.set({ userKey: 'u2', tenantId: 38 }),
    ]) {
      const old = requests.at(-1)!;
      old.next(response);
      catalogue.accept({ id: 998, name: 'Cached' });
      change();
      expect(catalogue.candidates()).toEqual([]);
      TestBed.tick();
      expect(old.observed).toBe(false);
      old.next(response);
      expect(catalogue.candidates()).toEqual([]);
    }
    expect(requests).toHaveLength(4);
  });

  it('does not read without permission and distinguishes denied and failed reads', () => {
    const { catalogue, requests, allowed, symbol } = setup(false);
    expect(requests).toHaveLength(0);
    expect(catalogue.notice()).toContain('strategies.read');
    allowed.set(true);
    TestBed.tick();
    requests[0].error({ status: 403 });
    expect(catalogue.notice()).toContain('hidden');
    symbol.set('USDJPY');
    TestBed.tick();
    requests[1].error({ status: 500 });
    expect(catalogue.notice()).toContain('unavailable');
  });
});
