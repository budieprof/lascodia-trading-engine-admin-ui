import { signal, type Provider, type Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Subject, filter } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ThemeService } from '@core/theme/theme.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { settle } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { ChartCardStubComponent } from '@features/scripting/testing/stubs';
import { RkMiniChartComponent } from '@shared/components/research-kit';

import { LAB_VIEWS, labViewsOf, type LabTickle, type LabView } from '../model/lab.logic';
import { LabActivityService, LabContextService } from '../services/lab-context.service';
import { LabInvestigationContext } from '../services/lab-investigation-context';

/** A stand-in activity feed: specs push tickles by hand. */
export class FakeLabActivity {
  readonly mode = signal<'live' | 'polling' | 'offline'>('live');
  readonly subject = new Subject<LabTickle>();
  changes(view: LabView) {
    return this.subject.pipe(filter((t) => t.views.includes(view)));
  }
  /** The 15 s poll while the hub is down. */
  poll(): void {
    this.subject.next({ cause: 'poll', views: LAB_VIEWS });
  }
  reconnect(): void {
    this.subject.next({ cause: 'reconnect', views: LAB_VIEWS });
  }
  /** A hub push of `kind` about `subjectType` #`subjectId`. */
  push(kind: string, subjectType: string, subjectId: number | null): void {
    this.subject.next({ cause: 'push', kind, subjectType, subjectId, views: labViewsOf(kind) });
  }
}

export interface LabSetup<T> {
  fixture: ComponentFixture<T>;
  http: HttpTestingController;
  el: HTMLElement;
  activity: FakeLabActivity;
  render: () => Promise<void>;
  q: (id: string) => HTMLElement | null;
}

export interface LabSetupOptions {
  permissions?: string[];
  params?: Record<string, string>;
  query?: Record<string, string>;
  /** Provide the investigation context (tab specs) with this id. */
  investigationId?: number;
  providers?: Provider[];
  /** Swap the kit mini-chart's echarts card for the scripting stub (no canvas in jsdom). */
  stubCharts?: boolean;
}

/**
 * One TestBed for every laboratory component spec: the area context the shell provides (`LabContextService` reads
 * `GET settings` on creation — flush it), a fake activity feed, the auth double and a test API base.
 */
export function setupLab<T>(component: Type<T>, o: LabSetupOptions = {}): LabSetup<T> {
  const activity = new FakeLabActivity();
  TestBed.configureTestingModule({
    imports: [component],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      provideAuthWithPermissions(...(o.permissions ?? ['lab.read'])),
      { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      { provide: ThemeService, useValue: { theme: () => 'light' } },
      { provide: LabActivityService, useValue: activity },
      LabContextService,
      ...(o.investigationId ? [LabInvestigationContext] : []),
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
  if (o.investigationId) TestBed.inject(LabInvestigationContext).id.set(o.investigationId);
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

export function teardownLab(
  s: { http?: HttpTestingController; fixture?: ComponentFixture<unknown> } | null,
): void {
  try {
    s?.http?.verify();
  } finally {
    s?.fixture?.destroy();
    TestBed.resetTestingModule();
  }
}
