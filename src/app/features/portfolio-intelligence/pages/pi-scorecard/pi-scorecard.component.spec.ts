import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { RkMiniChartComponent } from '@shared/components/research-kit';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiScorecardPageComponent } from './pi-scorecard.component';
import { PiScorecardViewComponent } from '../../components/pi-scorecard-view/pi-scorecard-view.component';
import { PI_URL, ok, refused } from '../../testing/pi-fixtures';
import { piScorecard } from '../../testing/pi-observe-fixtures';
import { setupPiAsync, teardown, type PiSetup } from '../../testing/pi-testbed';

const SC = `${PI_URL}/scorecard`;

describe('PiScorecardPageComponent (the organisation scorecard, kit v2)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiScorecardPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  async function open() {
    s = await setupPiAsync(PiScorecardPageComponent, { withActivity: true }, [
      PiScorecardViewComponent,
      RkMiniChartComponent,
    ]);
    return s;
  }

  it('reads GET scorecard, leads with the page shell and shows the view with an as-of', async () => {
    const v = await open();
    expect(v.q('rs-panel-loading')).not.toBeNull();
    v.http.expectOne(SC).flush(ok(piScorecard()));
    await v.render();
    expect(v.el.querySelector('h2')!.textContent).toContain('Scorecard');
    expect(v.q('pi-sc-population')).not.toBeNull();
    expect(v.q('pi-sc-kpis')!.textContent).toContain('as of');
    expect(v.q('pi-sc-kpis')!.textContent).toContain('engine scorecard sc-1');
  });

  it('a plain 404 is "not available yet"; a refusal is an error, never empty data', async () => {
    let v = await open();
    v.http.expectOne(SC).flush(null, { status: 404, statusText: 'Not Found' });
    await v.render();
    expect(v.q('pi-sc-unavailable')).not.toBeNull();
    expect(v.q('pi-sc-population')).toBeNull();
    teardown(s);
    v = await open();
    v.http.expectOne(SC).flush(refused('The scorecard failed to compute.', '-500'));
    await v.render();
    expect(v.q('rs-panel-error')!.textContent).toContain('The scorecard failed to compute.');
  });

  it('a scorecard push re-reads quietly', async () => {
    const v = await open();
    v.http.expectOne(SC).flush(ok(piScorecard()));
    await v.render();
    v.activity.tickles.next({ views: ['scorecard'], cause: 'push' });
    v.http.expectOne(SC).flush(ok(piScorecard()));
    await v.render();
    expect(v.q('pi-sc-population')).not.toBeNull();
  });
});
