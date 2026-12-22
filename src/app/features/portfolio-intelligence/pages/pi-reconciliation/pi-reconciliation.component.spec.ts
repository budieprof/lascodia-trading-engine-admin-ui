import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiReconciliationPageComponent } from './pi-reconciliation.component';
import { PI_URL, ok, piReconciliation, refused } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const REC = `${PI_URL}/accounts/7/reconciliation`;
const isRec = (r: { url: string }) => r.url.startsWith(REC);

describe('PiReconciliationPageComponent (FR-P04)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiReconciliationPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('shows status, unexplained differences, labelled trades and missing-data periods', async () => {
    s = setupPi(PiReconciliationPageComponent);
    const req = s.http.expectOne(isRec);
    expect(req.request.urlWithParams).toBe(REC);
    req.flush(ok(piReconciliation()));
    await s.render();
    expect(s.q('pi-rec-status')!.textContent).toContain('Unreconciled');
    expect(s.q('pi-rec-origin')!.textContent).toContain('Stored report #55');
    expect(s.q('pi-rec-diff-count')!.textContent).toContain('1');
    expect(s.q('pi-rec-differences')!.textContent).toContain(
      'balance change -500.00 vs ledger -450.00',
    );
    expect(s.q('pi-rec-labels')!.textContent).toContain('external position');
    expect(s.q('pi-rec-missing-list')!.textContent).toContain('before capture started');
    expect(s.q('pi-rec-months-table')!.textContent).toContain('outside');
    // Trade nets carry the report's currency.
    expect(s.q('pi-rec-trade-net-501')!.textContent).toMatch(/USD/);
    // Every trade links to its position, order and signal (brief D6); the trades are no longer hidden in a <details>.
    expect(s.q('pi-rec-position-501')!.getAttribute('href')).toBe('/positions/501');
    const trades = s.q('pi-rec-trades-table')!;
    expect(trades.querySelector('a[href="/orders/77"]')).not.toBeNull();
    expect(trades.querySelector('a[href="/trade-signals/900"]')).not.toBeNull();
    // Months are UTC calendar months, said in the header; amounts name the currency.
    expect(s.q('pi-rec-months-table')!.textContent).toContain('Month (UTC)');
    expect(s.q('pi-rec-months-table')!.textContent).toContain('(USD)');
  });

  it('“Compute now” asks for a fresh, read-only report over the window', async () => {
    s = setupPi(PiReconciliationPageComponent);
    s.http.expectOne(isRec).flush(ok(piReconciliation()));
    await s.render();
    (s.q('pi-rec-compute') as HTMLButtonElement).click();
    const req = s.http.expectOne(isRec);
    expect(req.request.method).toBe('GET');
    expect(req.request.urlWithParams).toContain('fresh=true');
    req.flush(ok(piReconciliation({ stored: false, id: null })));
    await s.render();
    expect(s.q('pi-rec-origin')!.textContent).toContain('Computed now, not stored');
  });

  it('a window refusal is an error with the engine’s words', async () => {
    s = setupPi(PiReconciliationPageComponent);
    s.http.expectOne(isRec).flush(refused('from must precede to, at most 400 days apart.', '-11'));
    await s.render();
    expect(s.q('rs-panel-error')!.textContent).toContain('at most 400 days');
  });
});
