import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiCommissionsPageComponent } from './pi-commissions.component';
import { PI_URL, listPage, ok, paged } from '../../testing/pi-fixtures';
import { piCommissionListRow } from '../../testing/pi-investigate-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const ACCOUNTS = 'http://test/api/v1/lascodia-trading-engine/trading-account/list';

describe('PiCommissionsPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiCommissionsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  function accounts(t: PiSetup<PiCommissionsPageComponent>, list: unknown[] | null) {
    for (const r of t.http.match(ACCOUNTS))
      r.flush(
        list ? ok(paged(list)) : { status: false, data: null, message: 'no', responseCode: '-403' },
      );
  }

  it('one outcome chip per row, the account, the returned verdict, the pre-registration and a pager with the total', async () => {
    s = setupPi(PiCommissionsPageComponent);
    accounts(s, null);
    const req = s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/commissions/list`));
    expect(req.request.url).toContain('currentPage=1');
    req.flush(
      ok(
        paged(
          [
            piCommissionListRow(),
            piCommissionListRow({
              id: 502,
              status: 'AnsweredFromMemory',
              returnComparisonId: null,
              returnVerdict: null,
              replayCount: 0,
            }),
            piCommissionListRow({
              id: 503,
              status: 'RefusedLoop',
              returnComparisonId: null,
              returnVerdict: null,
              replayCount: 0,
            }),
          ],
          43,
        ),
      ),
    );
    await s.render();
    const r501 = s.q('pi-cms-row-501')!.textContent!;
    expect(r501).toContain('replayed 2×');
    expect(r501).toContain('Account #7');
    expect(r501).toContain('Little capital reaches a member');
    expect(s.q('pi-cms-verdict-501')!.textContent).toContain('comparison #95');
    expect(s.q('pi-cms-verdict-501')!.textContent).toContain('Keep');
    expect(s.q('pi-cms-prereg-501')!.textContent).toContain('Available');
    expect(s.q('pi-cms-row-502')!.textContent).toContain('Answered from memory');
    expect(s.q('pi-cms-row-503')!.textContent).toContain('Loop refused');
    expect(s.q('pi-cms-verdict-503')!.textContent).toContain('not returned yet');
    expect(s.q('pi-cms-kpi-total')!.textContent).toContain('43');
    expect(s.q('pi-cms-pager')!.textContent).toContain('Showing 1–3 of 43');
  });

  it("the KPIs are the engine's totals over the filtered list (contract §12), never the page", async () => {
    s = setupPi(PiCommissionsPageComponent);
    accounts(s, null);
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/commissions/list`))
      .flush(
        ok(
          listPage(
            [piCommissionListRow()],
            {
              byStatus: {
                Commissioned: 4,
                Returning: 1,
                AnsweredFromMemory: 6,
                RefusedDuplicate: 2,
                RefusedLoop: 1,
                Settled: 20,
                Stopped: 3,
                Declined: 1,
              },
              byKind: { LittleCapital: 25, DuplicatedExposure: 13 },
            },
            38,
          ),
        ),
      );
    await s.render();
    expect(s.q('pi-cms-kpi-total')!.textContent).toContain('38');
    expect(s.q('pi-cms-kpi-open')!.textContent).toContain('5');
    expect(s.q('pi-cms-kpi-settled')!.textContent).toContain('20');
    expect(s.q('pi-cms-kpi-refused')!.textContent).toContain('10');
    expect(s.q('pi-cms-kpi-kind')!.textContent).toContain('LittleCapital');
    expect(s.q('pi-cms-page')!.textContent).toContain('of 38 in the filtered list');
    expect(s.q('pi-cms-page')!.textContent).not.toContain('on this page');
  });

  it('filters come from the URL and go to the engine; the account filter is a picker', async () => {
    s = setupPi(PiCommissionsPageComponent, {
      query: { accountId: '7', status: 'Settled', kind: 'LittleCapital', page: '2' },
    });
    accounts(s, [{ id: 7, accountName: 'Exness Real9', currency: 'USD' }]);
    const req = s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/commissions/list`));
    expect(req.request.url).toContain('accountId=7');
    expect(req.request.url).toContain('status=Settled');
    expect(req.request.url).toContain('kind=LittleCapital');
    expect(req.request.url).toContain('currentPage=2');
    req.flush(ok(paged([], 0)));
    await s.render();
    const picker = s.q('pi-cms-account') as HTMLSelectElement;
    expect(picker.tagName).toBe('SELECT');
    expect(picker.textContent).toContain('Exness Real9');
    expect(s.q('rs-panel-empty')).not.toBeNull();
  });

  it('an engine without PI-4 is not available yet', async () => {
    s = setupPi(PiCommissionsPageComponent);
    accounts(s, null);
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/commissions/list`))
      .flush('', { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('pi-cms-unavailable')!.textContent).toContain('Not available yet');
    expect((s.q('pi-cms-account') as HTMLElement).tagName).toBe('INPUT');
  });
});
