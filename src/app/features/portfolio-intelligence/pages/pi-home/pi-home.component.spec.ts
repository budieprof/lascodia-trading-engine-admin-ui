import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiHomePageComponent } from './pi-home.component';
import {
  PI_URL,
  listPage,
  ok,
  paged,
  piAccountSummary,
  piComparison,
  piStatistic,
  refused,
  typeInto,
} from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const ACCOUNTS = `${PI_URL}/accounts/summary?currentPage=1&itemCountPerPage=100`;
const LIST = `${PI_URL}/comparisons/list`;
const STATS = `${PI_URL}/statistics/list?currentPage=1&itemCountPerPage=20`;
const isList = (r: { url: string }) => r.url.startsWith(LIST);

describe('PiHomePageComponent (accounts summary, open by id, statistics, newest comparisons)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiHomePageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it("lists the accounts from GET accounts/summary (portfolio.read) with PI's per-account columns and totals-based KPIs", async () => {
    s = setupPi(PiHomePageComponent);
    // No trading-account read: the accounts summary needs portfolio.read only.
    s.http.expectNone((r) => r.url.includes('/trading-account/'));
    s.http.expectOne(ACCOUNTS).flush(
      ok(
        listPage(
          [
            piAccountSummary({ balance: 10250.5, accountType: 'Demo' }),
            piAccountSummary({
              tradingAccountId: 8,
              accountName: 'Paper',
              isPaper: true,
              objectiveVersion: null,
              reconciliationStatus: null,
              authorityLevel: null,
              allocationManaged: true,
              comparisonsStale: 2,
              applicationsOpen: 1,
            }),
          ],
          {
            byKind: { broker: 5, paper: 3 },
            byCurrency: { USD: 6, EUR: 2 },
            flags: { inactive: 1 },
          },
          8,
        ),
      ),
    );
    s.http.expectOne(isList).flush(
      ok(
        listPage(
          [
            piComparison({
              subjectStrategyId: 1209,
              invalidatedAtUtc: '2026-12-20T10:00:00Z',
              invalidationReason: 'Policy v3 changed the sizing stage.',
            }),
          ],
          { byStatus: { Queued: 2, Running: 1, Completed: 40 }, flags: { stale: 4 } },
          43,
        ),
      ),
    );
    s.http.expectOne(STATS).flush(ok(listPage([piStatistic()])));
    await s.render();
    expect(s.q('pi-home-account-7')!.textContent).toContain('Exness Real9');
    const accounts = s.q('pi-home-accounts')!.textContent!;
    expect(accounts).toContain('10,250.50 USD');
    expect(accounts).toContain('Broker Demo');
    expect(s.el.querySelectorAll('[aria-label="Views of account #7"] a').length).toBe(11);
    // The new per-account columns.
    expect(s.q('pi-home-objective-7')!.textContent).toContain('v2');
    expect(s.q('pi-home-objective-8')!.textContent).toContain('Derived default');
    expect(s.q('pi-home-recon-7')!.textContent).toContain('Reconciled');
    expect(s.q('pi-home-recon-8')!.textContent).toContain('not recorded');
    expect(s.q('pi-home-cmp-7')!.textContent).toContain('1 of 4');
    expect(s.q('pi-home-cmp-8')!.textContent).toContain('2 stale');
    expect(s.q('pi-home-dec-7')!.textContent).toContain('2 of 3');
    expect(s.q('pi-home-dec-8')!.textContent).toContain('1 proposed application');
    expect(s.q('pi-home-alloc-7')!.textContent).toContain('Not managed');
    expect(s.q('pi-home-alloc-8')!.textContent).toContain('Managed (live)');
    expect(s.q('pi-home-authority-7')!.textContent).toContain('P2');
    expect(s.q('pi-home-authority-8')!.textContent).toContain('not evaluated');
    // KPIs are the engine's totals, never the rows shown (2 rows, 8 accounts).
    expect(s.q('pi-home-kpi-accounts')!.textContent).toContain('8');
    expect(s.q('pi-home-kpi-broker')!.textContent).toContain('5');
    expect(s.q('pi-home-kpi-paper')!.textContent).toContain('3');
    expect(s.q('pi-home-kpi-currencies')!.textContent).toContain('USD 6');
    expect(s.q('pi-home-kpi-inactive')!.textContent).toContain('1');
    expect(s.q('pi-home-kpi-comparisons-open')!.textContent).toContain('3');
    expect(s.q('pi-home-kpi-comparisons-stale')!.textContent).toContain('4');
    expect(s.el.textContent).toContain('of 43 in the filtered list');
    expect(s.el.textContent).not.toContain('on this page');
    // Comparisons table unchanged.
    expect(s.q('pi-home-comparisons')!.textContent).toContain('#91');
    expect(s.q('pi-home-subject-91')!.getAttribute('href')).toBe('/strategies/1209');
    expect(s.q('pi-home-stale-91')!.textContent).toContain('Stale');
    // 2 rows of 8 → the cap note says so.
    expect(s.q('pi-home-accounts-cap')!.textContent).toContain('of 8 accounts');
  });

  it('an engine without totals leaves the KPIs "not sent" (never a count over the page)', async () => {
    s = setupPi(PiHomePageComponent);
    s.http.expectOne(ACCOUNTS).flush(ok(paged([piAccountSummary()])));
    s.http.expectOne(isList).flush(ok(paged([piComparison()])));
    s.http.expectOne(STATS).flush(ok(listPage([])));
    await s.render();
    expect(s.q('pi-home-kpi-accounts')!.textContent).toContain('—');
    expect(s.el.textContent).toContain('totals not sent by this engine');
    expect(s.q('pi-home-accounts-cap')).toBeNull();
  });

  it("lists the organisation's newest statistics from the engine (no browser memory)", async () => {
    s = setupPi(PiHomePageComponent);
    s.http.expectOne(ACCOUNTS).flush(ok(listPage([])));
    s.http.expectOne(isList).flush(ok(listPage([])));
    s.http.expectOne(STATS).flush(ok(listPage([piStatistic()])));
    await s.render();
    expect(s.q('pi-home-recent-301')!.getAttribute('href')).toContain('statistics/301');
    expect(s.q('pi-home-recent-statistics')!.textContent).toContain('Account #7');
  });

  it('accounts summary not served → not available yet + open by id; comparisons not served → not available yet', async () => {
    s = setupPi(PiHomePageComponent);
    s.http.expectOne(ACCOUNTS).flush(null, { status: 404, statusText: 'Not Found' });
    s.http.expectOne(isList).flush(null, { status: 404, statusText: 'Not Found' });
    s.http.expectOne(STATS).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await s.render();
    expect(s.q('pi-home-accounts-unavailable')!.textContent).toContain('Not available yet');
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
