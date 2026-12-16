import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import type { ResearchStudyRun } from '../../research-studio.types';
import { RunExportComponent } from './run-export.component';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});
const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function run(status: ResearchStudyRun['status'] = 'Completed'): ResearchStudyRun {
  return {
    id: 41,
    researchStudyId: 7,
    researchStudyRevisionId: 902,
    revisionNumber: 2,
    kind: 'Development',
    researchHoldoutEvaluationId: null,
    status,
    stage: 'done',
    progressDone: 1,
    progressTotal: 1,
    progressMessage: null,
    queuedBy: 'ana',
    queuedAtUtc: '2026-12-15T09:00:00Z',
    startedAtUtc: '2026-12-15T09:00:05Z',
    completedAtUtc: '2026-12-15T09:10:00Z',
    cancelRequestedAtUtc: null,
    attempt: 1,
    errorCode: null,
    errorMessage: null,
    fitsExecuted: 1,
    fitsReused: 0,
    summary: null,
    trials: [],
  };
}

describe('RunExportComponent (W8 export with per-part rights, HTML/PDF report)', () => {
  let fixture: ComponentFixture<RunExportComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  beforeEach(() => {
    // jsdom has no object URLs (the download path saves through one).
    URL.createObjectURL = vi.fn(() => 'blob:test');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });

  function setup(r: ResearchStudyRun, ...permissions: string[]): void {
    TestBed.configureTestingModule({
      imports: [RunExportComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RunExportComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('run', r);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  async function render(ms = 0): Promise<void> {
    await settle(ms);
    fixture.detectChanges();
  }
  async function choose(part: string): Promise<void> {
    const box = q(`rs-export-part-${part}`) as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await render();
  }

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  it('offers nothing for a run that has not finished', () => {
    setup(run('Running'), 'studio.read', 'studio.export');
    expect(q('rs-run-export-41')).toBeNull();
  });

  it('exports the chosen parts and names each withheld part with its reason', async () => {
    setup(run(), 'studio.read', 'studio.export');
    await choose('Source');
    await choose('Predictions');
    (q('rs-export-json') as HTMLButtonElement).click();
    const req = http.expectOne((r) => r.url.startsWith(`${BASE}/runs/41/export`));
    expect(req.request.url).toContain('parts=Source,Predictions');
    req.flush(
      ok({
        format: 'lascodia-research-studio-run/v2',
        includedParts: ['Summary', 'Source'],
        withheld: [
          { part: 'Predictions', reason: 'Your share does not include row-level predictions.' },
        ],
        manifest: { manifestSha256: 'feedface' },
        trials: [],
      }),
    );
    await render();
    expect(q('rs-export-withheld')!.textContent).toContain(
      'Your share does not include row-level predictions.',
    );
    expect(q('rs-export-manifest-sha')!.textContent).toContain('feedface');
    expect(q('rs-export-outcome')!.textContent).toContain('Source');
  });

  it('without studio.export only the report is offered', () => {
    setup(run(), 'studio.read');
    expect(q('rs-export-json')).toBeNull();
    expect(q('rs-report-pdf')).not.toBeNull();
  });

  it('a refused report shows the engine’s words instead of saving the refusal as a file', async () => {
    setup(run(), 'studio.read');
    (q('rs-report-pdf') as HTMLButtonElement).click();
    const req: TestRequest = http.expectOne((r) => r.url.startsWith(`${BASE}/runs/41/report`));
    expect(req.request.url).toContain('format=pdf');
    req.flush(
      new Blob(
        [
          JSON.stringify({
            status: false,
            data: null,
            message: 'The study is quarantined.',
            responseCode: '-11',
          }),
        ],
        {
          type: 'application/json',
        },
      ),
      { headers: { 'Content-Type': 'application/json' } },
    );
    await render(20);
    await render();
    expect(q('rs-export-error')!.textContent).toContain('The study is quarantined.');
    expect(q('rs-report-saved')).toBeNull();
  });

  it('a saved report shows its SHA-256 headers', async () => {
    setup(run(), 'studio.read');
    (q('rs-report-html') as HTMLButtonElement).click();
    http
      .expectOne((r) => r.url.startsWith(`${BASE}/runs/41/report`))
      .flush(new Blob(['<html></html>'], { type: 'text/html' }), {
        headers: {
          'Content-Type': 'text/html',
          'X-Content-SHA256': 'abc123',
          'X-Manifest-SHA256': 'def456',
          'Content-Disposition': 'attachment; filename="research-run-41.html"',
        },
      });
    await render();
    expect(q('rs-report-saved')!.textContent).toContain('research-run-41.html');
    expect(q('rs-report-sha')!.textContent).toContain('abc123');
  });

  it('an operator-disabled export (HTTP 503 -503) is its own state, not a refusal', async () => {
    setup(run(), 'studio.read', 'studio.export');
    (q('rs-export-json') as HTMLButtonElement).click();
    http
      .expectOne((r) => r.url.startsWith(`${BASE}/runs/41/export`))
      .flush(
        {
          status: false,
          data: null,
          message: "Research Studio 'exports' is disabled by a platform operator (maintenance).",
          responseCode: '-503',
        },
        { status: 503, statusText: 'Service Unavailable' },
      );
    await render();
    expect(q('rs-export-disabled')!.textContent).toContain('Disabled by a platform operator');
    expect(q('rs-export-disabled')!.textContent).toContain('maintenance');
    expect(q('rs-export-error')).toBeNull();
  });
});
