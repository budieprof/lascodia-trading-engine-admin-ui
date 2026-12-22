import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiOpportunitiesPageComponent } from './pi-opportunities.component';
import {
  PI_URL,
  ok,
  piOpportunities,
  piOpportunity,
  refused,
  typeInto,
} from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const OPS = `${PI_URL}/accounts/7/opportunities`;
const isOps = (r: { url: string }) => r.url.startsWith(OPS);

describe('PiOpportunitiesPageComponent (§5.3 opportunity stream explorer)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiOpportunitiesPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('shows coverage (before capture = unavailable), stage counts and the records with reasons', async () => {
    s = setupPi(PiOpportunitiesPageComponent);
    const req = s.http.expectOne(isOps);
    expect(req.request.urlWithParams).toContain('limit=1000');
    req.flush(ok(piOpportunities()));
    await s.render();
    expect(s.q('pi-op-gaps')!.textContent).toContain('before capture started');
    expect(s.q('pi-op-coverage')!.textContent).toContain('3 staged row(s)');
    expect(s.q('pi-op-counts')!.textContent).toContain('Blocked 1');
    const table = s.q('pi-op-table')!.textContent!;
    expect(table).toContain('Max open positions reached (5)');
    expect(table).toContain('capacity.max_open');
    expect(table).toContain('sig:900:acct:7');
    expect(table).toContain('UTC');
  });

  it('the stage filter is sent to the engine; client filters narrow the window', async () => {
    s = setupPi(PiOpportunitiesPageComponent);
    s.http.expectOne(isOps).flush(ok(piOpportunities()));
    await s.render();
    typeInto(s.q('pi-op-symbol'), 'gbp');
    await s.render();
    expect(s.q('pi-op-page')!.textContent).toContain('1–1 of 1');
    typeInto(s.q('pi-op-symbol'), 'zzz');
    await s.render();
    expect(s.q('pi-op-none')).not.toBeNull();
    const stage = s.q('pi-op-stage') as HTMLSelectElement;
    stage.value = 'Rejected';
    stage.dispatchEvent(new Event('change'));
    await s.render();
    (s.q('pi-op-apply') as HTMLButtonElement).click();
    const req = s.http.expectOne(isOps);
    expect(req.request.urlWithParams).toContain('stage=Rejected');
    req.flush(ok(piOpportunities({ records: [] })));
    await s.render();
    expect(s.q('rs-panel-empty')).not.toBeNull();
    // Coverage still shows why the window is empty.
    expect(s.q('pi-op-coverage')).not.toBeNull();
  });

  it('pages 50 at a time and says when the engine truncated the window', async () => {
    s = setupPi(PiOpportunitiesPageComponent);
    const records = Array.from({ length: 120 }, (_, i) => piOpportunity({ id: i + 1 }));
    s.http.expectOne(isOps).flush(ok(piOpportunities({ records, truncated: true })));
    await s.render();
    expect(s.q('pi-op-truncated')).not.toBeNull();
    expect(s.q('pi-op-page')!.textContent).toContain('1–50 of 120');
    (s.q('pi-op-next') as HTMLButtonElement).click();
    await s.render();
    expect(s.q('pi-op-page')!.textContent).toContain('51–100 of 120');
  });

  it('links each record to its signal and order; the strategy filter is a picker of the window\'s strategies', async () => {
    s = setupPi(PiOpportunitiesPageComponent);
    s.http
      .expectOne(isOps)
      .flush(
        ok(
          piOpportunities({
            records: [
              piOpportunity({ id: 1, strategyId: 1208, tradeSignalId: 900, orderId: 77 }),
              piOpportunity({ id: 2, strategyId: 1300, tradeSignalId: null, orderId: null }),
            ],
          }),
        ),
      );
    await s.render();
    expect(s.q('pi-op-signal-1')!.getAttribute('href')).toBe('/trade-signals/900');
    expect(s.q('pi-op-order-1')!.getAttribute('href')).toBe('/orders/77');
    expect(s.q('pi-op-signal-2')).toBeNull();
    const pick = s.q('pi-op-strategy') as HTMLSelectElement;
    expect([...pick.options].map((o) => o.value)).toEqual(['', '1208', '1300']);
  });

  it('reads its filters from the URL (a shared link, Back) and sends the stage to the engine', async () => {
    s = setupPi(PiOpportunitiesPageComponent, {
      query: { stage: 'Blocked', from: '2026-12-01', to: '2026-12-15', symbol: 'gbp' },
    });
    const req = s.http.expectOne(isOps);
    expect(req.request.urlWithParams).toContain('stage=Blocked');
    expect(req.request.urlWithParams).toContain('2026-12-01');
    req.flush(ok(piOpportunities()));
    await s.render();
    expect((s.q('pi-op-symbol') as HTMLInputElement).value).toBe('gbp');
  });

  it('forbidden is its own state', async () => {
    s = setupPi(PiOpportunitiesPageComponent);
    s.http.expectOne(isOps).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await s.render();
    expect(s.q('rs-panel-forbidden')).not.toBeNull();
  });
});
