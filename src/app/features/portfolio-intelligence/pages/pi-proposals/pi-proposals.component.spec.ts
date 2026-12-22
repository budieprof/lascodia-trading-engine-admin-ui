import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiProposalsPageComponent } from './pi-proposals.component';
import { PI_URL, ok, paged } from '../../testing/pi-fixtures';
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
          [
            piProposal(),
            piProposal({ id: 602, status: 'AwaitingCritique', critiqueJson: null }),
          ],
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
