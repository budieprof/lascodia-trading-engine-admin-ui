import type { Provider, Type } from '@angular/core';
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

import { LabContextService, LabPollService } from '../services/lab-context.service';
import { LabInvestigationContext } from '../services/lab-investigation-context';

/** A stand-in refresh clock: specs tick it by hand. */
export class FakeLabPoll {
  readonly subject = new Subject<void>();
  readonly ticks = this.subject.asObservable();
  tick(): void {
    this.subject.next();
  }
}

export interface LabSetup<T> {
  fixture: ComponentFixture<T>;
  http: HttpTestingController;
  el: HTMLElement;
  poll: FakeLabPoll;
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
 * `GET settings` on creation — flush it), a fake refresh clock, the auth double and a test API base.
 */
export function setupLab<T>(component: Type<T>, o: LabSetupOptions = {}): LabSetup<T> {
  const poll = new FakeLabPoll();
  TestBed.configureTestingModule({
    imports: [component],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      provideAuthWithPermissions(...(o.permissions ?? ['lab.read'])),
      { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      { provide: ThemeService, useValue: { theme: () => 'light' } },
      { provide: LabPollService, useValue: poll },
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
    poll,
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
