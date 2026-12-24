import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { Permission } from '@core/auth/permissions.generated';
import { RealtimeService } from '@core/realtime/realtime.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { EAInstancesPageComponent } from './ea-instances-page.component';

/**
 * Failure ≠ empty on the fleet page (review 2026-11-16): a failed fleet read used to become [] and
 * render "No EA instances registered" — the whole fleet gone — during an engine outage.
 */
describe('EAInstancesPageComponent — a failed fleet read is not an empty fleet', () => {
  afterEach(() => TestBed.resetTestingModule());

  /** Renders the page and answers its `GET admin/ea` (the fleet list) with `answer`. */
  // The real TestRequest: its `flush` takes Angular's body union, which an `unknown` body parameter is not assignable to.
  function render(answer: (req: TestRequest) => void, permissions: string[] = []) {
    TestBed.configureTestingModule({
      imports: [EAInstancesPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        { provide: RealtimeService, useValue: { on: () => NEVER } },
      ],
    });
    const fixture = TestBed.createComponent(EAInstancesPageComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const fleet = http.match((r) => r.method === 'GET' && /\/admin\/ea$/.test(r.url));
    expect(fleet.length).toBeGreaterThan(0);
    for (const req of fleet) answer(req);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the engine\'s refusal with a retry, not "No EA instances registered"', () => {
    const root = render((req) =>
      req.flush({
        status: false,
        data: null,
        message: 'Fleet registry unavailable',
        responseCode: '-11',
      }),
    );
    const err = Array.from(root.querySelectorAll('app-error-state')).find((e) =>
      e.textContent?.includes('Could not load the EA fleet'),
    );
    expect(err?.textContent).toContain('Fleet registry unavailable');
    expect(err?.querySelector('button')?.textContent).toContain('Retry');
    expect(root.textContent).not.toContain('No EA instances registered');
  });

  it('says the engine could not be reached on a transport failure', () => {
    const root = render((req) =>
      req.error(new ProgressEvent('error'), { status: 0, statusText: '' }),
    );
    expect(root.textContent).toContain('The engine could not be reached.');
    expect(root.textContent).not.toContain('No EA instances registered');
  });

  it('keeps the empty state for a successful read with no instances', () => {
    const root = render((req) =>
      req.flush({ status: true, data: [], message: null, responseCode: '00' }),
    );
    expect(root.textContent).toContain('No EA instances registered');
    expect(root.textContent).not.toContain('Could not load the EA fleet');
  });

  // Gaps round 2: the page opens on ea.read; the fleet actions (every one a write) need access.operator.
  it('opens for ea.read with the fleet bar read-only', () => {
    const root = render(
      (req) => req.flush({ status: true, data: [], message: null, responseCode: '00' }),
      [Permission.EaRead],
    );
    expect(root.textContent).toContain('No EA instances registered');
    expect(root.querySelector('[data-testid="ea-readonly-fleet-actions"]')).not.toBeNull();
    expect(root.querySelectorAll('app-fleet-actions-bar button.action')).toHaveLength(0);
  });

  it('keeps the fleet actions for an operator', () => {
    const root = render(
      (req) => req.flush({ status: true, data: [], message: null, responseCode: '00' }),
      [Permission.EaRead, Permission.AccessOperator],
    );
    expect(root.querySelector('[data-testid="ea-readonly-fleet-actions"]')).toBeNull();
    expect(root.querySelectorAll('app-fleet-actions-bar button.action').length).toBeGreaterThan(0);
  });
});
