import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiPoliciesPageComponent } from './pi-policies.component';
import { PI_URL, listPage, ok, paged } from '../../testing/pi-fixtures';
import { piPolicyListRow } from '../../testing/pi-author-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const ACCOUNTS = 'http://test/api/v1/lascodia-trading-engine/trading-account/list';

describe('PiPoliciesPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiPoliciesPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  /** The account picker's read: refused here, so the picker falls back to the id box. */
  function refuseAccounts(): void {
    s!.http
      .expectOne(ACCOUNTS)
      .flush({ status: false, responseCode: '-403', message: 'no', data: null });
  }

  it('lists policies with saved / stale counts; New needs portfolio.manage', async () => {
    s = setupPi(PiPoliciesPageComponent, { permissions: ['portfolio.read', 'portfolio.manage'] });
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/policies?`))
      .flush(ok(paged([piPolicyListRow()])));
    refuseAccounts();
    await s.render();
    expect(s.q('pi-pols-row-41')!.textContent).toContain('1 (0 stale)');
    expect(s.q('pi-pol-new')).not.toBeNull();
    // A record link looks like one and names the policy.
    const link = s.q('pi-pols-row-41')!.querySelector('a')!;
    expect(link.textContent).toMatch(/^#41 /);
    expect(s.q('pi-pols-pager')!.textContent).toContain('of 1 policies');
  });

  it('a reader gets no New; empty is its own state', async () => {
    s = setupPi(PiPoliciesPageComponent, { permissions: ['portfolio.read'] });
    s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/policies?`)).flush(ok(paged([])));
    refuseAccounts();
    await s.render();
    expect(s.q('pi-pol-new')).toBeNull();
    expect(s.el.textContent).toContain('No policy matches');
  });

  it('reads its filters from the URL; a bad account id is refused visibly, never ignored', async () => {
    s = setupPi(PiPoliciesPageComponent, { query: { accountId: 'abc', status: 'Frozen' } });
    const req = s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/policies?`));
    expect(req.request.urlWithParams).toContain('status=Frozen');
    expect(req.request.urlWithParams).not.toContain('accountId=');
    req.flush(ok(paged([])));
    refuseAccounts();
    await s.render();
    expect(s.q('pi-pols-filter-problem')!.textContent).toContain('not an account id');
    expect(s.q('pi-pols-status-Frozen')!.getAttribute('aria-pressed')).toBe('true');
    // The picker fell back to the id box (the account list was refused) and keeps the old test id.
    expect(s.q('pi-pols-account')!.tagName).toBe('INPUT');
  });

  it('a stale comparison is a warn chip, not text in brackets only', async () => {
    s = setupPi(PiPoliciesPageComponent);
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/policies?`))
      .flush(
        ok(
          listPage(
            [{ ...piPolicyListRow(), savedComparisons: 3, staleComparisons: 2 }],
            { byStatus: { Draft: 6, Frozen: 4, Retired: 1 }, flags: { withStaleComparisons: 5 } },
            11,
          ),
        ),
      );
    refuseAccounts();
    await s.render();
    expect(s.q('pi-pols-row-41')!.textContent).toContain('2 stale comparisons');
    // The KPIs are the engine's totals over the filtered list (one row shown, 11 policies).
    expect(s.q('pi-pols-stale-total')!.textContent).toContain('5');
    expect(s.q('pi-pols-total')!.textContent).toContain('11');
    expect(s.q('pi-pols-drafts')!.textContent).toContain('6');
    expect(s.q('pi-pols-frozen')!.textContent).toContain('4');
    expect(s.el.textContent).toContain('of 11 in the filtered list');
    expect(s.el.textContent).not.toContain('on this page');
  });

  it('an engine without totals: the status KPIs read —, the total is the pager', async () => {
    s = setupPi(PiPoliciesPageComponent);
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/policies?`))
      .flush(ok(paged([piPolicyListRow()], 9)));
    refuseAccounts();
    await s.render();
    expect(s.q('pi-pols-total')!.textContent).toContain('9');
    expect(s.q('pi-pols-drafts')!.textContent).toContain('—');
  });
});
