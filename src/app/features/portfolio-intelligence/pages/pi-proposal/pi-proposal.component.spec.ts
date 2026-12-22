import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiProposalPageComponent } from './pi-proposal.component';
import { PI_URL, ok } from '../../testing/pi-fixtures';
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
});
