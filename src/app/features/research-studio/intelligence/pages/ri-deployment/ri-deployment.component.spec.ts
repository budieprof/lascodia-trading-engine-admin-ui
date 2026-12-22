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
import { riDeployStatus } from '../../testing/ri-fixtures-c';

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
  /** The embedded wave C section (its own spec covers it): answered empty here. */
  function waveCMissing(): void {
    http.expectOne(WAVE_C[0]).flush(ok(riDeployStatus({ activeHandoffs: [] })));
    for (const url of WAVE_C.slice(1)) http.expectOne(url).flush(ok(paged([])));
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('shows confirmation requests, L4/demotion changes and the wave C sections', async () => {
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
    expect(row.textContent).toContain('UTC');
    expect(row.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/investigations/21',
    );
    // The rationale is loop output: boxed as untrusted text.
    expect(row.querySelector('[data-testid="ri-untrusted"]')).not.toBeNull();
    expect([...row.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toContain(
      '/research-studio/intelligence/findings/101',
    );
    // A request opens its frozen candidate as facts beside the table.
    (row.querySelector('th button') as HTMLButtonElement).click();
    await render();
    expect(q('ri-deployment-request-detail')!.textContent).toContain('Study id');
    const changes = q('ri-deployment-changes')!;
    expect(changes.textContent).toContain('Candidate diverged.');
    expect(changes.textContent).not.toContain('L1 — drafts and proposals → L2');
    expect(changes.textContent).toContain('L4 — protocol confirmation and handoff');
    // The header names the deployment state read by wave C.
    expect(q('ri-deployment-summary')!.textContent).toContain('Deployment running');
    expect(q('ri-deploy-status')).not.toBeNull();
    expect(el.textContent).not.toMatch(/not available yet/);
    // No override without intel.mandate.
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
    expect(
      [...el.querySelectorAll('[data-testid="rs-panel-empty"]')].some((e) =>
        (e.textContent ?? '').includes('No confirmation requests'),
      ),
    ).toBe(true);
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
    expect(q('rs-panel-notFound')).not.toBeNull();
    expect(q('rs-panel-forbidden')).not.toBeNull();
    expect(el.textContent).not.toMatch(/feat\/ri-b1|not available yet/);
  });
});
