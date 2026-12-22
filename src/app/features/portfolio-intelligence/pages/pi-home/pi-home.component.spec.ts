import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiHomePageComponent } from './pi-home.component';
import { PI_URL, ok, paged, piComparison, refused, typeInto } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const ACCOUNTS = 'http://test/api/v1/lascodia-trading-engine/trading-account/list';
const LIST = `${PI_URL}/comparisons/list`;
const isList = (r: { url: string }) => r.url.startsWith(LIST);

describe('PiHomePageComponent (accounts, open by id, newest comparisons)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiHomePageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('lists the accounts with their views and the newest comparisons', async () => {
    s = setupPi(PiHomePageComponent);
    const acc = s.http.expectOne(ACCOUNTS);
    expect(acc.request.body).toMatchObject({ filter: {}, sortBy: 'Id', sortDirection: 'asc' });
    acc.flush(
      ok(paged([{ id: 7, accountName: 'Exness Real9', accountType: 'Demo', currency: 'USD' }])),
    );
    s.http.expectOne(isList).flush(ok(paged([piComparison()])));
    await s.render();
    expect(s.q('pi-home-account-7')!.textContent).toContain('Exness Real9');
    expect(s.q('pi-home-comparisons')!.textContent).toContain('#91');
  });

  it('accounts refused (no accounts.read) → open by id; comparisons not served → not available yet', async () => {
    s = setupPi(PiHomePageComponent);
    s.http
      .expectOne(ACCOUNTS)
      .flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    s.http.expectOne(isList).flush(null, { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('rs-panel-forbidden')).not.toBeNull();
    expect(s.q('pi-home-comparisons-unavailable')!.textContent).toContain('Not available yet');
    const router = TestBed.inject(Router);
    const nav = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const go = s.q('pi-home-open-go') as HTMLButtonElement;
    typeInto(s.q('pi-home-open-id'), 'abc');
    await s.render();
    expect(go.disabled).toBe(true);
    typeInto(s.q('pi-home-open-id'), '7');
    await s.render();
    expect(go.disabled).toBe(false);
    go.click();
    expect(nav).toHaveBeenCalledWith(['/portfolio-intelligence', 'accounts', 7, 'timeline']);
  });
});
