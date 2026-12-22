import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { SdStatusPageComponent } from './sd-status.component';
import { SD_URL, sdStatus } from '../../testing/dossier-fixtures';

describe('SdStatusPageComponent (SX-4 status)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<SdStatusPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('switches, coverage, awaiting reviews and every situation (zero shown as zero)', async () => {
    s = setupPi(SdStatusPageComponent, { permissions: ['smx.read'] });
    expect(s.q('rs-panel-loading')).not.toBeNull();
    s.http.expectOne(`${SD_URL}/lifecycle/status`).flush(ok(sdStatus()));
    await s.render();
    expect(s.q('sd-st-enabled')!.textContent).toContain('on');
    expect(s.q('sd-st-covered')!.textContent).toContain('11 of 12');
    expect(s.q('sd-st-awaiting')!.textContent).toContain('1');
    expect(s.q('sd-st-sit-MechanismFailed')!.textContent).toContain('2');
    expect(s.q('sd-st-sit-FeedCorrection')!.textContent).toContain('0');
    expect(s.q('sd-st-sit-InsufficientEvidence')!.textContent).toContain('Insufficient evidence');
  });

  it('forbidden is its own state', async () => {
    s = setupPi(SdStatusPageComponent, { permissions: ['smx.read'] });
    s.http
      .expectOne(`${SD_URL}/lifecycle/status`)
      .flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await s.render();
    expect(s.q('rs-panel-forbidden')).not.toBeNull();
  });
});
