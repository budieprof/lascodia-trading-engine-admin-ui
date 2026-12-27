import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { EMPTY } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { RealtimeService } from '@core/realtime/realtime.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { MdReconciliationPanelComponent } from './md-reconciliation-panel.component';
import type { ReconciliationOverview, ReconciliationRun } from '../md-integrity.types';

const BASE = 'http://test/api/v1/lascodia-trading-engine/admin/md/reconciliation';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const READ = 'platform.marketdata.integrity.read';
const MANAGE = 'platform.marketdata.integrity.manage';

const run = (over: Partial<ReconciliationRun> = {}): ReconciliationRun => ({
  id: 41,
  status: 'Completed',
  manual: false,
  requestedBy: null,
  reason: null,
  symbol: null,
  windowFromUtc: '2026-12-14T17:00:00Z',
  windowToUtc: '2026-12-14T18:00:00Z',
  queuedAtUtc: '2026-12-14T18:02:00Z',
  startedAtUtc: '2026-12-14T18:02:01Z',
  completedAtUtc: '2026-12-14T18:02:43Z',
  error: null,
  symbolsChecked: 2,
  checksRun: 20,
  checksFailed: 1,
  violationsOpened: 1,
  summaryJson: null,
  ...over,
});

const OVERVIEW: ReconciliationOverview = {
  latestRun: run(),
  symbols: [
    {
      symbol: 'EURUSD',
      passed: false,
      checks: 10,
      failed: 1,
      worstSeverity: 'Critical',
      results: [
        {
          id: 1,
          runId: 41,
          symbol: 'EURUSD',
          check: 'integrity.tick-record',
          sourceId: 'mt5-other',
          window: 'run',
          passed: false,
          severity: 'Critical',
          rowsChecked: 5000,
          value: 12,
          threshold: 0,
          figuresJson: '{"rows":12}',
          detail: '12 TickRecord rows from LASC-7',
          createdAtUtc: '2026-12-14T18:02:40Z',
        },
      ],
    },
  ],
  openViolationsBySeverity: { Critical: 1, Warning: 2 },
  openViolations: 3,
  activeJobs: [],
  enabled: true,
  intervalMinutes: 15,
};

describe('MdReconciliationPanelComponent', () => {
  let fixture: ComponentFixture<MdReconciliationPanelComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function setup(...permissions: string[]): Promise<void> {
    await resolveJitResources();
    TestBed.configureTestingModule({
      imports: [MdReconciliationPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        { provide: RealtimeService, useValue: { on: () => EMPTY } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MdReconciliationPanelComponent);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http.expectOne(`${BASE}/overview`).flush(ok(OVERVIEW));
    const list = http.expectOne(`${BASE}/runs/list`);
    expect(list.request.body).toEqual({ currentPage: 1, itemCountPerPage: 20, filter: {} });
    list.flush(
      ok({ pager: { totalItemCount: 1, currentPage: 1, itemCountPerPage: 20 }, data: [run()] }),
    );
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('shows the latest run, unresolved violations by severity and the per-symbol checks', async () => {
    await setup(READ);
    expect(el.querySelector('[data-testid="mdi-latest-run"]')!.textContent).toContain(
      '1 failed of 20',
    );
    const sev = el.querySelector('[data-testid="mdi-open-by-sev"]')!;
    expect(sev.textContent).toContain('Critical 1');
    expect(sev.textContent).toContain('Warning 2');
    const checks = [...el.querySelectorAll('button')].find(
      (b) => b.textContent!.trim() === 'Checks',
    )!;
    checks.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('integrity.tick-record');
    expect(el.textContent).toContain('12 TickRecord rows from LASC-7');
    expect(el.querySelector('[data-testid="mdi-run-now"]')).toBeNull();
  });

  it('asks the violations tab to show a severity', async () => {
    await setup(READ);
    let shown: string | null = null;
    fixture.componentInstance.showViolations.subscribe((s) => (shown = s));
    el.querySelector<HTMLButtonElement>(
      '[aria-label^="Critical "][aria-label$=": show these violations"]',
    )!.click();
    expect(shown).toBe('Critical');
  });

  it('runs now with a reason and follows the job until it completes', async () => {
    await setup(READ, MANAGE);
    el.querySelector<HTMLButtonElement>('[data-testid="mdi-run-now"]')!.click();
    fixture.detectChanges();
    const cmp = fixture.componentInstance;
    cmp.patch({ symbol: 'eurusd', from: '2026-12-14T10:00', to: '2026-12-15T11:00' });
    expect(cmp.draftProblems()[0]).toContain('24 hours');
    cmp.patch({ to: '2026-12-14T12:00' });
    expect(cmp.draftProblems()).toEqual([]);
    cmp.runNow('verify after outage');
    const post = http.expectOne((r) => r.url === `${BASE}/runs` && r.method === 'POST');
    expect(post.request.body).toEqual({
      symbol: 'EURUSD',
      fromUtc: '2026-12-14T10:00:00.000Z',
      toUtc: '2026-12-14T12:00:00.000Z',
      reason: 'verify after outage',
    });
    post.flush(ok({ jobId: 77, status: 'Queued', alreadyQueued: false }));
    await settle();
    http.expectOne(`${BASE}/overview`).flush(ok(OVERVIEW));
    http.expectOne(`${BASE}/runs/list`).flush(ok({ pager: { totalItemCount: 0 }, data: [] }));
    await settle(5);
    http
      .expectOne(`${BASE}/runs/77`)
      .flush(ok({ run: run({ id: 77, status: 'Running', completedAtUtc: null }), symbols: [] }));
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="mdi-job-status"]')!.textContent).toContain('Running');
    await settle(3_050);
    http.expectOne(`${BASE}/runs/77`).flush(
      ok({
        run: run({ id: 77, status: 'Completed', manual: true, symbol: 'EURUSD' }),
        symbols: OVERVIEW.symbols,
      }),
    );
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="mdi-job-status"]')!.textContent).toContain('Completed');
    // Done: the overview and history are re-read, and polling stops.
    http.expectOne(`${BASE}/overview`).flush(ok(OVERVIEW));
    http
      .expectOne(`${BASE}/runs/list`)
      .flush(ok({ pager: { totalItemCount: 1 }, data: [run({ id: 77 })] }));
    await settle(3_100);
    http.expectNone(`${BASE}/runs/77`);
  }, 15_000);

  it('opens one run’s checks from the history', async () => {
    await setup(READ);
    el.querySelector<HTMLButtonElement>('[aria-label="Checks of run 41"]')!.click();
    fixture.detectChanges();
    http.expectOne(`${BASE}/runs/41`).flush(ok({ run: run(), symbols: OVERVIEW.symbols }));
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="mdi-run-detail"]')!.textContent).toContain('EURUSD');
  });
});
