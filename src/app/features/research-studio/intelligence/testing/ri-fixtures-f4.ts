/**
 * F4 spec helpers (findings, finding detail, question detail, dependencies, proposals): a routed page under a
 * `RouterTestingHarness` so `:id` and `?q=` come from a real navigation, and a few extra engine-shaped builders.
 */
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { ChartCardStubComponent } from '@features/scripting/testing/stubs';
import { RkMiniChartComponent } from '@shared/components/research-kit';

import { settle } from './ri-fixtures';

export interface RoutedPage {
  harness: RouterTestingHarness;
  http: HttpTestingController;
  el: () => HTMLElement;
  render: () => Promise<void>;
  q: (id: string) => HTMLElement | null;
}

/** Mounts `component` at `/ri/<path>` (pattern `routePath`, e.g. `findings/:id`) and navigates to `url`. */
export async function routedPage(
  component: Type<unknown>,
  routePath: string,
  url: string,
  permissions: string[],
  extraRoutes: { path: string; component: Type<unknown> }[] = [],
): Promise<RoutedPage> {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([{ path: `ri/${routePath}`, component }, ...extraRoutes]),
      provideAuthWithPermissions(...permissions),
      { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
    ],
  });
  // The kit's reliability / mini charts render on an echarts canvas, which jsdom lacks: swap the chart card for the
  // scripting stub inside rk-mini-chart (the PI testbed's pattern). Assertions read the wrapper, its table and toggles.
  TestBed.overrideComponent(RkMiniChartComponent, { set: { imports: [ChartCardStubComponent] } });
  const http = TestBed.inject(HttpTestingController);
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  const el = () => harness.routeNativeElement as HTMLElement;
  const render = async () => {
    await settle();
    harness.detectChanges();
  };
  const q = (id: string) => el().querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  return { harness, http, el, render, q };
}
