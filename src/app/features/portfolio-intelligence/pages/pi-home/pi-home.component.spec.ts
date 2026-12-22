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
    expect(acc.request.body).toMatchObject({ itemCountPerPage: 100 });
    acc.flush(
      ok(
        paged([
          {
            id: 7,
            accountName: 'Exness Real9',
            accountType: 'Demo',
            currency: 'USD',
            balance: 10250.5,
            equity: 10100,
            isPaper: false,
          },
        ]),
      ),
    );
    s.http
      .expectOne(isList)
      .flush(
        ok(
          paged([
            piComparison({
              subjectStrategyId: 1209,
              invalidatedAtUtc: '2026-12-20T10:00:00Z',
              invalidationReason: 'Policy v3 changed the sizing stage.',
            }),
          ]),
        ),
      );
    await s.render();
    expect(s.q('pi-home-account-7')!.textContent).toContain('Exness Real9');
    // Money carries the account currency; the type chip says what kind of account it is.
    const accounts = s.q('pi-home-accounts')!.textContent!;
    expect(accounts).toContain('10,250.50 USD');
    expect(accounts).toContain('Broker Demo');
    // Every account view is one click away.
    expect(s.el.querySelectorAll('[aria-label="Views of account #7"] a').length).toBe(11);
    expect(s.q('pi-home-comparisons')!.textContent).toContain('#91');
    // The subject strategy is a link, and a stale comparison is flagged.
    expect(s.q('pi-home-subject-91')!.getAttribute('href')).toBe('/strategies/1209');
    expect(s.q('pi-home-stale-91')!.textContent).toContain('Stale');
    // No silent cap: one account of one → no cap note.
    expect(s.q('pi-home-accounts-cap')).toBeNull();
    expect(s.q('pi-home-kpi-accounts')!.textContent).toContain('1');
  });

  it('says so when the organisation has more accounts than the page reads', async () => {
    s = setupPi(PiHomePageComponent);
    s.http
      .expectOne(ACCOUNTS)
      .flush(ok(paged([{ id: 7, accountName: 'A', accountType: 'Demo', currency: 'USD' }], 130)));
    s.http.expectOne(isList).flush(ok(paged([])));
    await s.render();
    expect(s.q('pi-home-accounts-cap')!.textContent).toContain('of 130 accounts');
  });

  it('lists the statistics this person opened recently', async () => {
    const { appStorage } = await import('@core/storage/app-storage');
    appStorage.setItem(
      'lascodia.portfolioIntelligence.recentStatistics',
      JSON.stringify([{ id: 301, name: 'Net result', tradingAccountId: 7, comparisonId: null, openedAtUtc: '2026-12-21T09:00:00Z' }]),
    );
    s = setupPi(PiHomePageComponent);
    s.http.expectOne(ACCOUNTS).flush(ok(paged([])));
    s.http.expectOne(isList).flush(ok(paged([])));
    await s.render();
    expect(s.q('pi-home-recent-301')!.getAttribute('href')).toContain('statistics/301');
    appStorage.removeItem('lascodia.portfolioIntelligence.recentStatistics');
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
