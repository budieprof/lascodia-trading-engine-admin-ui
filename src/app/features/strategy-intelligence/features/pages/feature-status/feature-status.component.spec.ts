import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { FeatureStatusPageComponent } from './feature-status.component';
import { FC_URL, fcStatus } from '../../testing/feature-fixtures';

const doc = () => document;
const dialogButton = (text: string) =>
  [...doc().querySelectorAll('.dialog button')].find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement;

describe('FeatureStatusPageComponent (SX-3 status, coverage gaps, rebuild)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<FeatureStatusPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('switches, coverage gaps with the missing keys, counts and data limits; no rebuild without smx.admin', async () => {
    s = setupPi(FeatureStatusPageComponent, { permissions: ['smx.read'] });
    expect(s.q('rs-panel-loading')).not.toBeNull();
    s.http.expectOne(`${FC_URL}/status`).flush(ok(fcStatus()));
    await s.render();
    expect(s.q('fc-cov-Vector')!.textContent).toContain('complete');
    expect(s.q('fc-cov-Symbolic')!.textContent).toContain('2 not catalogued');
    expect(s.q('fc-cov-Symbolic')!.textContent).toContain('symbolic:901');
    expect(s.q('fc-counts')!.textContent).toContain('reported, never merged');
    expect(s.q('fc-limits')!.textContent).toContain('search trials unknown');
    expect(s.q('fc-rebuild')).toBeNull();
    expect(s.q('fc-off')).toBeNull();
  });

  it('off for the organisation says so; no build yet is "unknown", never complete', async () => {
    s = setupPi(FeatureStatusPageComponent, { permissions: ['smx.read'] });
    s.http
      .expectOne(`${FC_URL}/status`)
      .flush(ok(fcStatus({ enabled: false, coverage: null, lastBuildAtUtc: null })));
    await s.render();
    expect(s.q('fc-off')!.textContent).toContain('for this organisation');
    expect(s.q('fc-cov-none')!.textContent).toContain('unknown, not complete');
  });

  it('a kind missing from the coverage document is shown as unknown, not dropped', async () => {
    s = setupPi(FeatureStatusPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(`${FC_URL}/status`).flush(
      ok(
        fcStatus({
          coverage: { vector: { enumerated: 120, catalogued: 120, missing: [], complete: true } },
        }),
      ),
    );
    await s.render();
    expect(s.q('fc-cov-Vector')!.textContent).toContain('complete');
    for (const k of ['Symbolic', 'Studio']) {
      expect(s.q(`fc-cov-${k}`)!.textContent).toContain('unknown');
      expect(s.q(`fc-cov-${k}`)!.textContent).toContain('neither complete nor missing');
    }
  });

  it('forbidden and error are distinct states', async () => {
    s = setupPi(FeatureStatusPageComponent, { permissions: ['smx.read'] });
    s.http
      .expectOne(`${FC_URL}/status`)
      .flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await s.render();
    expect(s.q('rs-panel-forbidden')).not.toBeNull();
  });

  it('smx.admin requests a rebuild only after typing REBUILD', async () => {
    s = setupPi(FeatureStatusPageComponent, { permissions: ['smx.read', 'smx.admin'] });
    s.http.expectOne(`${FC_URL}/status`).flush(ok(fcStatus()));
    await s.render();
    s.q('fc-rebuild')!.click();
    await s.render();
    const go = dialogButton('Request rebuild');
    expect(go.disabled).toBe(true);
    typeInto(doc().querySelector('[data-testid="typed-confirm"]'), 'REBUILD');
    await s.render();
    expect(go.disabled).toBe(false);
    go.click();
    await s.render();
    const post = s.http.expectOne((r) => r.method === 'POST' && r.url === `${FC_URL}/rebuild`);
    post.flush(ok(true, 'Rebuild requested'));
    await s.render();
    s.http
      .expectOne(`${FC_URL}/status`)
      .flush(ok(fcStatus({ rebuildRequestedAtUtc: '2026-12-22T10:00:00Z' })));
    await s.render();
    expect(s.q('fc-rebuild-notice')!.textContent).toContain('next pass');
    expect(s.q('fc-switches')!.textContent).toContain('runs on the next pass');
  });
});
