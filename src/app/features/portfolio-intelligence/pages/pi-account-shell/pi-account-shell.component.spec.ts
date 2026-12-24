import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiAccountShellComponent } from './pi-account-shell.component';
import { PiAccountContext } from '../../services/pi-account-context';
import { ok, refused } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const ACCOUNT = 'http://test/api/v1/lascodia-trading-engine/trading-account/7';

describe('PiAccountShellComponent (account context and views)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiAccountShellComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('sets the account context, names the account and offers every view', async () => {
    s = setupPi(PiAccountShellComponent, { params: { accountId: '7' } });
    s.http.expectOne(ACCOUNT).flush(ok({ id: 7, accountName: 'Exness Real9' }));
    await s.render();
    const ctx = s.fixture.debugElement.injector.get(PiAccountContext);
    expect(ctx.accountId()).toBe(7);
    expect(s.q('pi-account-title')!.textContent).toContain('Exness Real9 · Account #7');
    for (const t of [
      'timeline',
      'objective',
      'opportunities',
      'cost-model',
      'reconciliation',
      'comparisons',
    ])
      expect(s.q('pi-acct-tab-' + t)).not.toBeNull();
  });

  it('links into SX-2: the regime history and the comparisons of this account', async () => {
    s = setupPi(PiAccountShellComponent, {
      params: { accountId: '7' },
      permissions: ['portfolio.read', 'smx.read'],
    });
    s.http.expectOne(ACCOUNT).flush(ok({ id: 7, accountName: 'Exness Real9' }));
    await s.render();
    expect(s.q('pi-account-market-links')).not.toBeNull();
    expect(s.q('pi-account-market-records')!.getAttribute('href')).toContain(
      '/strategy-intelligence/market/records?tradingAccountId=7',
    );
    expect(s.q('pi-account-market-comparisons')!.getAttribute('href')).toContain(
      '/strategy-intelligence/market/comparisons?tradingAccountId=7',
    );
  });

  it('the name is advisory: a refused account read leaves the id', async () => {
    s = setupPi(PiAccountShellComponent, { params: { accountId: '7' } });
    s.http
      .expectOne(ACCOUNT)
      .flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await s.render();
    expect(s.q('pi-account-title')!.textContent!.trim()).toBe('Account #7');
  });

  it('a non-numeric id is not found without any engine call', async () => {
    s = setupPi(PiAccountShellComponent, { params: { accountId: 'x1' } });
    await s.render();
    expect(s.q('pi-account-invalid')!.textContent).toContain('“x1” is not an account id');
    expect(TestBed.inject(PiAccountContext, null)).not.toBeNull();
  });
});
