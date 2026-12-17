import {
  signal,
  type Component,
  type EnvironmentProviders,
  type Provider,
  type Type,
} from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ThemeService } from '@core/theme/theme.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { ChartCardComponent } from '@shared/components/chart-card/chart-card.component';
import { ChartCardStubComponent } from '@features/scripting/testing/stubs';

import { PiAccountContext, piAccountContext } from '../services/pi-account-context';
import { PiActivityService, type PiTickle } from '../services/pi-activity.service';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { settle } from './pi-fixtures';

/** A stand-in activity feed: specs push tickles by hand. */
export class FakePiActivity {
  readonly mode = signal<'live' | 'polling' | 'offline'>('live');
  readonly recent = signal([]);
  readonly tickles = new Subject<PiTickle>();
  changes(view: string) {
    return {
      subscribe: (fn: (t: PiTickle) => void) =>
        this.tickles.subscribe((t) => {
          if (t.views.includes(view as never)) fn(t);
        }),
    };
  }
}

export interface PiSetup<T> {
  fixture: ComponentFixture<T>;
  http: HttpTestingController;
  el: HTMLElement;
  activity: FakePiActivity;
  render: () => Promise<void>;
  q: (id: string) => HTMLElement | null;
}

export interface PiSetupOptions {
  permissions?: string[];
  accountId?: number | null;
  params?: Record<string, string>;
  query?: Record<string, string>;
  inputs?: Record<string, unknown>;
  /** Replace the real chart card with the scripting stub (echarts does not render in jsdom). */
  stubCharts?: boolean;
  withActivity?: boolean;
  providers?: Provider[];
}

/** One TestBed configuration for every Portfolio Intelligence component spec. */
export function setupPi<T>(component: Type<T>, o: PiSetupOptions = {}): PiSetup<T> {
  configurePi(component, o);
  return createPi(component, o);
}

/**
 * As {@link setupPi}, with the real chart card swapped for the scripting stub (canvases do not exist in jsdom) in
 * `component` and in each of `nested`. An override recompiles from the decorator, so its (resolved) styleUrls are
 * dropped too (specs never assert CSS) — the Research Studio `run-insights` spec pattern.
 */
export async function setupPiAsync<T>(
  component: Type<T>,
  o: PiSetupOptions = {},
  nested: Type<unknown>[] = [],
): Promise<PiSetup<T>> {
  await resolveJitResources();
  configurePi(component, { ...o, stubCharts: false });
  for (const cmp of [component, ...nested]) stubChartsIn(cmp);
  await resolveJitResources();
  return createPi(component, o);
}

/** The component's own decorator metadata (JIT keeps it on `__annotations__`). */
function metadataOf(cmp: Type<unknown>): Component {
  const ann = (cmp as unknown as { __annotations__?: Component[] }).__annotations__;
  if (!ann?.length) throw new Error(`No decorator metadata on ${cmp.name}`);
  return ann[0];
}

function stubChartsIn(cmp: Type<unknown>): void {
  const imports = (metadataOf(cmp).imports ?? []).map((i) =>
    i === ChartCardComponent ? ChartCardStubComponent : i,
  );
  TestBed.overrideComponent(cmp, {
    set: { imports, styleUrl: undefined, styleUrls: undefined, styles: [] } as Component,
  });
}

function configurePi<T>(component: Type<T>, o: PiSetupOptions): void {
  const activity = new FakePiActivity();
  const providers: (Provider | EnvironmentProviders)[] = [
    provideHttpClient(),
    provideHttpClientTesting(),
    provideRouter([]),
    provideAuthWithPermissions(...(o.permissions ?? ['portfolio.read'])),
    { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
    { provide: ThemeService, useValue: { theme: () => 'light' } },
    {
      provide: PiAccountContext,
      useValue: piAccountContext(o.accountId === undefined ? 7 : o.accountId),
    },
    ...(o.withActivity ? [{ provide: PiActivityService, useValue: activity }] : []),
    ...(o.params || o.query
      ? [
          {
            provide: ActivatedRoute,
            useValue: {
              snapshot: {
                paramMap: convertToParamMap(o.params ?? {}),
                queryParamMap: convertToParamMap(o.query ?? {}),
              },
            },
          },
        ]
      : []),
    ...(o.providers ?? []),
  ];
  TestBed.configureTestingModule({ imports: [component], providers });
  if (o.stubCharts) {
    TestBed.overrideComponent(component, {
      remove: { imports: [ChartCardComponent] },
      add: { imports: [ChartCardStubComponent] },
    });
  }
}

function createPi<T>(component: Type<T>, o: PiSetupOptions): PiSetup<T> {
  const activity =
    (TestBed.inject(PiActivityService, null, {
      optional: true,
    }) as unknown as FakePiActivity | null) ?? new FakePiActivity();
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(component);
  for (const [k, v] of Object.entries(o.inputs ?? {})) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return {
    fixture,
    http,
    el,
    activity,
    render: async () => {
      await settle();
      fixture.detectChanges();
      await settle();
      fixture.detectChanges();
    },
    q: (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null,
  };
}

export function teardown(
  s: { http?: HttpTestingController; fixture?: ComponentFixture<unknown> } | null,
): void {
  try {
    s?.http?.verify();
  } finally {
    s?.fixture?.destroy();
    TestBed.resetTestingModule();
  }
}
