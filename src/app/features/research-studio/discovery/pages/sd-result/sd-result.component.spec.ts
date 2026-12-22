import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';

import { SdCampaignContext } from '../../services/sd-campaign-context';
import {
  SD_URL,
  sdCampaign,
  sdConfirmation,
  sdDesignDto,
  sdHandoff,
  sdReport,
  sdSettingsOn,
  sdShortlist,
} from '../../testing/sd-fixtures';
import { setupSd, teardownSd, type SdSetup } from '../../testing/sd-testbed';
import { SdResultTabComponent } from './sd-result.component';

describe('SdResultTabComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: SdSetup<SdResultTabComponent> | null = null;
  afterEach(() => {
    teardownSd(s);
    s = null;
  });

  it('recommended action first, then counterargument, effect after costs, uncertainty and what would change it', async () => {
    s = setupSd(SdResultTabComponent, { campaignId: 7, stubCharts: true });
    TestBed.inject(SdCampaignContext).state.set({
      status: 'ready',
      data: sdCampaign(),
      message: null,
    });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettingsOn()));
    s.http.expectOne(`${SD_URL}/campaigns/7/report`).flush(ok(sdReport()));
    s.http.expectOne(`${SD_URL}/campaigns/7/shortlist`).flush(ok(sdShortlist()));
    await s.render();
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignDto()));
    await s.render();
    const sections = [...s.el.querySelectorAll('[data-testid^="sd-result-"]')].map((e) =>
      e.getAttribute('data-testid'),
    );
    expect(sections.indexOf('sd-result-action')).toBe(0);
    expect(s.q('sd-result-recommended')!.textContent).toContain('Hand off');
    expect(s.q('sd-result-counter')!.textContent).toContain('2024');
    expect(s.q('sd-result-effect')!.textContent).toContain('+2.80 % a year');
    expect(s.q('sd-result-capture')!.textContent).toContain('Confirmation needs exposure capture');
    expect(s.q('sd-result-failed')!.textContent).toContain('cost-margin');
    expect(s.q('sd-sl-101')!.textContent).toContain('Finalist');
    expect(s.q('sd-result-inputs')!.textContent).toContain('setup.range.length');
    expect(s.q('sd-export-copy')).not.toBeNull();
    // Download needs sd.build; Copy does not.
    expect((s.q('sd-export-download') as HTMLButtonElement).disabled).toBe(true);
  });

  it('confirmation and handoff records are read and shown', async () => {
    s = setupSd(SdResultTabComponent, {
      campaignId: 7,
      permissions: ['sd.read', 'sd.build'],
      stubCharts: true,
    });
    TestBed.inject(SdCampaignContext).state.set({
      status: 'ready',
      data: sdCampaign(),
      message: null,
    });
    s.http
      .expectOne(`${SD_URL}/settings`)
      .flush(ok(sdSettingsOn({ exposureCaptureEnabled: true })));
    s.http
      .expectOne(`${SD_URL}/campaigns/7/report`)
      .flush(ok(sdReport({ confirmationId: 9, handoffId: 4 })));
    s.http.expectOne(`${SD_URL}/campaigns/7/shortlist`).flush(ok(sdShortlist()));
    await s.render();
    s.http.expectOne(`${SD_URL}/confirmations/9`).flush(ok(sdConfirmation()));
    s.http.expectOne(`${SD_URL}/handoffs/4`).flush(ok(sdHandoff()));
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignDto()));
    await s.render();
    expect(s.q('sd-result-confirmation')!.textContent).toContain('Confirmed');
    expect(s.q('sd-result-handoff')!.textContent).toContain('strategy #1300');
    expect(s.q('sd-result-capture')).toBeNull();
    expect((s.q('sd-export-download') as HTMLButtonElement).disabled).toBe(false);
  });
});
