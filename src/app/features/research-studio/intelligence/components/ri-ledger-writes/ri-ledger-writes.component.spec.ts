import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RI_URL, ok, refused, settle, typeInto } from '../../testing/ri-fixtures';
import { RiLedgerWritesComponent } from './ri-ledger-writes.component';

describe('RiLedgerWritesComponent (POST registrations, POST exposure — intel.register)', () => {
  beforeAll(async () => resolveJitResources());
  let f: ComponentFixture<RiLedgerWritesComponent>;
  let http: HttpTestingController;
  const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const button = (text: string) =>
    [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  const render = async () => {
    await settle();
    f.detectChanges();
  };

  function setup(...perms: string[]): void {
    TestBed.configureTestingModule({
      imports: [RiLedgerWritesComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideAuthWithPermissions(...perms),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    f = TestBed.createComponent(RiLedgerWritesComponent);
    document.body.appendChild(f.nativeElement);
    f.detectChanges();
  }

  afterEach(() => {
    http?.verify();
    f?.destroy();
    TestBed.resetTestingModule();
  });

  it('without intel.register neither write is offered', () => {
    setup('intel.read');
    expect(q('ri-ledger-register')).toBeNull();
    expect(q('ri-ledger-exposure')).toBeNull();
    expect((f.nativeElement as HTMLElement).textContent).toContain('needs intel.register');
  });

  it('a registration is validated like the engine, confirmed, and sent as the command', async () => {
    setup('intel.read', 'intel.register');
    const emitted: number[] = [];
    f.componentInstance.registered.subscribe((id) => emitted.push(id));
    expect((q('ri-ledger-register-open') as HTMLButtonElement).disabled).toBe(true);
    typeInto(q('ri-ledger-hypothesis'), 'Compression predicts direction');
    typeInto(q('ri-ledger-from'), '2024-01-01');
    typeInto(q('ri-ledger-to'), '2024-01-01');
    await render();
    expect((f.nativeElement as HTMLElement).textContent).toContain('toUtc must be after fromUtc.');
    typeInto(q('ri-ledger-to'), '2024-02-01');
    typeInto(q('ri-ledger-purpose'), 'Confirmation');
    typeInto(q('ri-ledger-design'), '{"folds": 5}');
    typeInto(q('ri-ledger-reg-key'), 'reg-1');
    await render();
    q('ri-ledger-register-open')!.click();
    await render();
    http.expectNone(`${RI_URL}/registrations`);
    button('Register').click();
    const req = http.expectOne(`${RI_URL}/registrations`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      hypothesis: 'Compression predicts direction',
      family: 'direction:intraday',
      symbol: 'EURUSD',
      timeframe: 'H1',
      fromUtc: '2024-01-01T00:00:00.000Z',
      toUtc: '2024-02-01T00:00:00.000Z',
      purpose: 'Confirmation',
      design: { folds: 5 },
      plannedTrials: 20,
      idempotencyKey: 'reg-1',
    });
    req.flush(ok(14, 'Registered.'));
    await render();
    expect(q('ri-ledger-result')!.textContent).toContain('Registration #14: Registered.');
    expect(emitted).toEqual([14]);
  });

  it('Confirmation on a Spent window is refused in place (-11, the engine’s words)', async () => {
    setup('intel.read', 'intel.register');
    typeInto(q('ri-ledger-hypothesis'), 'h');
    typeInto(q('ri-ledger-from'), '2024-01-01');
    typeInto(q('ri-ledger-to'), '2024-02-01');
    await render();
    q('ri-ledger-register-open')!.click();
    await render();
    button('Register').click();
    http
      .expectOne(`${RI_URL}/registrations`)
      .flush(refused('Confirmation is refused: 2024-01 is Spent for direction:intraday.', '-11'));
    await render();
    expect(q('ri-ledger-result')!.textContent).toContain('2024-01 is Spent');
    expect(q('ri-ledger-result')!.getAttribute('role')).toBe('alert');
  });

  it('an exposure declaration links a run only with its id; the UNREGISTERED message is shown verbatim', async () => {
    setup('intel.read', 'intel.register');
    const declared: number[] = [];
    f.componentInstance.declared.subscribe((id) => declared.push(id));
    typeInto(q('ri-ledger-producer'), 'notebook:alice/eurusd');
    typeInto(q('ri-ledger-exp-from'), '2024-01-01');
    typeInto(q('ri-ledger-exp-to'), '2024-01-31');
    typeInto(q('ri-ledger-trials'), '3');
    typeInto(q('ri-ledger-link-kind'), 'backtest');
    await render();
    expect((q('ri-ledger-exposure-open') as HTMLButtonElement).disabled).toBe(true);
    typeInto(q('ri-ledger-link-id'), '12');
    await render();
    q('ri-ledger-exposure-open')!.click();
    await render();
    // Declaring spends freshness irreversibly: Declare stays disabled until DECLARE is typed, without an error.
    expect(q('ri-ledger-declare-consequence')!.textContent).toContain('cannot be undone');
    expect(button('Declare').disabled).toBe(true);
    button('Declare').click();
    http.expectNone(`${RI_URL}/exposure`);
    typeInto(q('typed-confirm'), 'DECLARE');
    await render();
    expect(button('Declare').disabled).toBe(false);
    button('Declare').click();
    const req = http.expectOne(`${RI_URL}/exposure`);
    expect(req.request.body).toEqual({
      producerKey: 'notebook:alice/eurusd',
      symbol: 'EURUSD',
      timeframe: 'H1',
      fromUtc: '2024-01-01T00:00:00.000Z',
      toUtc: '2024-01-31T00:00:00.000Z',
      family: 'direction:intraday',
      trialCount: 3,
      outcomesVisible: true,
      purpose: 'Development',
      registrationId: null,
      linkedRunKind: 'backtest',
      linkedRunId: 12,
      notes: null,
    });
    req.flush(ok(88, 'Declared UNREGISTERED: no open registration covers the window.'));
    await render();
    expect(q('ri-ledger-result')!.textContent).toContain('Exposure #88: Declared UNREGISTERED');
    expect(declared).toEqual([88]);
  });

  it('a parked write (-202-approval) is pending, not failed', async () => {
    setup('intel.read', 'intel.register');
    typeInto(q('ri-ledger-producer'), 'nb:x');
    typeInto(q('ri-ledger-exp-from'), '2024-01-01');
    typeInto(q('ri-ledger-exp-to'), '2024-01-31');
    await render();
    q('ri-ledger-exposure-open')!.click();
    await render();
    typeInto(q('typed-confirm'), 'DECLARE');
    await render();
    button('Declare').click();
    http.expectOne(`${RI_URL}/exposure`).flush(refused('Sent for approval.', '-202-approval'));
    await render();
    expect(q('ri-ledger-result')!.getAttribute('role')).toBe('status');
  });
});
