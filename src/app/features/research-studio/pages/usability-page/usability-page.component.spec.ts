import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { UsabilityPageComponent } from './usability-page.component';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio/usability/sessions';
const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});
const settle = () => new Promise((r) => setTimeout(r, 0));

const REPORT = {
  sessionId: 70,
  protocol: 't16/v1',
  participant: 'p-07',
  assistiveTechnology: null,
  startedAtUtc: '2026-12-15T10:00:00Z',
  endedAtUtc: null,
  tasks: [
    {
      task: 'create-study',
      title: 'Create a study from the starter template',
      targetMinutes: 5,
      status: 'completed',
      startedAtUtc: '2026-12-15T10:00:00Z',
      completedAtUtc: '2026-12-15T10:03:00Z',
      elapsedSeconds: 180,
      withinTarget: true,
      completedBy: 'p-07',
      mistakes: 1,
      assists: 0,
      notes: ['found the template'],
    },
  ],
  completed: 1,
  mistakes: 1,
  accessibilityFeedback: ['focus ring faint'],
  totalSeconds: 180,
};

describe('UsabilityPageComponent (W10 T16 moderated sessions)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<UsabilityPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(...permissions: string[]): void {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [UsabilityPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(UsabilityPageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  async function type(id: string, value: string): Promise<void> {
    const input = q(id) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await render();
  }

  afterEach(() => {
    http?.verify();
    localStorage.clear();
  });

  it('starts a session under a pseudonym, opens its report and remembers it in this browser', async () => {
    setup('studio.read', 'studio.edit');
    await type('rs-us-participant', 'p-07');
    (q('rs-us-start') as HTMLButtonElement).click();
    await render();
    const post = http.expectOne(BASE);
    expect(post.request.body).toMatchObject({ participant: 'p-07' });
    post.flush(ok(70, 'Session started'));
    await render();
    expect(q('rs-panel-loading')).not.toBeNull();
    http.expectOne(`${BASE}/70/report`).flush(ok(REPORT));
    await render();
    expect(q('rs-us-marking')).not.toBeNull();
    expect(q('rs-us-report')!.textContent).toContain('Create a study from the starter template');
    expect(q('rs-us-completed')!.textContent).toContain('1 of 1');
    expect(q('rs-us-task-create-study')).not.toBeNull();
    expect(JSON.stringify(localStorage)).toContain('70');
  });

  it('refuses a real-looking name before anything is sent', async () => {
    setup('studio.read', 'studio.edit');
    await type('rs-us-participant', 'jane.doe@example.com');
    const start = q('rs-us-start') as HTMLButtonElement;
    if (!start.disabled) start.click();
    await render();
    http.expectNone(BASE);
  });

  it('marks the selected task and reloads the report', async () => {
    setup('studio.read', 'studio.edit');
    await type('rs-us-open-id', '70');
    (q('rs-us-open') as HTMLButtonElement).click();
    await render();
    http.expectOne(`${BASE}/70/report`).flush(ok(REPORT));
    await render();
    (q('rs-us-mark-started') as HTMLButtonElement).click();
    await render();
    const mark = http.expectOne(`${BASE}/70/marks`);
    expect(mark.request.body).toEqual({ task: 'create-study', mark: 'started', note: null });
    mark.flush(ok(1));
    await render();
    http.expectOne(`${BASE}/70/report`).flush(ok(REPORT));
    await render();
    expect(q('rs-us-mark-status')!.textContent).toContain('recorded');
  });

  it('an accessibility note needs the note; End session marks `session` completed', async () => {
    setup('studio.read', 'studio.edit');
    await type('rs-us-open-id', '70');
    (q('rs-us-open') as HTMLButtonElement).click();
    await render();
    http.expectOne(`${BASE}/70/report`).flush(ok(REPORT));
    await render();
    expect((q('rs-us-mark-accessibility') as HTMLButtonElement).disabled).toBe(true);
    (q('rs-us-end') as HTMLButtonElement).click();
    await render();
    const end = http.expectOne(`${BASE}/70/marks`);
    expect(end.request.body).toMatchObject({ task: 'session', mark: 'completed' });
    end.flush(ok(2));
    await render();
    http
      .expectOne(`${BASE}/70/report`)
      .flush(ok({ ...REPORT, endedAtUtc: '2026-12-15T10:30:00Z' }));
    await render();
    expect(q('rs-us-marking')).toBeNull();
  });

  it('a report the engine cannot find is "not found", not empty; viewers without studio.edit get no marking', async () => {
    setup('studio.read');
    await type('rs-us-open-id', '999');
    (q('rs-us-open') as HTMLButtonElement).click();
    await render();
    http
      .expectOne(`${BASE}/999/report`)
      .flush({ status: false, data: null, message: 'Session not found', responseCode: '-14' });
    await render();
    expect(q('rs-panel-notFound')!.textContent).toContain('Session not found');
    expect(q('rs-panel-empty')).toBeNull();
    expect(q('rs-us-marking')).toBeNull();
  });
});
