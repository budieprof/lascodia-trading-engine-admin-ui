import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Router } from '@angular/router';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { FeatureEvaluationsPageComponent } from './feature-evaluations.component';
import { FC_URL, fcEvaluation, fcRefusedEvaluation } from '../../testing/feature-fixtures';

const isList = (r: { url: string }) => r.url.startsWith(`${FC_URL}/evaluations/list`);

describe('FeatureEvaluationsPageComponent (the result in every row; status from the URL)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<FeatureEvaluationsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('reads status and featureKey from the URL (the status page links ?status=Queued)', async () => {
    s = setupPi(FeatureEvaluationsPageComponent, {
      permissions: ['smx.read'],
      query: { status: 'Queued', featureKey: 'studio:7:range_compression' },
    });
    expect(s.q('rk-skeleton-table')).not.toBeNull();
    const req = s.http.expectOne(isList);
    const q = decodeURIComponent(req.request.urlWithParams);
    expect(q).toContain('status=Queued');
    expect(q).toContain('featureKey=studio:7:range_compression');
    req.flush(ok(paged([])));
    await s.render();
    expect(s.q('rs-panel-empty')!.textContent).toContain("queued from a feature's page");
    expect((s.q('fc-evs-status') as HTMLSelectElement).value).toBe('Queued');
  });

  it('every row: verdict words, pooled Brier Δ with CI, windows improved k of n, decisions, trials, study revision link', async () => {
    s = setupPi(FeatureEvaluationsPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged([fcEvaluation(), fcRefusedEvaluation()])));
    await s.render();
    const row = s.q('fc-evs-row-81')!.textContent!;
    expect(row).toContain('Forecast only');
    expect(row).toContain('−0.004500 [−0.008000, −0.001000]');
    expect(row).toContain('4 of 5');
    expect(row).toContain('Study #7 · revision 3');
    expect(s.q('fc-evs-link-81')!.textContent).toContain('#81');
    const study = [...s.q('fc-evs-row-81')!.querySelectorAll('a')].find((a) =>
      a.textContent?.includes('Study #7'),
    )!;
    expect(study.getAttribute('href')).toBe('/research-studio/7?tab=history');
    // a refusal keeps the engine's reason inside its row; its verdict is neutral words, not an enum
    const refused = s.q('fc-evs-row-82')!.textContent!;
    expect(refused).toContain('DIAGNOSTIC');
    expect(refused).toContain('Refused');
    expect(refused).toContain('No verdict');
    expect(refused).not.toContain('None');
  });

  it('Apply writes featureKey and status into the URL', async () => {
    s = setupPi(FeatureEvaluationsPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged([fcEvaluation()])));
    await s.render();
    const router = s.fixture.debugElement.injector.get(Router);
    typeInto(s.q('fc-evs-status'), 'Refused');
    await s.render();
    (s.q('fc-evs-apply') as HTMLButtonElement).click();
    await s.render();
    const req = s.http.expectOne(isList);
    expect(req.request.urlWithParams).toContain('status=Refused');
    req.flush(ok(paged([fcRefusedEvaluation()])));
    await s.render();
    expect(router.url).toContain('status=Refused');
  });
});
