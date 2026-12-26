import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { expect, it, vi } from 'vitest';

import { NotificationService } from '@core/notifications/notification.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { AssistantOpsApiService } from '../assistant-ops-api.service';
import { lessonActions } from '../assistant-ops.logic';
import type { AssistantLesson } from '../assistant-ops.types';
import { AssistantLessonsPanelComponent } from './assistant-lessons-panel.component';

// The scope box read "Everywhere" for a lesson that applies to one symbol, and approving kept the symbol.
it('the review form shows where the lesson applies', () => {
  const lesson = {
    id: 7,
    status: 'Candidate',
    source: 'correction',
    scopeKind: 'symbol',
    scopeValue: 'EURUSD',
    text: 'Check the spread first.',
    sourceConversationIds: [],
    createdAtUtc: '2026-11-10T08:00:00Z',
    injectedCount: 0,
  } as unknown as AssistantLesson;
  TestBed.configureTestingModule({
    imports: [AssistantLessonsPanelComponent],
    providers: [
      provideAuthWithPermissions('access.operator'),
      { provide: AssistantOpsApiService, useValue: { lessons: () => of([lesson]) } },
      { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(AssistantLessonsPanelComponent);
  fixture.detectChanges();
  fixture.componentInstance.open(
    lesson,
    lessonActions('Candidate').find((a) => a.kind === 'approve')!,
  );
  fixture.detectChanges();
  const scope = [
    ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLSelectElement>('select'),
  ].find((s) => [...s.options].some((o) => o.value === 'global'))!;
  expect(scope.value).toBe('symbol');
});
