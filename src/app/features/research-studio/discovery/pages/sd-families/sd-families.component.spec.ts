import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';

import { SdCampaignContext } from '../../services/sd-campaign-context';
import {
  SD_URL,
  sdCampaign,
  sdComparison,
  sdDesign,
  sdDesignWire,
  sdFamilies,
  sdFamilyDetail,
  sdSettings,
} from '../../testing/sd-fixtures';
import { setupSd, teardownSd, type SdSetup } from '../../testing/sd-testbed';
import { SdFamiliesTabComponent } from './sd-families.component';

describe('SdFamiliesTabComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: SdSetup<SdFamiliesTabComponent> | null = null;
  afterEach(() => {
    teardownSd(s);
    s = null;
  });

  it('the tree keeps failed branches; a family opens parents, rule difference, closest strategy and, on request, trades', async () => {
    s = setupSd(SdFamiliesTabComponent, { campaignId: 7, permissions: ['sd.read', 'sd.build'] });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettings()));
    TestBed.inject(SdCampaignContext).state.set({
      status: 'ready',
      data: sdCampaign(),
      message: null,
    });
    s.http.expectOne(`${SD_URL}/campaigns/7/families`).flush(ok(sdFamilies()));
    await s.render();
    expect(s.q('sd-family-3')!.textContent).toContain('Rejected');
    expect(s.q('sd-family-2')!.textContent).toContain('from family #1');

    (s.q('sd-family-2')!.querySelector('button') as HTMLButtonElement).click();
    await s.render();
    s.http.expectOne(`${SD_URL}/families/2`).flush(ok(sdFamilyDetail()));
    await s.render();
    const parent = sdDesignWire({
      designId: 30,
      ruleDesign: {
        ...sdDesign(),
        blocks: sdDesign().blocks.map((b) =>
          b.id === 'exit.target' ? { ...b, catalogueKey: 'exit.time@1' } : b,
        ),
      },
    });
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
    s.http.expectOne(`${SD_URL}/designs/30`).flush(ok(parent));
    await s.render();
    // Opening a family runs nothing; the button says what a comparison uses up.
    s.http.expectNone((r) => r.url.includes('/compare/'));
    expect(s.q('sd-fd-window')!.textContent).toContain(
      'recorded as one more look at price history',
    );
    const button = s.q('sd-fd-compare') as HTMLButtonElement;
    button.click();
    button.click(); // a double click, before the button is redrawn: one request
    // The comparison runs on the representative's development window (its sd-dev/1 folds).
    const cmp = s.http.expectOne((r) => r.url.startsWith(`${SD_URL}/designs/31/compare/30`));
    expect(cmp.request.url).toContain('fromUtc=2024-01-01T00%3A00%3A00Z');
    expect(cmp.request.url).toContain('toUtc=2025-12-31T00%3A00%3A00Z');
    cmp.flush(ok(sdComparison()));
    await s.render();
    expect(s.q('sd-fd-parents')!.textContent).toContain('Attempt #100');
    expect(s.q('sd-fd-diff')!.textContent).toContain('exit.time@1 → exit.fixed-target@1');
    expect(s.q('sd-fd-closest')!.textContent).toContain('EURUSD London Breakout');
    expect(s.q('sd-trades-identity')!.textContent).toContain('Signals identical');
    expect(s.q('sd-trades-identity')!.textContent).toContain('Fills differ');
  });

  it('without sd.build a family opens without a comparison and says why', async () => {
    s = setupSd(SdFamiliesTabComponent, { campaignId: 7 });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettings()));
    s.http.expectOne(`${SD_URL}/campaigns/7/families`).flush(ok(sdFamilies()));
    await s.render();
    (s.q('sd-family-2')!.querySelector('button') as HTMLButtonElement).click();
    await s.render();
    s.http.expectOne(`${SD_URL}/families/2`).flush(ok(sdFamilyDetail()));
    await s.render();
    s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
    s.http.expectOne(`${SD_URL}/designs/30`).flush(ok(sdDesignWire({ designId: 30 })));
    await s.render();
    expect(s.q('sd-fd-no-permission')!.textContent).toContain('sd.build');
    expect(s.q('sd-fd-compare')).toBeNull();
    s.fixture.componentInstance.compareTrades();
    s.http.expectNone((r) => r.url.includes('/compare/'));
  });

  it('"failed branches only" filters to rejected and pruned families', async () => {
    s = setupSd(SdFamiliesTabComponent, { campaignId: 7 });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettings()));
    s.http.expectOne(`${SD_URL}/campaigns/7/families`).flush(ok(sdFamilies()));
    await s.render();
    const box = s.q('sd-f-failed') as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await s.render();
    expect(s.q('sd-family-2')).toBeNull();
    expect(s.q('sd-family-3')).not.toBeNull();
  });
});
