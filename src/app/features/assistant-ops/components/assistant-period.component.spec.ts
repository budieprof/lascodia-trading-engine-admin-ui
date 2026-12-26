import { type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, Subject } from 'rxjs';
import { expect, it, vi } from 'vitest';

import { NotificationService } from '@core/notifications/notification.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { AssistantOpsApiService } from '../assistant-ops-api.service';
import { AssistantEvalsPanelComponent } from './assistant-evals-panel.component';
import { AssistantOutcomesPanelComponent } from './assistant-outcomes-panel.component';
import { AssistantQualityPanelComponent } from './assistant-quality-panel.component';

// Each read "Last 30 days" over figures for 60 or 90.
it.each<[string, Type<{ days(): number }>, number]>([
  ['evals', AssistantEvalsPanelComponent as never, 60],
  ['outcomes', AssistantOutcomesPanelComponent as never, 90],
  ['quality', AssistantQualityPanelComponent as never, 90],
])('the %s panel shows the period it asked for', (_, panel, days) => {
  const api = { evalRuns: () => NEVER, outcomes: () => NEVER, quality: () => NEVER };
  TestBed.configureTestingModule({
    imports: [panel],
    providers: [
      provideRouter([]),
      provideAuthWithPermissions('access.operator'),
      { provide: AssistantOpsApiService, useValue: api },
      { provide: RealtimeService, useValue: { on: () => new Subject() } },
      { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(panel);
  fixture.detectChanges();
  const box = [...(fixture.nativeElement as HTMLElement).querySelectorAll('select')].find((s) =>
    s.textContent?.includes('Last 30 days'),
  )!;
  expect(fixture.componentInstance.days()).toBe(days);
  expect(box.value).toBe(String(days));
});
