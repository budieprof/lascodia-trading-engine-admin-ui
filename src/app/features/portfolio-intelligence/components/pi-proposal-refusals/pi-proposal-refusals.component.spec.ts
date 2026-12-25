import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiProposalRefusalsComponent } from './pi-proposal-refusals.component';
import { PI_URL, ok, paged } from '../../testing/pi-fixtures';
import { SOURCE_REFUSAL, piProposalRefusal } from '../../testing/pi-observe-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const R = `${PI_URL}/applications/refusals`;

describe('PiProposalRefusalsComponent (propose-time refusals, no application row)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiProposalRefusalsComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('its own titled section, each refusal with its cause, the engine’s words and links', async () => {
    s = setupPi(PiProposalRefusalsComponent, { inputs: { accountId: 7 } });
    const req = s.http.expectOne((r) => r.url.startsWith(R));
    expect(req.request.url).toContain('accountId=7');
    expect(req.request.url).not.toContain('currentPage');
    req.flush(
      ok(
        paged([
          piProposalRefusal(),
          piProposalRefusal({
            id: 4402,
            proposalVerdict: 'ShadowCandidate',
            comparisonStatus: 'Deferred',
          }),
        ]),
      ),
    );
    await s.render();
    expect(s.q('pi-proposal-refusals')!.textContent).toContain('Refused at proposal');
    expect(s.q('pi-proposal-refusals')!.textContent).toContain('never a change to an account');
    expect(s.q('pi-pr-cause-4401')!.textContent).toContain(
      'verdict InsufficientEvidence (not ShadowCandidate)',
    );
    expect(s.q('pi-pr-cause-4402')!.textContent).toContain('comparison Deferred (not Completed)');
    expect(s.q('pi-pr-4401')!.textContent).toContain(SOURCE_REFUSAL);
    expect(
      s.q('pi-pr-4401')!.querySelector('a[href="/portfolio-intelligence/decisions/3"]'),
    ).not.toBeNull();
    expect(
      s.q('pi-pr-4401')!.querySelector('a[href="/portfolio-intelligence/comparisons/91"]'),
    ).not.toBeNull();
  });

  it('pages through more than one page instead of capping silently', async () => {
    s = setupPi(PiProposalRefusalsComponent);
    s.http
      .expectOne((r) => r.url.startsWith(R))
      .flush(ok(paged([piProposalRefusal()], 120, 1, 50)));
    await s.render();
    expect(s.el.textContent).toContain('of 120 refusals');
    const next = [...s.el.querySelectorAll('button')].find((b) => b.textContent!.includes('Next'))!;
    next.click();
    await s.render();
    const p2 = s.http.expectOne((r) => r.url.startsWith(R));
    expect(p2.request.url).toContain('currentPage=2');
    p2.flush(ok(paged([], 120, 2, 50)));
  });

  it('a refresh of the host (refreshKey) re-reads the refusals', async () => {
    s = setupPi(PiProposalRefusalsComponent, { inputs: { refreshKey: 1 } });
    s.http.expectOne((r) => r.url.startsWith(R)).flush(ok(paged([])));
    await s.render();
    expect(s.q('rs-panel-empty')!.textContent).toContain('No proposal refused');
    s.fixture.componentRef.setInput('refreshKey', 2);
    s.fixture.detectChanges();
    s.http.expectOne((r) => r.url.startsWith(R)).flush(ok(paged([])));
  });
});
