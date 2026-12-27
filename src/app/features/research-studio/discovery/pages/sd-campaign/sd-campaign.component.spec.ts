import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';

import {
  SD_INSUFFICIENT_REASON,
  SD_URL,
  sdCampaign,
  sdSettingsOn,
} from '../../testing/sd-fixtures';
import { setupSd, teardownSd, type SdSetup } from '../../testing/sd-testbed';
import { SdCampaignPageComponent } from './sd-campaign.component';

describe('SdCampaignPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: SdSetup<SdCampaignPageComponent> | null = null;
  afterEach(() => {
    teardownSd(s);
    s = null;
  });

  it('header: where it is, what remains, the tabs, related records — and "confirmation needs exposure capture"', async () => {
    s = setupSd(SdCampaignPageComponent, { params: { id: '7' } });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettingsOn()));
    s.http.expectOne(`${SD_URL}/campaigns/7`).flush(ok(sdCampaign()));
    await s.render();
    expect(s.q('sd-campaign-status')!.textContent).toContain('Active');
    expect(s.q('sd-kpi-attempts')!.textContent).toContain('60');
    expect(s.q('sd-campaign-next')!.textContent).toContain('cost stress');
    expect(s.q('sd-campaign-capture')!.textContent).toContain(
      'Confirmation needs exposure capture',
    );
    for (const t of ['brief', 'search', 'families', 'result', 'forecast'])
      expect(s.q('sd-ctab-' + t)).not.toBeNull();
    expect(s.q('sd-campaign-related')!.textContent).toContain('Mandate #5');
    expect(s.el.querySelector('[aria-current="step"]')!.textContent).toContain('Develop');
  });

  it('capture on: no capture notice; a stop leads with its reason; interrupted is not a result', async () => {
    s = setupSd(SdCampaignPageComponent, { params: { id: '7' } });
    s.http
      .expectOne(`${SD_URL}/settings`)
      .flush(ok(sdSettingsOn({ exposureCaptureEnabled: true })));
    s.http.expectOne(`${SD_URL}/campaigns/7`).flush(
      ok(
        sdCampaign({
          status: 'Interrupted',
          stop: {
            situation: 'BudgetReached',
            reason: 'The mandate has no trials left.',
            stoppedAtUtc: '2026-12-22T11:00:00Z',
          },
        }),
      ),
    );
    await s.render();
    expect(s.q('sd-campaign-capture')).toBeNull();
    expect(s.q('sd-campaign-stop')!.textContent).toContain('no trials left');
    expect(s.q('sd-campaign-interrupted')!.textContent).toContain('not a scientific result');
    expect(s.q('sd-campaign-interrupted')!.textContent).toContain('last checkpoint');
    expect(s.q('sd-campaign-not-searched')).toBeNull();
  });

  it.each([
    { attempts: 60, second: true },
    { attempts: 0, second: false },
  ])(
    'ended by interruptions: "Not fully searched" on the page, no promise to resume ($attempts attempts)',
    async ({ attempts, second }) => {
      s = setupSd(SdCampaignPageComponent, { params: { id: '7' } });
      s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettingsOn()));
      const running = sdCampaign();
      s.http.expectOne(`${SD_URL}/campaigns/7`).flush(
        ok(
          sdCampaign({
            stage: 'Returned',
            status: 'Interrupted',
            outcome: 'Interrupted',
            outcomeReason: 'made-up engine reason',
            progress: { ...running.progress, attempts },
          }),
        ),
      );
      await s.render();
      const text = s.q('sd-campaign-not-searched')!.textContent!;
      expect(text).toContain('Not fully searched.');
      expect(text).toContain('not a scientific result');
      expect(text).toContain('made-up engine reason');
      expect(text.includes('no right to a second search')).toBe(second);
      expect(text.includes('technical outage')).toBe(second);
      expect(s.q('sd-campaign-interrupted')).toBeNull();
    },
  );

  it('-14 is "not found, or not visible", with Retry', async () => {
    s = setupSd(SdCampaignPageComponent, { params: { id: '7' } });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettingsOn()));
    s.http.expectOne(`${SD_URL}/campaigns/7`).flush(refused('Not found', '-14'));
    await s.render();
    expect(s.el.querySelector('[data-testid="rs-panel-notFound"]')).not.toBeNull();
  });

  it('InsufficientEvidence leads with "never a pass" and the missing evidence the engine named — not a stop, not a success', async () => {
    s = setupSd(SdCampaignPageComponent, { params: { id: '7' } });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettingsOn()));
    s.http.expectOne(`${SD_URL}/campaigns/7`).flush(
      ok(
        sdCampaign({
          status: 'Completed',
          outcome: 'InsufficientEvidence',
          outcomeReason: SD_INSUFFICIENT_REASON,
        }),
      ),
    );
    await s.render();
    expect(s.q('sd-campaign-insufficient')!.textContent).toContain('never a pass');
    expect(s.q('sd-campaign-missing')!.querySelectorAll('li').length).toBe(2);
    expect(s.q('sd-campaign-missing')!.textContent).toContain('PI-2 comparison #12');
    expect(s.q('sd-campaign-stop')).toBeNull();
  });
});
