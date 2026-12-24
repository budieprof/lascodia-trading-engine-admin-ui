import { signal, type Provider, type Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ThemeService } from '@core/theme/theme.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { settle } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { ChartCardStubComponent } from '@features/scripting/testing/stubs';
import { RkMiniChartComponent } from '@shared/components/research-kit';

import { SdActivityService, type SdTickle } from '../services/sd-activity.service';
import { SdCampaignContext } from '../services/sd-campaign-context';
import { SdContextService } from '../services/sd-context.service';

/** A stand-in feed: specs push tickles by hand. */
export class FakeSdActivity {
  readonly mode = signal<'live' | 'polling' | 'offline'>('live');
  readonly tickles = new Subject<SdTickle>();
  changes(view: string) {
    return {
      subscribe: (fn: (t: SdTickle) => void) =>
        this.tickles.subscribe((t) => {
          if (t.views.includes(view as never)) fn(t);
        }),
    };
  }
}

export interface SdSetup<T> {
  fixture: ComponentFixture<T>;
  http: HttpTestingController;
  el: HTMLElement;
  activity: FakeSdActivity;
  render: () => Promise<void>;
  q: (id: string) => HTMLElement | null;
}

export interface SdSetupOptions {
  permissions?: string[];
  params?: Record<string, string>;
  query?: Record<string, string>;
  /** Provide a campaign context (tab specs) with this id. */
  campaignId?: number;
  providers?: Provider[];
  /** Swap the kit mini-chart's echarts card for the scripting stub (no canvas in jsdom). */
  stubCharts?: boolean;
}

/**
 * One TestBed for every strategy discovery component spec: the area services the shell provides (`SdContextService`
 * reads `GET settings` on creation — flush it), a fake activity feed, the auth double and a test API base.
 */
export function setupSd<T>(component: Type<T>, o: SdSetupOptions = {}): SdSetup<T> {
  const activity = new FakeSdActivity();
  TestBed.configureTestingModule({
    imports: [component],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      provideAuthWithPermissions(...(o.permissions ?? ['sd.read'])),
      { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      { provide: ThemeService, useValue: { theme: () => 'light' } },
      { provide: SdActivityService, useValue: activity },
      SdContextService,
      ...(o.campaignId ? [SdCampaignContext] : []),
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
    ],
  });
  if (o.stubCharts)
    TestBed.overrideComponent(RkMiniChartComponent, { set: { imports: [ChartCardStubComponent] } });
  if (o.campaignId) TestBed.inject(SdCampaignContext).id.set(o.campaignId);
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(component);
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

export function teardownSd(
  s: { http?: HttpTestingController; fixture?: ComponentFixture<unknown> } | null,
): void {
  try {
    s?.http?.verify();
  } finally {
    s?.fixture?.destroy();
    TestBed.resetTestingModule();
  }
}
