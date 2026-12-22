/**
 * Programmes & mandates spec helpers: TestBed set-up with the real router (relative links resolve) and the reads every
 * page issues, so a spec flushes them in one line.
 */
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { settle } from './ri-fixtures';

export interface Harnessed {
  harness: RouterTestingHarness;
  http: HttpTestingController;
  el: () => HTMLElement;
  render: () => Promise<void>;
  q: (id: string) => HTMLElement | null;
  button: (text: string) => HTMLButtonElement | undefined;
}

/** Boots `component` at `/ri/<path>` under the real router with the given permissions. */
export async function bootAt(
  routes: Routes,
  url: string,
  permissions: string[],
): Promise<Harnessed> {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter(routes),
      provideAuthWithPermissions(...permissions),
      { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  const el = () => harness.routeNativeElement as HTMLElement;
  const render = async () => {
    await settle();
    harness.detectChanges();
  };
  const q = (id: string) =>
    el().ownerDocument.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const button = (text: string) =>
    [...el().ownerDocument.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === text,
    ) as HTMLButtonElement | undefined;
  return { harness, http, el, render, q, button };
}
