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

const SUMMARY = {
  sessionId: 70,
  protocol: 't16/v1',
  participant: 'p-07',
  assistiveTechnology: 'screen reader',
  startedBy: 'mod',
  startedAtUtc: '2026-12-15T10:00:00Z',
  endedAtUtc: null,
  status: 'open',
  marks: 3,
  mistakes: 1,
  tasksMarkedCompleted: 1,
};
const page = (rows: unknown[], total = rows.length) =>
  ok({
    pager: {
      totalItemCount: total,
      currentPage: 1,
      itemCountPerPage: 20,
      pageNo: 1,
      pageSize: 20,
      filter: null,
    },
    data: rows,
  });

describe('UsabilityPageComponent (W10 T16 moderated sessions)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<UsabilityPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  const listReq = () => http.expectOne((r) => r.method === 'GET' && r.url.startsWith(`${BASE}?`));

  function setup(...permissions: string[]): void {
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
  /** Sets up and answers the first sessions-list read with `rows`. */
  async function ready(rows: unknown[], ...permissions: string[]): Promise<void> {
    setup(...permissions);
    listReq().flush(page(rows));
    await render();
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

  afterEach(() => http?.verify());

  it('lists the engine’s sessions (loading first, paged, newest first) and opens one; nothing is kept in this browser', async () => {
    setup('studio.read');
    expect(q('rs-us-sessions')!.querySelector('[data-testid="rs-panel-loading"]')).not.toBeNull();
    const r = listReq();
    expect(r.request.urlWithParams).toContain('currentPage=1');
    expect(r.request.urlWithParams).toContain('itemCountPerPage=20');
    r.flush(page([SUMMARY], 45));
    await render();
    expect(q('rs-us-session-70')!.textContent).toContain('p-07');
    expect(q('rs-us-session-70')!.textContent).toContain('1 of 6');
    expect(q('rs-us-session-70')!.textContent).toContain('t16/v1');
    expect(q('rs-us-session-70')!.textContent).toContain('still open');
    expect(q('rs-us-page')!.textContent).toContain('Page 1 of 3');
    (q('rs-us-session-70')!.querySelector('button') as HTMLButtonElement).click();
    await render();
    http.expectOne(`${BASE}/70/report`).flush(ok(REPORT));
    await render();
    expect(q('rs-us-report')).not.toBeNull();
    // The selected row is marked neutrally (aria-current + .selected), never with the green "ok" tone.
    const row = q('rs-us-session-70')!;
    expect(row.getAttribute('aria-current')).toBe('true');
    expect(row.classList.contains('selected')).toBe(true);
    expect(row.classList.contains('ok')).toBe(false);
    expect(localStorage.length).toBe(0);
  });

  it('has one "Sessions" heading (open-by-id is its toolbar field) and an as-of on the strip', async () => {
    await ready([SUMMARY], 'studio.read');
    const headings = [...el.querySelectorAll('h2, h3')].filter(
      (h) => h.textContent!.trim() === 'Sessions',
    );
    expect(headings).toHaveLength(1);
    expect(q('rs-us-sessions')!.querySelector('[data-testid="rs-us-open-id"]')).not.toBeNull();
    expect(el.textContent).toMatch(/as of \d+ \w+ \d{4}, \d\d:\d\d UTC/);
    expect(q('rs-us-start-open')).toBeNull();
    expect(el.textContent).toContain('studio.edit');
  });

  it('shows one moment the same way in the list and the report — UTC, labelled — and an abandoned task as untimed', async () => {
    // The engine may serialise a DateTime without a zone suffix; it is UTC all the same (review: 10:55 vs 11:55:11).
    const at = '2026-12-16T10:55:11';
    await ready([{ ...SUMMARY, startedAtUtc: at }], 'studio.read');
    expect(q('rs-us-session-70')!.textContent).toContain('16 Dec 2026, 10:55 UTC');
    (q('rs-us-session-70')!.querySelector('button') as HTMLButtonElement).click();
    await render();
    http.expectOne(`${BASE}/70/report`).flush(
      ok({
        ...REPORT,
        startedAtUtc: at,
        endedAtUtc: '2026-12-16T11:36:11',
        totalSeconds: 2460,
        tasks: [
          ...REPORT.tasks,
          {
            ...REPORT.tasks[0],
            task: 'explain-abstention',
            title: 'Explain one abstention',
            status: 'abandoned',
            startedAtUtc: '2026-12-16T11:20:05',
            completedAtUtc: null,
            elapsedSeconds: null,
            withinTarget: false,
            completedBy: null,
          },
        ],
      }),
    );
    await render();
    const report = q('rs-us-report')!.textContent!;
    expect(report).toContain('16 Dec 2026, 10:55:11 UTC');
    expect(report).toContain('16 Dec 2026, 11:36:11 UTC');
    expect(report).not.toContain('11:55');
    expect(report).toContain('41:00 (41.0 min)');
    const abandoned = q('rs-us-task-explain-abstention')!.textContent!;
    expect(abandoned).toContain('not timed — abandoned (started 11:20:05 UTC)');
    expect(abandoned).toContain('n/a (abandoned)');
    // Elapsed and target are separate columns.
    const created = q('rs-us-task-create-study')!.querySelectorAll('td');
    expect(created[1].textContent!.trim()).toBe('3:00');
    expect(created[2].textContent!.trim()).toBe('5 min');
    expect(created[4].textContent).toContain('completed 10:03:00 UTC');
  });

  it('filters by status and pages; empty, error and forbidden lists are their own states', async () => {
    await ready([], 'studio.read');
    expect(q('rs-us-sessions')!.querySelector('[data-testid="rs-panel-empty"]')).not.toBeNull();
    const st = q('rs-us-status') as HTMLSelectElement;
    st.value = st.options[2].value;
    st.dispatchEvent(new Event('change'));
    await render();
    const f = listReq();
    expect(f.request.urlWithParams).toContain('status=ended');
    f.flush({ status: false, data: null, message: 'Engine busy', responseCode: '-11' });
    await render();
    expect(
      q('rs-us-sessions')!.querySelector('[data-testid="rs-panel-error"]')!.textContent,
    ).toContain('Engine busy');
    TestBed.resetTestingModule();
    setup('studio.read');
    listReq().flush(
      { status: false, data: null, message: 'Forbidden', responseCode: '-403' },
      { status: 403, statusText: 'Forbidden' },
    );
    await render();
    expect(q('rs-us-sessions')!.querySelector('[data-testid="rs-panel-forbidden"]')).not.toBeNull();
  });

  it('starts a session under a pseudonym, opens its report and refreshes the engine’s list', async () => {
    await ready([], 'studio.read', 'studio.edit');
    expect(q('rs-us-participant')).toBeNull();
    q('rs-us-start-open')!.click();
    await render();
    // The pseudonym advice is information, not an error.
    expect(q('rs-us-pseudo-advice')!.classList.contains('notice--info')).toBe(true);
    await type('rs-us-participant', 'p-07');
    (q('rs-us-start') as HTMLButtonElement).click();
    await render();
    const post = http.expectOne(BASE);
    expect(post.request.body).toMatchObject({ participant: 'p-07' });
    post.flush(ok(70, 'Session started'));
    await render();
    listReq().flush(page([SUMMARY]));
    expect(q('rs-panel-loading')).not.toBeNull();
    http.expectOne(`${BASE}/70/report`).flush(ok(REPORT));
    await render();
    expect(q('rs-us-marking')).not.toBeNull();
    expect(q('rs-us-report')!.textContent).toContain('Create a study from the starter template');
    expect(q('rs-us-completed')!.textContent).toContain('1 of 1');
    expect(q('rs-us-task-create-study')).not.toBeNull();
    expect(q('rs-us-session-70')).not.toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('refuses a real-looking name before anything is sent', async () => {
    await ready([], 'studio.read', 'studio.edit');
    q('rs-us-start-open')!.click();
    await render();
    await type('rs-us-participant', 'jane.doe@example.com');
    const start = q('rs-us-start') as HTMLButtonElement;
    if (!start.disabled) start.click();
    await render();
    http.expectNone(BASE);
  });

  it('marks the selected task and reloads the report', async () => {
    await ready([], 'studio.read', 'studio.edit');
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
    http.expectOne(`${BASE}/70/report`).flush(
      ok({
        ...REPORT,
        marks: [
          {
            id: 1,
            task: 'create-study',
            mark: 'started',
            note: null,
            recordedAtUtc: '2026-12-23T09:41:07Z',
            recordedBy: 'moderator',
          },
        ],
      }),
    );
    await render();
    // The engine's recorded time for THIS mark (by the id the POST returned), never the console's clock.
    expect(q('rs-us-mark-status')!.textContent).toContain('recorded at 09:41:07 UTC (engine time)');
    expect(q('rs-us-mark-status')!.textContent).not.toContain("console's clock");
  });

  it('an accessibility note needs the note; End session marks `session` completed', async () => {
    await ready([], 'studio.read', 'studio.edit');
    await type('rs-us-open-id', '70');
    (q('rs-us-open') as HTMLButtonElement).click();
    await render();
    http.expectOne(`${BASE}/70/report`).flush(ok(REPORT));
    await render();
    expect((q('rs-us-mark-accessibility') as HTMLButtonElement).disabled).toBe(true);
    // End session is confirmed first: one click sends nothing; focus starts on Cancel.
    (q('rs-us-end') as HTMLButtonElement).click();
    await render();
    http.expectNone(`${BASE}/70/marks`);
    const dialog = el.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('no more marks can be added');
    const buttons = [...dialog.querySelectorAll('button')];
    expect(
      buttons.find((b) => b.textContent!.trim() === 'Cancel')!.hasAttribute('data-autofocus'),
    ).toBe(true);
    buttons.find((b) => b.textContent!.trim() === 'End session')!.click();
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
    await ready([SUMMARY], 'studio.read');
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
