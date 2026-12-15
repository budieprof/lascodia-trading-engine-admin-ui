import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { EMPTY } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { RealtimeService } from '@core/realtime/realtime.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { MdViolationsPanelComponent } from './md-violations-panel.component';
import type { IntegrityViolation } from '../md-integrity.types';

const URL = 'http://test/api/v1/lascodia-trading-engine/admin/md/reconciliation/violations';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const READ = 'platform.marketdata.integrity.read';
const MANAGE = 'platform.marketdata.integrity.manage';

const v = (over: Partial<IntegrityViolation>): IntegrityViolation => ({
  id: 5,
  kind: 'mixing',
  check: 'integrity.tick-record',
  severity: 'Critical',
  status: 'Open',
  symbol: 'EURUSD',
  table: 'TickRecord',
  offendingSource: 'LASC-7',
  firstSeenUtc: '2026-12-14T17:00:00Z',
  lastSeenUtc: '2026-12-14T18:00:00Z',
  occurrences: 4,
  rowCount: 12,
  sampleJson: '{"ids":[1,2]}',
  detail: '12 TickRecord rows from LASC-7, not the designated source',
  firstRunId: 30,
  lastRunId: 41,
  acknowledgedBy: null,
  acknowledgedAtUtc: null,
  acknowledgeReason: null,
  resolvedBy: null,
  resolvedAtUtc: null,
  resolveReason: null,
  ...over,
});
const page = (rows: IntegrityViolation[]) =>
  ok({ pager: { totalItemCount: rows.length, currentPage: 1, itemCountPerPage: 25 }, data: rows });

describe('MdViolationsPanelComponent', () => {
  let fixture: ComponentFixture<MdViolationsPanelComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function setup(permissions: string[], rows: IntegrityViolation[]): Promise<void> {
    await resolveJitResources();
    TestBed.configureTestingModule({
      imports: [MdViolationsPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        { provide: RealtimeService, useValue: { on: () => EMPTY } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MdViolationsPanelComponent);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    const req = http.expectOne(`${URL}/list`);
    expect(req.request.body).toEqual({
      currentPage: 1,
      itemCountPerPage: 25,
      filter: { status: 'Unresolved' },
    });
    req.flush(page(rows));
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  const button = (label: string) => el.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);

  it('lists unresolved violations with what, where and when; details on demand', async () => {
    await setup(
      [READ],
      [v({}), v({ id: 6, status: 'Acknowledged', acknowledgedBy: 'admin:2', severity: 'High' })],
    );
    const rows = el.querySelectorAll('[data-testid="mdi-vio-rows"] > tbody > tr');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('TickRecord');
    expect(rows[0].textContent).toContain('from LASC-7');
    expect(rows[0].textContent).toContain('4× since');
    const details = [...rows[0].querySelectorAll('button')].find((b) =>
      b.textContent!.includes('Details'),
    )!;
    details.click();
    fixture.detectChanges();
    expect(el.querySelector('#mdi-vio-5')!.textContent).toContain('"ids"');
  });

  it('hides acknowledge and resolve without the manage permission', async () => {
    await setup([READ], [v({})]);
    expect(button('Acknowledge violation 5')).toBeNull();
    expect(button('Resolve violation 5')).toBeNull();
  });

  it('offers acknowledge only while open, resolve until resolved', async () => {
    await setup([READ, MANAGE], [v({}), v({ id: 6, status: 'Acknowledged' })]);
    expect(button('Acknowledge violation 5')).not.toBeNull();
    expect(button('Resolve violation 5')).not.toBeNull();
    expect(button('Acknowledge violation 6')).toBeNull();
    expect(button('Resolve violation 6')).not.toBeNull();
  });

  it('resolves with what was done, after the dialog', async () => {
    await setup([READ, MANAGE], [v({})]);
    button('Resolve violation 5')!.click();
    fixture.detectChanges();
    http.expectNone(`${URL}/5/resolve`);
    const cmp = fixture.componentInstance;
    expect(cmp.acting()?.kind).toBe('resolve');
    cmp.submit('purged the stray rows by hand');
    const req = http.expectOne(`${URL}/5/resolve`);
    expect(req.request.body).toEqual({ reason: 'purged the stray rows by hand' });
    req.flush(ok(v({ status: 'Resolved', resolvedBy: 'admin:1' })));
    await settle();
    expect(cmp.acting()).toBeNull();
    http.expectOne(`${URL}/list`).flush(page([]));
  });

  it('filters by severity in a nested filter', async () => {
    await setup([READ], [v({})]);
    fixture.componentInstance.severity.set('Critical');
    fixture.detectChanges();
    await settle(350);
    const req = http.expectOne(`${URL}/list`);
    expect(req.request.body.filter).toEqual({ status: 'Unresolved', severity: 'Critical' });
    req.flush(page([v({})]));
  });
});
