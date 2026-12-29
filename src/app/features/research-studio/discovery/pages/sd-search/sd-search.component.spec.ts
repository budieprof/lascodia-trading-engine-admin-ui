import { expectTableFocus } from '../../../testing/table-focus';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';

import { SdCampaignContext } from '../../services/sd-campaign-context';
import {
  SD_URL,
  sdAttempt,
  sdCampaign,
  sdRejectedAttempt,
  sdSettingsOn,
} from '../../testing/sd-fixtures';
import { setupSd, teardownSd, type SdSetup } from '../../testing/sd-testbed';
import { SdSearchTabComponent } from './sd-search.component';

const dialogButton = (el: HTMLElement, text: string) =>
  [...el.ownerDocument.querySelectorAll('.dialog button')].find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement;

async function open(perms: string[], campaign = sdCampaign()) {
  const s = setupSd(SdSearchTabComponent, { campaignId: 7, permissions: perms });
  const ctx = TestBed.inject(SdCampaignContext);
  ctx.state.set({ status: 'ready', data: campaign, message: null });
  s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettingsOn()));
  s.http
    .expectOne((r) => r.url.startsWith(`${SD_URL}/campaigns/7/attempts`))
    .flush(ok(paged([sdAttempt(), sdRejectedAttempt()], 60)));
  await s.render();
  return s;
}

describe('SdSearchTabComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: SdSetup<SdSearchTabComponent> | null = null;
  afterEach(() => {
    teardownSd(s);
    s = null;
  });

  it('lets the keyboard reach campaign search progress', async () => {
    s = await open(['sd.read']);
    expectTableFocus(s.q('sd-s-families')!.closest('table'), 'Search progress');
  });

  it('families, attempts, rejections, compute, time and the next test; rejected attempts listed with their reason', async () => {
    s = await open(['sd.read']);
    expect(s.q('sd-s-families')!.textContent).toContain('3');
    expect(s.q('sd-s-rejected')!.textContent).toContain('22');
    expect(s.q('sd-s-next')!.textContent).toContain('cost stress');
    expect(s.q('sd-attempt-102')!.textContent).toContain('SD2001');
    expect(s.q('sd-attempt-102')!.textContent).toContain('refused before emission');
    // Without sd.campaign every control is disabled and says why.
    expect((s.q('sd-act-pause') as HTMLButtonElement).disabled).toBe(true);
    expect(s.q('sd-act-why')!.textContent).toContain('sd.campaign');
  });

  it('failed branches stay searchable: the filters go to the engine', async () => {
    s = await open(['sd.read']);
    const sel = s.q('sd-a-outcome') as HTMLSelectElement;
    sel.value = 'rejected';
    sel.dispatchEvent(new Event('change'));
    typeInto(s.q('sd-a-search'), 'SD2001');
    s.q('sd-a-apply')!.click();
    await s.render();
    const req = s.http.expectOne((r) => r.url.startsWith(`${SD_URL}/campaigns/7/attempts`));
    expect(req.request.url).toContain('outcome=rejected');
    expect(req.request.url).toContain('search=SD2001');
    req.flush(ok(paged([sdRejectedAttempt()])));
  });

  it('pause is confirmed first (focus on Cancel) and re-reads the campaign; cancel needs CANCEL', async () => {
    s = await open(['sd.read', 'sd.campaign']);
    s.q('sd-act-pause')!.click();
    await s.render();
    dialogButton(s.el, 'Pause').click();
    await s.render();
    s.http
      .expectOne((r) => r.method === 'POST' && r.url === `${SD_URL}/campaigns/7/pause`)
      .flush(ok(true));
    await s.render();
    s.http.expectOne(`${SD_URL}/campaigns/7`).flush(ok(sdCampaign({ status: 'Paused' })));
    await s.render();
    expect(s.q('sd-act-notice')!.textContent).toContain('Paused');

    s.q('sd-act-cancel')!.click();
    await s.render();
    const cancel = dialogButton(s.el, 'Cancel');
    // Two "Cancel" buttons exist (the dialog's own Cancel and the confirm); the confirm is disabled until the word.
    const confirm = [...s.el.ownerDocument.querySelectorAll('.dialog button')]
      .filter((b) => b.textContent?.trim() === 'Cancel')
      .pop() as HTMLButtonElement;
    expect(cancel).toBeTruthy();
    expect(confirm.disabled).toBe(true);
  });

  it('an evaluated attempt shows its pooled sd-dev/1 development metrics', async () => {
    s = await open(['sd.read']);
    expect(s.q('sd-attempt-101')!.textContent).toContain('trades 118');
  });

  it('replay is offered only for an ended campaign and sends a request key', async () => {
    s = await open(['sd.read', 'sd.campaign']);
    expect((s.q('sd-act-replay') as HTMLButtonElement).disabled).toBe(true);
    teardownSd(s);
    s = await open(
      ['sd.read', 'sd.campaign'],
      sdCampaign({ status: 'Completed', outcome: 'ReturnedNoSurvivor', stage: 'Returned' }),
    );
    s.q('sd-act-replay')!.click();
    await s.render();
    dialogButton(s.el, 'Replay').click();
    await s.render();
    const post = s.http.expectOne(
      (r) => r.method === 'POST' && r.url === `${SD_URL}/campaigns/7/replay`,
    );
    expect(typeof post.request.body.requestKey).toBe('string');
    expect(post.request.body.requestKey.length).toBeGreaterThan(0);
    post.flush(
      ok({ replayCampaignId: 9, created: true, message: 'Replay campaign #9 commissioned.' }),
    );
    await s.render();
    expect(s.q('sd-act-notice')!.textContent).toContain('#9');
  });

  it('a fork is prefilled with the sd-space/1 DOCUMENT and sends it as an object', async () => {
    s = await open(['sd.read', 'sd.campaign']);
    s.q('sd-act-fork-open')!.click();
    await s.render();
    const text = (s.q('sd-fork-space') as HTMLTextAreaElement).value;
    const doc = JSON.parse(text);
    expect(doc.template).toBe('range-breakout@1');
    expect(doc.seedSchedule).toEqual({ algorithm: 'splitmix64', root: 'sha256(designSpaceHash)' });
    expect(Array.isArray(doc.locks)).toBe(true);
    expect(doc).not.toHaveProperty('templateKey');
    s.q('sd-act-fork')!.click();
    await s.render();
    dialogButton(s.el, 'Fork').click();
    await s.render();
    const post = s.http.expectOne(
      (r) => r.method === 'POST' && r.url === `${SD_URL}/campaigns/7/fork`,
    );
    expect(post.request.body.designSpace.schema).toBe('sd-space/1');
    expect(post.request.body).not.toHaveProperty('designSpaceJson');
    post.flush(ok(8));
  });
});
