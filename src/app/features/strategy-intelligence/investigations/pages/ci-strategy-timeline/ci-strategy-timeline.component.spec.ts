import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, RouteReuseStrategy, provideRouter, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ThemeService } from '@core/theme/theme.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import {
  REMOUNT_ON_PARAM_CHANGE,
  RemountOnParamChangeStrategy,
} from '@core/routing/remount-on-param-change.strategy';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused, settle, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';

import { CiStrategyTimelinePageComponent } from './ci-strategy-timeline.component';
import { CI_URL, ciInvestigation, ciPaged, ciTimeline } from '../../testing/investigation-fixtures';

const AREA = 'strategy-intelligence/investigations';
const ROUTES: Routes = [
  { path: `${AREA}/strategies`, component: CiStrategyTimelinePageComponent },
  {
    path: `${AREA}/strategies/:strategyId`,
    component: CiStrategyTimelinePageComponent,
    data: { [REMOUNT_ON_PARAM_CHANGE]: true },
  },
];
const AS_OF = '2026-12-15T09:00:00.000Z';

/** The release fix of 2026-12-22: the as-of lives in the URL and survives opening another strategy (a remount). */
describe('CiStrategyTimelinePageComponent (SX-6 stitched timeline per strategy)', () => {
  beforeAll(async () => resolveJitResources());
  let http: HttpTestingController | null = null;
  afterEach(() => {
    http?.match(() => true);
    http?.verify();
    http = null;
    TestBed.resetTestingModule();
  });

  function setup(): HttpTestingController {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(ROUTES),
        provideAuthWithPermissions('smx.read', 'smx.manage'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        { provide: ThemeService, useValue: { theme: () => 'light' } },
        { provide: RouteReuseStrategy, useClass: RemountOnParamChangeStrategy },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return http;
  }

  /** Answers the timeline read of `strategyId` and the list read beside it; returns the timeline's `asOf`. */
  function answer(h: HttpTestingController, strategyId: number): string | null {
    const t = h.expectOne((r) => r.url.startsWith(`${CI_URL}/strategies/${strategyId}/timeline`));
    const asOf = new URL(t.request.url).searchParams.get('asOf');
    t.flush(
      strategyId === 1209 ? ok(ciTimeline()) : refused('Strategy not found', '-14'),
    );
    h.match((r) => r.url.startsWith(`${CI_URL}/investigations/list`)).forEach((r) =>
      r.flush(ok(ciPaged(strategyId === 1209 ? [ciInvestigation()] : []))),
    );
    return asOf;
  }

  it('reads ?asOf on mount, keeps it when Open moves to another strategy, and shows it in the form', async () => {
    const h = setup();
    const harness = await RouterTestingHarness.create();
    const first = await harness.navigateByUrl(
      `/${AREA}/strategies/1209?asOf=${encodeURIComponent(AS_OF)}`,
      CiStrategyTimelinePageComponent,
    );
    expect(answer(h, 1209)).toBe(AS_OF);
    harness.detectChanges();
    const el = harness.routeNativeElement as HTMLElement;
    const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
    expect((q('ci-st-asof') as HTMLInputElement).value).toBe('2026-12-15T09:00');
    expect(q('ci-st-asof-notice')!.textContent).toContain('Viewing as known at');
    // Links out of the as-of view carry it.
    expect(q('ci-st-investigations')!.getAttribute('href')).toContain('strategyId=1209');
    expect(q('ci-st-investigations')!.getAttribute('href')).toContain('asOf=');

    typeInto(q('ci-st-strategy'), '1210');
    harness.detectChanges();
    (q('ci-st-open') as HTMLButtonElement).click();
    await settle();
    await harness.fixture.whenStable();
    // The remounted page reads ?asOf in ngOnInit: one change-detection pass runs it (the click's navigation does not).
    harness.detectChanges();
    await settle();

    const router = TestBed.inject(Router);
    const url = router.parseUrl(router.url);
    expect(router.url.split('?')[0]).toBe(`/${AREA}/strategies/1210`);
    expect(url.queryParams['asOf']).toBe(AS_OF);
    // A new instance (the route remounts per strategy) read the as-of from the URL.
    const second = harness.routeDebugElement!.componentInstance as CiStrategyTimelinePageComponent;
    expect(second).not.toBe(first);
    expect(second.asOf()).toBe(AS_OF);
    expect(answer(h, 1210)).toBe(AS_OF);
    harness.detectChanges();
    const el2 = harness.routeNativeElement as HTMLElement;
    expect((el2.querySelector('[data-testid="ci-st-asof"]') as HTMLInputElement).value).toBe(
      '2026-12-15T09:00',
    );
    expect(el2.textContent).toContain('This strategy is hidden from you or does not exist.');
  });

  it('a new as-of on the same strategy goes into the URL and re-reads; no as-of reads now', async () => {
    const h = setup();
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/${AREA}/strategies/1209`, CiStrategyTimelinePageComponent);
    expect(answer(h, 1209)).toBeNull();
    harness.detectChanges();
    const el = harness.routeNativeElement as HTMLElement;
    typeInto(el.querySelector('[data-testid="ci-st-asof"]'), '2026-12-15T09:00');
    harness.detectChanges();
    (el.querySelector('[data-testid="ci-st-open"]') as HTMLButtonElement).click();
    await settle();
    await harness.fixture.whenStable();
    const router = TestBed.inject(Router);
    expect(router.parseUrl(router.url).queryParams['asOf']).toBe(AS_OF);
    expect(answer(h, 1209)).toBe(AS_OF);
  });
});
