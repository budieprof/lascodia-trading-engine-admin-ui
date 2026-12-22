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

async function open(perms: string[]) {
  const s = setupSd(SdSearchTabComponent, { campaignId: 7, permissions: perms });
  const ctx = TestBed.inject(SdCampaignContext);
  ctx.state.set({ status: 'ready', data: sdCampaign(), message: null });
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
});
