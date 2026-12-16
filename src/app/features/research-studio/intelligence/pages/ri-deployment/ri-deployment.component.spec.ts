import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiDeploymentPageComponent } from './ri-deployment.component';
import {
  RI_URL,
  ok,
  paged,
  refused,
  riAutonomyChange,
  riConfirmationRequest,
  settle,
  typeInto,
} from '../../testing/ri-fixtures';

const REQUESTS = `${RI_URL}/confirmation-requests/list?currentPage=1&itemCountPerPage=20`;
const CHANGES = `${RI_URL}/autonomy/changes?take=200`;
const WAVE_C = [
  `${RI_URL}/deployment/status`,
  `${RI_URL}/confirmations/list?currentPage=1&itemCountPerPage=20`,
  `${RI_URL}/handoffs/list?currentPage=1&itemCountPerPage=20`,
];

describe('RiDeploymentPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiDeploymentPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(): void {
    TestBed.configureTestingModule({
      imports: [RiDeploymentPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('intel.read'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RiDeploymentPageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  /** The embedded wave C section: answered as a running engine without the feat/ri-c routes (plain 404). */
  function waveCMissing(): void {
    for (const url of WAVE_C) http.expectOne(url).flush(null, { status: 404, statusText: 'Not Found' });
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('shows confirmation requests, L4/demotion changes; wave C sections say what the running engine lacks', async () => {
    setup();
    expect(q('rs-panel-loading')).not.toBeNull();
    http.expectOne(REQUESTS).flush(ok(paged([riConfirmationRequest()])));
    http.expectOne(CHANGES).flush(
      ok([
        riAutonomyChange({ id: 1 }),
        riAutonomyChange({
          id: 2,
          kind: 'Demoted',
          fromLevel: 'L4',
          toLevel: 'L3',
          reason: 'Candidate diverged.',
        }),
      ]),
    );
    waveCMissing();
    await render();
    const row = q('ri-deployment-request-4')!;
    expect(row.textContent).toContain('Requested');
    expect(row.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/investigations/21',
    );
    const changes = q('ri-deployment-changes')!;
    expect(changes.textContent).toContain('Candidate diverged.');
    expect(changes.textContent).not.toContain('L1 → L2');
    const pending = el.querySelectorAll('[data-testid="ri-pending"]');
    expect(pending.length).toBe(3);
    expect([...pending].every((p) => p.textContent!.includes('feat/ri-c'))).toBe(true);
    // No override is offered while the engine cannot answer it.
    expect(
      [...el.querySelectorAll('button')].some((b) => /halt|retire/i.test(b.textContent ?? '')),
    ).toBe(false);
  });

  it('empty and filtered reads; no L4 history is worded', async () => {
    setup();
    http.expectOne(REQUESTS).flush(ok(paged([])));
    http.expectOne(CHANGES).flush(ok([]));
    waveCMissing();
    await render();
    expect(q('rs-panel-empty')!.textContent).toContain('No confirmation requests');
    expect(q('ri-deployment-no-l4')).not.toBeNull();
    typeInto(q('ri-deployment-status'), 'Accepted');
    await render();
    http
      .expectOne(
        `${RI_URL}/confirmation-requests/list?status=Accepted&currentPage=1&itemCountPerPage=20`,
      )
      .flush(ok(paged([riConfirmationRequest({ status: 'Accepted' })])));
    await render();
    expect(q('ri-deployment-request-4')!.textContent).toContain('Accepted');
  });

  it('failures keep their own states', async () => {
    setup();
    http.expectOne(REQUESTS).flush(null, { status: 404, statusText: 'Not Found' });
    http.expectOne(CHANGES).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    waveCMissing();
    await render();
    expect(el.textContent).toContain('feat/ri-b1');
    expect(q('rs-panel-forbidden')).not.toBeNull();
  });
});
