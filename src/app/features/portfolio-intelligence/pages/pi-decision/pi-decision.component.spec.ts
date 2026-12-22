import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiDecisionPageComponent } from './pi-decision.component';
import { PI_URL, ok, refused, typeInto, paged } from '../../testing/pi-fixtures';
import {
  piDecision,
  piFollowUp,
  piProposalRefusal,
  piScore,
} from '../../testing/pi-observe-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const D = `${PI_URL}/decisions/41`;
const FU = `${PI_URL}/decisions/41/follow-ups?includeShadows=true`;

describe('PiDecisionPageComponent (PI-5 decision memory, shadow, score)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiDecisionPageComponent> | null = null;
  /** The embedded propose-time refusals read GET applications/refusals (feat/ri 16180fd31): answered empty unless asserted. */
  function answerRefusals(): void {
    for (const r of s?.http.match((x) => x.url.includes('/applications/refusals')) ?? [])
      r.flush(ok(paged([])));
  }
  /** Every teardown — the final one and any mid-test one — first answers the refusals the page asked for. */
  function close(): void {
    answerRefusals();
    teardown(s);
  }
  afterEach(() => {
    close();
    s = null;
  });

  function open(permissions = ['portfolio.read']) {
    s = setupPi(PiDecisionPageComponent, { permissions, params: { id: '41' } });
  }

  it('frozen state, every alternative with what ruled it out, actual apart from hypothetical, observe-only', async () => {
    open();
    s!.http.expectOne(D).flush(ok(piDecision()));
    s!.http.expectOne(FU).flush(ok([piFollowUp()]));
    await s!.render();
    expect(s!.q('pi-d-observe-only')).not.toBeNull();
    expect(s!.q('pi-d-applied')).toBeNull();
    expect(s!.q('pi-d-state')!.textContent).toContain('a1b2c3d4');
    expect(s!.q('pi-d-option-1')!.textContent).toContain('changeAllowance.maxLevel');
    expect(s!.q('pi-d-option-2')!.textContent).toContain('caps.maxConcurrentPositions');
    expect(s!.q('pi-d-prediction')!.textContent).toContain('minimumEvidence');
    expect(s!.q('pi-d-fu-actual-1')!.textContent).toContain('+85.00 USD');
    expect(s!.q('pi-d-fu-actual-1')!.textContent).toContain('within tolerance');
    const hyp = s!.q('pi-d-fu-hypothetical-1')!;
    expect(hyp.textContent).toContain('replayed, never filled');
    expect(hyp.textContent).toContain('-24.60');
    expect(s!.q('pi-d-fu-actual-1')!.textContent).not.toContain('Reduce EURUSD');
    // fork B's fill labels: the account's fills are recorded, every shadow path's hypothetical
    expect(s!.q('pi-d-fu-actual-fills-1')!.textContent).toContain('4 recorded · 0 hypothetical');
    expect(s!.q('pi-d-fu-actual-1')!.textContent).toContain('recorded');
    // the ENGINE's per-path fill counts (recorded at this size vs only this replay); an old row reads "not recorded"
    expect(s!.q('pi-d-fu-path-fills-1-1')!.textContent).toContain('2 recorded · 1 hypothetical');
    expect(s!.q('pi-d-fu-path-fills-1-0')!.textContent).toContain('fill origin not recorded');
    expect(s!.q('pi-d-fu-assumptions-1')!.textContent).toContain('effect.aboveLowerBound:1');
    expect(s!.q('pi-d-score')!.textContent).toContain('Not scored yet');
    expect(s!.q('pi-d-halt')).toBeNull(); // portfolio.read only
  });

  it('the score at the horizon: four scores separately and "would doing nothing have been better"', async () => {
    open();
    s!.http.expectOne(D).flush(ok(piDecision({ status: 'Scored', score: piScore() })));
    s!.http.expectOne(FU).flush(ok([]));
    await s!.render();
    expect(s!.q('pi-d-outcome')!.textContent).toContain('Keeping was right');
    expect(s!.q('pi-d-score-retrieval')!.textContent).toContain('1.00');
    expect(s!.q('pi-d-score-numbers')!.textContent).toContain('0.20');
    expect(s!.q('pi-d-score-interpretation')!.textContent).toContain('0.50');
    expect(s!.q('pi-d-score-action')!.textContent).toContain('1.00');
    expect(s!.q('pi-d-nothing')!.textContent).toContain('doing nothing would have been better');
  });

  it('an applied decision (PI-6) is labelled live; fidelity is not judged after it; halting queues its revert', async () => {
    open(['portfolio.read', 'portfolio.manage']);
    s!.http.expectOne(D).flush(ok(piDecision({ appliedAtUtc: '2026-12-22T09:00:00Z' })));
    s!.http
      .expectOne(FU)
      .flush(ok([piFollowUp({ replayWithinTolerance: null, replayResidual: null })]));
    await s!.render();
    expect(s!.q('pi-d-applied')!.textContent).toContain('Live account');
    expect(s!.q('pi-d-fu-actual-1')!.textContent).toContain('not judged after an application');
    s!.q('pi-d-halt')!.click();
    await s!.render();
    expect(s!.el.ownerDocument.body.textContent).toContain('its revert is queued');
  });

  it('portfolio.manage halts with a reason and the typed word, sending the version read; -409 reloads', async () => {
    open(['portfolio.read', 'portfolio.manage']);
    s!.http.expectOne(D).flush(ok(piDecision()));
    s!.http.expectOne(FU).flush(ok([]));
    await s!.render();
    s!.q('pi-d-halt')!.click();
    await s!.render();
    expect(s!.el.ownerDocument.body.textContent).toContain('a queued application of it is revoked');
    // Focus starts on Cancel; no typed-word error before anything is typed.
    expect(s!.q('rs-reason-cancel')!.hasAttribute('data-autofocus')).toBe(true);
    expect(s!.el.ownerDocument.body.textContent).not.toContain('Type HALT to confirm.');
    typeInto(s!.q('rs-reason'), 'Evidence went stale upstream');
    await s!.render();
    const confirm = s!.q('rs-reason-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(s!.el.ownerDocument.body.textContent).not.toContain('Type HALT to confirm.');
    // Something WRONG typed: the line appears.
    typeInto(s!.q('typed-confirm'), 'HAL');
    await s!.render();
    expect(s!.el.ownerDocument.body.textContent).toContain('Type HALT to confirm.');
    expect(confirm.disabled).toBe(true);
    typeInto(s!.q('typed-confirm'), 'HALT');
    await s!.render();
    confirm.click();
    await s!.render();
    const post = s!.http.expectOne((r) => r.method === 'POST' && r.url === `${D}/halt`);
    expect(post.request.body).toEqual({
      reason: 'Evidence went stale upstream',
      expectedVersion: 3,
    });
    post.flush(refused('The decision changed (version 4); reload it.', '-409'));
    await s!.render();
    s!.http.expectOne(D).flush(ok(piDecision({ version: 4 })));
    s!.http.expectOne(FU).flush(ok([]));
    await s!.render();
    expect(s!.q('pi-d-notice')!.textContent).toContain('nothing was halted');
  });

  it('a terminal decision offers no halt; another organisation’s id is not found; a plain 404 is unavailable', async () => {
    open(['portfolio.read', 'portfolio.manage']);
    s!.http.expectOne(D).flush(ok(piDecision({ status: 'Halted' })));
    s!.http.expectOne(FU).flush(ok([]));
    await s!.render();
    expect(s!.q('pi-d-halt')).toBeNull();
    close();
    open();
    s!.http.expectOne(D).flush(refused('Decision not found', '-14'));
    s!.http.expectOne(FU).flush(refused('Decision not found', '-14'));
    await s!.render();
    expect(s!.q('rs-panel-notFound')).not.toBeNull();
    close();
    open();
    s!.http.expectOne(D).flush(null, { status: 404, statusText: 'Not Found' });
    s!.http.expectOne(FU).flush(null, { status: 404, statusText: 'Not Found' });
    await s!.render();
    expect(s!.q('pi-d-unavailable')).not.toBeNull();
  });

  it('propose-time refusals of this decision are listed; a null proposal / commission link reads hidden-or-missing', async () => {
    open();
    s!.http.expectOne(D).flush(ok(piDecision({ proposalId: null, commissionId: null })));
    s!.http.expectOne(FU).flush(ok([]));
    await s!.render();
    const req = s!.http.expectOne((r) => r.url.startsWith(`${PI_URL}/applications/refusals?`));
    expect(req.request.url).toContain('decisionId=41');
    req.flush(ok(paged([piProposalRefusal({ decisionId: 41 })])));
    await s!.render();
    expect(s!.q('pi-pr-cause-4401')!.textContent).toContain(
      'verdict InsufficientEvidence (not ShadowCandidate)',
    );
    expect(s!.q('pi-proposal-refusals')!.textContent).toContain('never a change to an account');
    expect(s!.q('pi-d-proposal-hidden')!.textContent).toContain(
      'hidden from you or does not exist',
    );
    expect(s!.q('pi-d-commission-hidden')!.textContent).toContain(
      'hidden from you or does not exist',
    );
  });

  it('engine 5381633de: a WITHHELD link reads "hidden from you"; none reads "none"', async () => {
    open();
    s!.http.expectOne(D).flush(
      ok(
        piDecision({
          proposalId: null,
          proposalLink: 'withheld',
          commissionId: null,
          commissionLink: 'none',
        }),
      ),
    );
    s!.http.expectOne(FU).flush(ok([]));
    await s!.render();
    expect(s!.q('pi-d-proposal-hidden')!.textContent).toContain('proposal: hidden from you');
    expect(s!.q('pi-d-proposal-hidden')!.textContent).not.toContain('or does not exist');
    expect(s!.q('pi-d-commission-hidden')).toBeNull();
    expect(s!.q('pi-d-commission-none')!.textContent).toContain('commission: none');
  });
});
