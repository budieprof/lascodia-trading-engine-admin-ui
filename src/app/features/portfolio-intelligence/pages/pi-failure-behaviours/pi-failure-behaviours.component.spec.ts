import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiFailureBehavioursPageComponent } from './pi-failure-behaviours.component';
import { PI_URL, ok } from '../../testing/pi-fixtures';
import { piFailureBehaviours } from '../../testing/pi-observe-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const FB = `${PI_URL}/govern/failure-behaviours`;

describe('PiFailureBehavioursPageComponent (FR-P22 catalogue)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiFailureBehavioursPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('groups the catalogue by outcome, shows the guarantees, the response and the proving test', async () => {
    s = setupPi(PiFailureBehavioursPageComponent);
    s.http.expectOne(FB).flush(ok(piFailureBehaviours()));
    await s.render();
    expect(s.q('pi-fb-guarantees')!.textContent).toContain('Never an order');
    expect(s.q('pi-fb-table')!.textContent).toContain('Outcome: Reverted');
    expect(s.q('pi-fb-OutOfBounds')!.textContent).toContain('Revert, suspend expansion, demote P3');
    expect(s.q('pi-fb-OutOfBounds')!.textContent).toContain('Protective management unaffected');
    expect(s.q('pi-fb-test-OutOfBounds')!.textContent).toContain('T3');
    expect(s.q('pi-fb-affected-count')!.textContent).toContain('0');
  });

  it('a response that affects protective management reads in the bad tone, in words', async () => {
    s = setupPi(PiFailureBehavioursPageComponent);
    const rows = piFailureBehaviours();
    rows[0] = { ...rows[0], protectiveUnaffected: false };
    s.http.expectOne(FB).flush(ok(rows));
    await s.render();
    expect(s.q('pi-fb-affected-StaleEvidence')!.textContent).toContain('AFFECTED');
    expect(s.q('pi-fb-affected-count')!.textContent).toContain('1');
  });

  it('a plain 404 (an engine without PI-6) is "not available yet", never an error', async () => {
    s = setupPi(PiFailureBehavioursPageComponent);
    s.http.expectOne(FB).flush(null, { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('pi-fb-unavailable')!.textContent).toContain('governed application (PI-6)');
    expect(s.q('rs-panel-error')).toBeNull();
  });
});
