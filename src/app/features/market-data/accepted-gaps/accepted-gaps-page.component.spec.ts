import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { AcceptedDataGapsPageComponent } from './accepted-gaps-page.component';
import type { AcceptedDataGap } from './accepted-gaps.types';

const URL = 'http://test/api/v1/lascodia-trading-engine/admin/md/accepted-gaps';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = () => new Promise((r) => setTimeout(r, 0));
const MANAGE = 'platform.data.gaps.manage';

const gap = (over: Partial<AcceptedDataGap> = {}): AcceptedDataGap => ({
  id: 3,
  symbol: 'EURUSD',
  timeframe: 'H1',
  fromUtc: '2024-07-02T10:00:00Z',
  toUtc: '2024-07-02T14:00:00Z',
  reason: 'Broker history has no bars here.',
  acceptedBy: 'Ola (admin #1)',
  acceptedAtUtc: '2026-12-14T19:00:00Z',
  removed: false,
  removedBy: null,
  removedAtUtc: null,
  removalReason: null,
  ...over,
});

describe('AcceptedDataGapsPageComponent', () => {
  let fixture: ComponentFixture<AcceptedDataGapsPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function setup(permissions: string[], rows: AcceptedDataGap[]): Promise<void> {
    await resolveJitResources();
    TestBed.configureTestingModule({
      imports: [AcceptedDataGapsPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AcceptedDataGapsPageComponent);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http.expectOne(URL).flush(ok(rows));
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('lists the gaps and shows removed ones on request', async () => {
    await setup([MANAGE], [gap()]);
    const rows = el.querySelector('[data-testid="gap-rows"]')!;
    expect(rows.textContent).toContain('EURUSD');
    expect(rows.textContent).toContain('2024-07-02 10:00 UTC');
    expect(rows.textContent).toContain('4 h 00 min');
    const toggle = el.querySelector<HTMLInputElement>('[data-testid="gap-show-removed"]')!;
    toggle.click();
    fixture.detectChanges();
    await settle();
    http
      .expectOne(`${URL}?includeRemoved=true`)
      .flush(
        ok([
          gap(),
          gap({ id: 4, removed: true, removedBy: 'Ola', removalReason: 'wrong range picked' }),
        ]),
      );
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="gap-rows"]')!.textContent).toContain(
      'wrong range picked',
    );
  });

  it('hides the form and remove buttons without the permission', async () => {
    await setup([], [gap()]);
    expect(el.querySelector('[data-testid="gap-form"]')).toBeNull();
    expect(el.querySelector('[aria-label^="Remove the accepted gap"]')).toBeNull();
  });

  it('checks the draft like the engine and adds only after the confirmation', async () => {
    await setup([MANAGE], [gap()]);
    const cmp = fixture.componentInstance;
    cmp.patch({
      symbol: 'eurusd',
      timeframe: 'H1',
      from: '2024-07-02T10:00',
      to: '2024-07-02T14:00',
      reason: 'verified in MT5 history',
    });
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="gap-problems"]')!.textContent).toContain(
      'already accepted',
    );
    expect(el.querySelector<HTMLButtonElement>('[data-testid="gap-add"]')!.disabled).toBe(true);

    cmp.patch({ timeframe: '' });
    fixture.detectChanges();
    const add = el.querySelector<HTMLButtonElement>('[data-testid="gap-add"]')!;
    expect(add.disabled).toBe(false);
    add.click();
    fixture.detectChanges();
    http.expectNone(URL, 'no POST before the confirmation');
    expect(cmp.confirmText()).toContain('EURUSD all timeframes');
    cmp.add();
    const req = http.expectOne((r) => r.url === URL && r.method === 'POST');
    expect(req.request.body).toEqual({
      symbol: 'EURUSD',
      timeframe: null,
      fromUtc: '2024-07-02T10:00:00.000Z',
      toUtc: '2024-07-02T14:00:00.000Z',
      reason: 'verified in MT5 history',
    });
    req.flush(ok(9));
    await settle();
    http
      .expectOne((r) => r.url === URL && r.method === 'GET')
      .flush(ok([gap(), gap({ id: 9, timeframe: null })]));
    expect(cmp.draft().symbol).toBe('');
  });

  it('shows the engine refusal of an add', async () => {
    await setup([MANAGE], []);
    const cmp = fixture.componentInstance;
    cmp.patch({
      symbol: 'XAUUSD',
      timeframe: 'M5',
      from: '2026-01-01T00:00',
      to: '2026-01-01T02:00',
      reason: 'verified in MT5 history',
    });
    cmp.add();
    http
      .expectOne((r) => r.method === 'POST')
      .flush(
        {
          data: 0,
          status: false,
          message: 'Only a platform staff member signed in as themselves can do this.',
          responseCode: '-403',
        },
        { status: 403, statusText: 'Forbidden' },
      );
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="gap-add-error"]')!.textContent).toContain(
      'platform staff member',
    );
  });

  it('removes with a reason of at least 10 characters', async () => {
    await setup([MANAGE], [gap()]);
    el.querySelector<HTMLButtonElement>(
      '[aria-label="Remove the accepted gap 3 of EURUSD"]',
    )!.click();
    fixture.detectChanges();
    await settle();
    const confirm = el.querySelector<HTMLButtonElement>('[data-testid="md-reason-confirm"]')!;
    const reason = el.querySelector<HTMLTextAreaElement>('[data-testid="md-reason"]')!;
    reason.value = 'too short';
    reason.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(confirm.disabled).toBe(true);
    reason.value = 'the broker backfilled it';
    reason.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    const req = http.expectOne(`${URL}/3?reason=the%20broker%20backfilled%20it`);
    expect(req.request.method).toBe('DELETE');
    req.flush(ok(true));
    await settle();
    http.expectOne(URL).flush(ok([gap({ removed: true })]));
  });
});
