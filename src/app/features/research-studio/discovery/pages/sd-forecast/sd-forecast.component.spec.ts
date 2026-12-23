import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';

import { SD_URL, sdForecast, sdReport, sdSettingsOn } from '../../testing/sd-fixtures';
import { setupSd, teardownSd, type SdSetup } from '../../testing/sd-testbed';
import { SdForecastTabComponent } from './sd-forecast.component';

describe('SdForecastTabComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: SdSetup<SdForecastTabComponent> | null = null;
  afterEach(() => {
    teardownSd(s);
    s = null;
  });

  // The engine sends `forecast: null` until PI-5 Observe is wired; this drives the page with the ASSUMED shape.
  it('expected vs what happened at the horizon, the unchanged alternative beside it', async () => {
    s = setupSd(SdForecastTabComponent, { campaignId: 7 });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettingsOn()));
    s.http
      .expectOne(`${SD_URL}/campaigns/7/report`)
      .flush(ok(sdReport({ forecast: sdForecast() })));
    await s.render();
    expect(s.q('sd-forecast-verdict')!.textContent).toContain('Within the forecast');
    expect(s.q('sd-forecast-selected')!.textContent).toContain('0.60 %');
    expect(s.q('sd-forecast-unchanged')!.textContent).toContain(
      'Keep the portfolio without the candidate',
    );
    expect(s.q('sd-forecast-diff')!.textContent).toContain('+0.20');
    expect(s.q('sd-forecast-attribution')!.textContent).toContain('fill');
  });

  it('no forecast (what the engine sends today) is an empty state that says when one is registered', async () => {
    s = setupSd(SdForecastTabComponent, { campaignId: 7 });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettingsOn()));
    s.http.expectOne(`${SD_URL}/campaigns/7/report`).flush(ok(sdReport()));
    await s.render();
    expect(s.el.querySelector('[data-testid="rs-panel-empty"]')!.textContent).toContain(
      'registered at handoff',
    );
  });

  it('a forecast the console cannot read is "not registered", never guessed', async () => {
    s = setupSd(SdForecastTabComponent, { campaignId: 7 });
    s.http.expectOne(`${SD_URL}/settings`).flush(ok(sdSettingsOn()));
    s.http
      .expectOne(`${SD_URL}/campaigns/7/report`)
      .flush(ok(sdReport({ forecast: { something: 'else' } })));
    await s.render();
    expect(s.el.querySelector('[data-testid="rs-panel-empty"]')).not.toBeNull();
  });
});
