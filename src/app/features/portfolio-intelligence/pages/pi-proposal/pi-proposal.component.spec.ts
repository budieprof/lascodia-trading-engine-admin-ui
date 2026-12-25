import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiProposalPageComponent } from './pi-proposal.component';
import { PI_URL, ok, refused } from '../../testing/pi-fixtures';
import { piProposal } from '../../testing/pi-investigate-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiProposalPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiProposalPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('a held proposal shows the blocking objection-register entry and is never applied', async () => {
    s = setupPi(PiProposalPageComponent, { params: { id: '601' } });
    s.http.expectOne(`${PI_URL}/proposals/601`).flush(ok(piProposal()));
    await s.render();
    expect(s.q('pi-prop-status')!.textContent).toContain('Held');
    expect(s.q('pi-prop-effective')!.textContent).toContain('Keep');
    expect(s.q('pi-prop-objection-77')!.textContent).toContain('cost ×2');
    expect(s.q('pi-prop-not-applied')!.textContent).toContain('nothing is applied');
    expect(s.el.textContent!.toLowerCase()).not.toMatch(/\bapplied to the account\b/);
  });

  it('awaiting critique', async () => {
    s = setupPi(PiProposalPageComponent, { params: { id: '602' } });
    s.http
      .expectOne(`${PI_URL}/proposals/602`)
      .flush(ok(piProposal({ id: 602, status: 'AwaitingCritique', critiqueJson: null })));
    await s.render();
    expect(s.q('pi-prop-critique')!.textContent).toContain('Not reviewed yet');
    expect(s.q('pi-prop-not-applied')!.textContent).toContain('Awaiting the Critic');
  });

  it('I3 F-4: a proposal of hidden research is withheld whole (-14 reads hidden-or-missing); a null commission link likewise', async () => {
    s = setupPi(PiProposalPageComponent, { params: { id: '603' } });
    s.http.expectOne(`${PI_URL}/proposals/603`).flush(refused('Proposal not found', '-14'));
    await s.render();
    expect(s.q('rs-panel-notFound')!.textContent).toContain(
      'This proposal is hidden from you or does not exist.',
    );
    teardown(s);
    s = setupPi(PiProposalPageComponent, { params: { id: '601' } });
    s.http.expectOne(`${PI_URL}/proposals/601`).flush(ok(piProposal({ commissionId: null })));
    await s.render();
    expect(s.q('pi-prop-commission-hidden')!.textContent).toContain(
      'hidden from you or does not exist',
    );
  });

  it('withheld reads "withheld (hidden from you)" and none reads "none" (contract §12) — never an empty link', async () => {
    s = setupPi(PiProposalPageComponent, { params: { id: '601' } });
    s.http.expectOne(`${PI_URL}/proposals/601`).flush(
      ok(
        piProposal({
          commissionId: null,
          commissionLink: 'withheld',
          investigationId: null,
          investigationLink: 'none',
        }),
      ),
    );
    await s.render();
    expect(s.q('pi-prop-commission-hidden')!.textContent).toContain('withheld (hidden from you)');
    expect(s.q('pi-prop-investigation-absent')!.textContent).toContain('none');
    expect(s.el.querySelector('a[href*="/commissions/"]')).toBeNull();
  });

  it('the verdict chain reads as facts; the trail and rail link the account, comparison and commission', async () => {
    s = setupPi(PiProposalPageComponent, { params: { id: '601' } });
    s.http.expectOne(`${PI_URL}/proposals/601`).flush(ok(piProposal()));
    await s.render();
    const text = s.el.textContent!;
    expect(text).toContain('Computed verdict');
    expect(text).toContain('Shadow candidate');
    expect(text).toContain('recorded, not applied');
    const hrefs = [...s.el.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '');
    expect(hrefs.some((h) => h.includes('/portfolio-intelligence/accounts/7/timeline'))).toBe(true);
    expect(hrefs.some((h) => h.includes('/portfolio-intelligence/comparisons/95'))).toBe(true);
    expect(hrefs.some((h) => h.includes('/portfolio-intelligence/commissions/501'))).toBe(true);
    expect(hrefs.some((h) => h.includes('/research-studio/intelligence/investigations/801'))).toBe(
      true,
    );
    expect(s.q('pi-prop-rationale')!.textContent).toContain('Halving 1300');
  });
});
