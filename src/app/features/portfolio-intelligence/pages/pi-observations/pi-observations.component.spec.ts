import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiObservationsPageComponent } from './pi-observations.component';
import { PI_URL, ok } from '../../testing/pi-fixtures';
import { piCommissionOutcome, piObservation } from '../../testing/pi-investigate-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiObservationsPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiObservationsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('shows the evidence and fingerprint; commissioning is confirmed and reports the engine outcome', async () => {
    s = setupPi(PiObservationsPageComponent, {
      permissions: ['portfolio.read', 'portfolio.manage'],
    });
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/observations`))
      .flush(ok([piObservation()]));
    await s.render();
    const fp = 'fp-0a1b2c3d4e5f60718293';
    expect(s.q('pi-obs-fp-' + fp)!.textContent).toContain(fp);
    expect(s.q('pi-obs-' + fp)!.textContent).toContain('minimum lot rounding');
    (s.q('pi-obs-commission-' + fp) as HTMLButtonElement).click();
    await s.render();
    s.http.expectNone(`${PI_URL}/commissions`);
    s.fixture.componentInstance.commission();
    const post = s.http.expectOne(`${PI_URL}/commissions`);
    expect(post.request.body).toEqual({
      tradingAccountId: 7,
      portfolioBacktestRunId: null,
      observationFingerprint: fp,
    });
    post.flush(
      ok(
        piCommissionOutcome({
          action: 'RefuseLoop',
          status: 'RefusedLoop',
          reason: 'the last commission of this class failed and the evidence has not grown',
        }),
      ),
    );
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/observations`))
      .flush(ok([piObservation({ commissionId: 501, commissionStatus: 'RefusedLoop' })]));
    await s.render();
    expect(s.q('pi-obs-notice')!.textContent).toContain('Loop refused');
    expect(s.q('pi-obs-notice')!.textContent).toContain('evidence has not grown');
  });

  it('a reader has no commission action; an engine without PI-4 is not available yet', async () => {
    s = setupPi(PiObservationsPageComponent, { permissions: ['portfolio.read'] });
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/observations`))
      .flush('', { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('pi-obs-unavailable')).not.toBeNull();
  });
});
