import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Router } from '@angular/router';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { FeatureEquivalencesPageComponent } from './feature-equivalences.component';
import { FC_URL, fcEquivalence, fcStatus } from '../../testing/feature-fixtures';

const isList = (r: { url: string }) => r.url.startsWith(`${FC_URL}/equivalences/list`);

describe('FeatureEquivalencesPageComponent (reported, never merged; empty is never "novel" without a scan)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<FeatureEquivalencesPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('reads featureKey, method, renamed and asOf from the URL; rows show method, ρ, population and rows', async () => {
    s = setupPi(FeatureEquivalencesPageComponent, {
      permissions: ['smx.read'],
      query: {
        featureKey: 'studio:7:range_compression',
        method: 'RankCorrelation',
        renamed: 'true',
        asOf: '2026-12-01T00:00:00Z',
      },
    });
    expect(s.q('rk-skeleton-table')).not.toBeNull();
    const req = s.http.expectOne(isList);
    const q = decodeURIComponent(req.request.urlWithParams);
    expect(q).toContain('featureKey=studio:7:range_compression');
    expect(q).toContain('method=RankCorrelation');
    expect(q).toContain('renamedOnly=true');
    expect(q).toContain('asOf=2026-12-01T00:00:00.000Z');
    req.flush(
      ok(
        paged([
          fcEquivalence(),
          fcEquivalence({
            id: 72,
            method: 'Definition',
            statistic: 1,
            renamed: false,
            symbol: null,
            timeframe: null,
            populationFromUtc: null,
            populationToUtc: null,
            rows: 0,
          }),
        ]),
      ),
    );
    await s.render();
    const row = s.q('fc-eq-row-71')!.textContent!;
    expect(row).toContain('Same ranking');
    expect(row).toContain('+0.970');
    expect(row).toContain('renamed copy');
    expect(row).toContain('4,200');
    expect(row).toContain('1 Jan 2025');
    expect(s.q('fc-eq-row-72')!.textContent).toContain('the definition itself');
    expect(s.q('fc-eq-link-a-71')!.getAttribute('href')).toBe(
      '/strategy-intelligence/features/entries/41',
    );
    expect(s.el.textContent).toContain('Viewing as known at');
  });

  it('an empty answer with no scan ever run says "Never scanned — coverage unknown", never novel', async () => {
    s = setupPi(FeatureEquivalencesPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged([])));
    await s.render();
    // the page reads the last scan to word the empty state
    s.http.expectOne(`${FC_URL}/status`).flush(ok(fcStatus({ lastScanAtUtc: null })));
    await s.render();
    const empty = s.q('rs-panel-empty')!.textContent!;
    expect(empty).toContain('Never scanned — coverage unknown');
    expect(empty).not.toContain('are novel');
  });

  it('an empty answer after a scan names the scan', async () => {
    s = setupPi(FeatureEquivalencesPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged([])));
    await s.render();
    s.http.expectOne(`${FC_URL}/status`).flush(ok(fcStatus()));
    await s.render();
    expect(s.q('rs-panel-empty')!.textContent).toContain(
      'No equivalence — last scan 21 Dec 2026, 09:00 UTC',
    );
  });

  it('Apply writes the filters into the URL; the detail opens the equivalence document as facts', async () => {
    s = setupPi(FeatureEquivalencesPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged([fcEquivalence()])));
    await s.render();
    const router = s.fixture.debugElement.injector.get(Router);
    typeInto(s.q('fc-eq-key'), 'symbolic:88');
    await s.render();
    (s.q('fc-eq-apply') as HTMLButtonElement).click();
    await s.render();
    const req = s.http.expectOne(isList);
    expect(decodeURIComponent(req.request.urlWithParams)).toContain('featureKey=symbolic:88');
    req.flush(ok(paged([fcEquivalence()])));
    await s.render();
    expect(decodeURIComponent(router.url)).toContain('featureKey=symbolic:88');
    (s.el.querySelector('[aria-label="Detail of equivalence 71"]') as HTMLButtonElement).click();
    await s.render();
    expect(s.q('fc-eq-detail')!.textContent).toContain('Common rows');
  });
});
