import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { SdRehabilitationPageComponent } from './sd-rehabilitation.component';
import { SD_URL, sdRefusedRehabilitation, sdRehabilitation } from '../../testing/dossier-fixtures';

describe('SdRehabilitationPageComponent (FR-X17)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<SdRehabilitationPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('a new paused draft, never a reactivation; every eligibility check; lineage', async () => {
    s = setupPi(SdRehabilitationPageComponent, { permissions: ['smx.read'], params: { id: '71' } });
    s.http.expectOne(`${SD_URL}/rehabilitations/71`).flush(ok(sdRehabilitation()));
    await s.render();
    expect(s.q('sd-rh-new-draft')!.textContent).toContain('A NEW paused draft');
    expect(s.q('sd-rh-new-draft')!.textContent).toContain('never reactivated');
    expect(s.q('sd-rh-new-draft')!.querySelector('a')!.getAttribute('href')).toBe('/strategies/77');
    expect(s.q('sd-rh-changes')!.textContent).toContain('Scope');
    expect(s.el.querySelectorAll('[data-testid^="sd-elig-"]').length).toBe(4);
    // UX gaps 2026-12-23: the engine names both strategies; no "strategy #id" fallback.
    expect(s.q('sd-rh-new-draft')!.textContent).toContain(
      'EURUSD H1 compression · London (EURUSD)',
    );
    expect(s.q('sd-rh-new-draft')!.textContent).toContain('EURUSD H1 compression (EURUSD)');
    expect(s.q('sd-rh-new-draft')!.textContent).not.toContain('strategy #');
  });

  it('UX gaps 2026-12-23: a strategy the engine no longer finds reads "#id (not found)"', async () => {
    s = setupPi(SdRehabilitationPageComponent, { permissions: ['smx.read'], params: { id: '71' } });
    s.http.expectOne(`${SD_URL}/rehabilitations/71`).flush(
      ok(
        sdRehabilitation({
          retiredStrategyName: null,
          retiredStrategySymbol: null,
          retiredStrategyNameState: 'notFound',
        }),
      ),
    );
    await s.render();
    expect(s.q('sd-rh-new-draft')!.textContent).toContain('#42 (not found)');
  });

  it('a refusal keeps its failed check and created nothing', async () => {
    s = setupPi(SdRehabilitationPageComponent, { permissions: ['smx.read'], params: { id: '72' } });
    s.http.expectOne(`${SD_URL}/rehabilitations/72`).flush(ok(sdRefusedRehabilitation()));
    await s.render();
    expect(s.q('sd-rh-state')!.textContent).toContain('Refused');
    expect(s.q('sd-rh-new-draft')!.textContent).toContain('No candidate was created');
    expect(s.q('sd-elig-changes-what-trades')!.textContent).toContain('Failed');
  });

  it('a rehabilitation of hidden research is withheld whole (-14): hidden from you or does not exist', async () => {
    s = setupPi(SdRehabilitationPageComponent, { permissions: ['smx.read'], params: { id: '79' } });
    s.http
      .expectOne(`${SD_URL}/rehabilitations/79`)
      .flush(refused('Rehabilitation not found', '-14'));
    await s.render();
    expect(s.q('rs-panel-notFound')!.textContent).toContain('hidden from you or does not exist');
  });
});
