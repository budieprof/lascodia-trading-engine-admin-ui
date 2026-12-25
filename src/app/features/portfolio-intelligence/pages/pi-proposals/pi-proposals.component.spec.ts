import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiProposalsPageComponent } from './pi-proposals.component';
import { PI_URL, listPage, ok, paged } from '../../testing/pi-fixtures';
import { piProposal } from '../../testing/pi-investigate-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiProposalsPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiProposalsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('status chips, the blocking count, the account and investigation links, the total and the pager', async () => {
    s = setupPi(PiProposalsPageComponent);
    const req = s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/proposals/list`));
    expect(req.request.url).toContain('currentPage=1');
    req.flush(
      ok(
        paged(
          [piProposal(), piProposal({ id: 602, status: 'AwaitingCritique', critiqueJson: null })],
          71,
          1,
          50,
        ),
      ),
    );
    await s.render();
    const held = s.q('pi-props-row-601')!.textContent!;
    expect(held).toContain('Held');
    expect(held).toContain('Account #7');
    expect(held).toContain('investigation #801');
    expect(s.q('pi-props-blocking-601')!.textContent).toContain('1');
    expect(s.q('pi-props-blocking-602')!.textContent).toContain('not reviewed');
    expect(s.q('pi-props-row-602')!.textContent).toContain('Awaiting critique');
    expect(s.q('pi-props-kpi-total')!.textContent).toContain('71');
    expect(s.q('pi-props-pager')!.textContent).toContain('Showing 1–2 of 71');
    expect(s.el.textContent).toContain('nothing in this list is applied');
  });

  it('commission / investigation: linked → a link, withheld → "withheld (hidden from you)", none → "none"; an older engine keeps hidden-or-missing', async () => {
    s = setupPi(PiProposalsPageComponent);
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/proposals/list`))
      .flush(
        ok(
          listPage(
            [
              piProposal(),
              piProposal({
                id: 602,
                commissionId: null,
                commissionLink: 'withheld',
                investigationId: null,
                investigationLink: 'none',
              }),
              piProposal({
                id: 603,
                commissionId: null,
                commissionLink: undefined,
                investigationId: null,
                investigationLink: undefined,
              }),
            ],
            { byStatus: { AwaitingCritique: 4, Cleared: 9, Held: 2, Lapsed: 0 } },
            15,
          ),
        ),
      );
    await s.render();
    expect(s.q('pi-props-commission-601')!.querySelector('a')!.getAttribute('href')).toBe(
      '/portfolio-intelligence/commissions/501',
    );
    expect(s.q('pi-props-commission-602')!.textContent).toContain('withheld (hidden from you)');
    expect(s.q('pi-props-investigation-602')!.textContent).toContain('investigation: none');
    expect(s.q('pi-props-commission-603')!.textContent).toContain(
      'hidden from you or does not exist',
    );
    expect(s.el.textContent).not.toContain('no commission visible');
    // The KPIs are the engine's totals over the filtered list.
    expect(s.q('pi-props-kpi-total')!.textContent).toContain('15');
    expect(s.q('pi-props-kpi-held')!.textContent).toContain('2');
    expect(s.q('pi-props-kpi-cleared')!.textContent).toContain('9');
    expect(s.q('pi-props-kpi-lapsed')!.textContent).toContain('0');
    expect(s.q('pi-props-page')!.textContent).toContain('of 15 in the filtered list');
    expect(s.q('pi-props-page')!.textContent).not.toContain('on this page');
  });

  it('filters come from the URL; a box that is not an id is refused visibly and not sent', async () => {
    s = setupPi(PiProposalsPageComponent, {
      query: { commissionId: '501', status: 'Held' },
    });
    const req = s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/proposals/list`));
    expect(req.request.url).toContain('commissionId=501');
    expect(req.request.url).toContain('status=Held');
    req.flush(ok(paged([])));
    await s.render();
    expect(s.q('rs-panel-empty')).not.toBeNull();
    const c = s.fixture.componentInstance;
    c.comparisonText = 'x9';
    c.apply();
    await s.render();
    expect(s.q('pi-props-bad-filter')!.textContent).toContain('“x9” is not a comparison id.');
    s.http.expectNone((r) => r.url.startsWith(`${PI_URL}/proposals/list`));
  });

  it('an engine without PI-4 is not available yet', async () => {
    s = setupPi(PiProposalsPageComponent);
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/proposals/list`))
      .flush('', { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('pi-props-unavailable')!.textContent).toContain('Not available yet');
  });
});
