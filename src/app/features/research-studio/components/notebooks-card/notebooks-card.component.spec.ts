import { expectTableFocus } from '../../testing/table-focus';
import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { NotebooksCardComponent } from './notebooks-card.component';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = () => new Promise((r) => setTimeout(r, 0));
const QUOTA = {
  activeSessions: 1,
  maxSessions: 2,
  maxActiveSessions: 2,
  sessions: [
    {
      id: 12,
      status: 'Running',
      expiresAtUtc: '2026-12-16T19:30:00Z',
      mine: true,
      ownerDisplayName: 'Me',
      studyId: null,
    },
  ],
  full: false,
  fullReason: null,
  cpuMinutesThisMonth: 10,
  cpuMinutesPerMonth: 600,
  storageBytes: 1024,
  storageLimitBytes: 1024 * 1024,
  notebooksAllowedByPolicy: true,
};

describe('NotebooksCardComponent — starting a session asks first (review 2026-12-16)', () => {
  let fixture: ComponentFixture<NotebooksCardComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  it('lets the keyboard reach the notebook sessions table', async () => {
    TestBed.configureTestingModule({
      imports: [NotebooksCardComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.read', 'studio.notebook'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: new URL(BASE).origin } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NotebooksCardComponent);
    fixture.detectChanges();
    http.expectOne(`${BASE}/notebooks`).flush(ok(QUOTA.sessions));
    http.expectOne(`${BASE}/notebooks/quota`).flush(ok(QUOTA));
    await render();
    expectTableFocus(fixture.nativeElement.querySelector('table'), 'Notebook sessions');
  });

  it('sends nothing on the first click; the confirmation names the quota, then starts', async () => {
    TestBed.configureTestingModule({
      imports: [NotebooksCardComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.read', 'studio.notebook'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NotebooksCardComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
    http.expectOne(`${BASE}/notebooks`).flush(ok([]));
    http.expectOne(`${BASE}/notebooks/quota`).flush(ok(null));
    await render();

    (el.querySelector('[data-testid="rs-nb-start"]') as HTMLButtonElement).click();
    await render();
    http.expectNone((r) => r.method === 'POST');
    const dialog = el.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('Start a notebook session?');
    expect(dialog.textContent).toContain('quota');

    const confirm = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Start the session',
    )!;
    // Re-review B3: the confirmation reads the quota first; confirm stays disabled until a session is known to be free.
    expect(confirm.disabled).toBe(true);
    confirm.click();
    http.expectNone((r) => r.method === 'POST');
    http.expectOne(`${BASE}/notebooks/quota`).flush(ok(QUOTA));
    await render();
    expect(dialog.textContent).toContain('1 of 2 sessions in use — yours');
    expect(confirm.disabled).toBe(false);
    confirm.click();
    await render();
    const post = http.expectOne((r) => r.method === 'POST' && r.url === `${BASE}/notebooks`);
    expect(post.request.body).toEqual({});
    post.flush({ status: false, data: null, message: 'nope', responseCode: '-11' });
    await render();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it('re-review B3: a full organisation quota keeps the start disabled, with the engine’s reason', async () => {
    TestBed.configureTestingModule({
      imports: [NotebooksCardComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.read', 'studio.notebook'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NotebooksCardComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
    http.expectOne(`${BASE}/notebooks`).flush(ok([]));
    http.expectOne(`${BASE}/notebooks/quota`).flush(ok(QUOTA));
    await render();
    (el.querySelector('[data-testid="rs-nb-start"]') as HTMLButtonElement).click();
    await render();
    http.expectOne(`${BASE}/notebooks/quota`).flush(
      ok({
        ...QUOTA,
        activeSessions: 2,
        full: true,
        fullReason: 'All 2 notebook session(s) of the organisation are in use.',
        sessions: [
          ...QUOTA.sessions,
          { ...QUOTA.sessions[0], id: 13, mine: false, ownerDisplayName: 'Ada Lovelace' },
        ],
      }),
    );
    await render();
    const dialog = el.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('2 of 2 sessions in use — yours, by Ada Lovelace');
    expect(dialog.textContent).toContain(
      'All 2 notebook session(s) of the organisation are in use.',
    );
    const confirm = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Start the session',
    )!;
    expect(confirm.disabled).toBe(true);
    confirm.click();
    http.expectNone((r) => r.method === 'POST');
  });
});
