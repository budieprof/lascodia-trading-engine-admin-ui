import { afterEach, describe, expect, it } from 'vitest';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Subject } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { RealtimeService } from '@core/realtime/realtime.service';
import { declareSignalIo } from '@shared/testing/jit-signal-io';

import { ChartAlertManagerComponent } from './chart-alert-manager.component';
import type { ChartAlertDto, ChartAlertFireDto } from './chart-alerts.types';
import { LIVE_ORDER_EDITING_FLAG } from '../trading/live-order-edit';

declareSignalIo(ChartAlertManagerComponent, {
  inputs: ['symbol', 'timeframe', 'precision', 'lastClose', 'focusId', 'scriptAlertFocusId'],
  outputs: ['closed', 'jump'],
});

const BASE = 'http://test/api/v1/lascodia-trading-engine';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });

function dto(id: number, over: Partial<ChartAlertDto> = {}): ChartAlertDto {
  return {
    id,
    name: `Alert ${id}`,
    symbol: 'EURUSD',
    timeframe: '60',
    kind: 'Price',
    side: 'Bid',
    condition: 'CrossingUp',
    price: 1.085,
    upperPrice: null,
    geometry: null,
    drawingId: null,
    drawingKind: null,
    frequency: 'once',
    expiresAtUtc: null,
    channels: ['InApp'],
    messageTemplate: null,
    severity: 'Medium',
    status: 'Active',
    statusReason: null,
    createdAt: '2026-12-01T08:00:00Z',
    updatedAt: '2026-12-01T08:00:00Z',
    lastFiredAt: null,
    fireCount: 0,
    ...over,
  };
}

const FAILED_FIRE = {
  id: 70,
  chartAlertId: 4,
  symbol: 'EURUSD',
  timeframe: '60',
  firedAtUtc: '2026-12-24T10:00:00Z',
  barTimeMs: 1_766_570_400_000,
  title: 'Alert 4',
  side: 'Bid',
  price: 1.09,
  deliveries: [
    { channel: 'Email', status: 'Failed', attempts: 3, lastError: 'SMTP', deliveredAt: null },
  ],
} as unknown as ChartAlertFireDto;

/** P1-E / C22: alert states and recovery. Every engine call is answered by HttpTestingController. */
describe('ChartAlertManagerComponent states (P1-E / C22)', () => {
  let fixture: ComponentFixture<ChartAlertManagerComponent>;
  let http: HttpTestingController;
  const connected = signal(true);

  function setup(flag: boolean) {
    connected.set(true);
    TestBed.configureTestingModule({
      imports: [ChartAlertManagerComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: RUNTIME_CONFIG,
          useValue: {
            apiBaseUrl: 'http://test',
            featureFlags: { [LIVE_ORDER_EDITING_FLAG]: flag },
          },
        },
        {
          provide: RealtimeService,
          useValue: { on: () => new Subject().asObservable(), isConnected: connected },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ChartAlertManagerComponent);
    fixture.componentRef.setInput('symbol', 'EURUSD');
    fixture.detectChanges();
  }
  const el = () => fixture.nativeElement as HTMLElement;
  const q = (id: string) => el().querySelector(`[data-testid="${id}"]`);
  const states = () =>
    Array.from(el().querySelectorAll('.cam-sub[data-state]')).map((n) =>
      n.getAttribute('data-state'),
    );
  const answerList = (
    list = [dto(1), dto(2, { status: 'Paused' }), dto(3, { status: 'Triggered' }), dto(4)],
  ) =>
    http
      .match((r) => r.method === 'GET' && r.url === `${BASE}/chart-alert`)
      .forEach((r) => r.flush(ok(list)));
  const answerFires = () =>
    http
      .match((r) => r.url.startsWith(`${BASE}/chart-alert/fires`))
      .forEach((r) => r.flush(ok([FAILED_FIRE])));

  afterEach(() => {
    fixture.destroy();
    http.verify();
  });

  it('switch off: no fire log read, the engine status words as before', () => {
    setup(false);
    http.expectNone((r) => r.url.startsWith(`${BASE}/chart-alert/fires`));
    answerList();
    fixture.detectChanges();
    expect(states()).toEqual([]);
    expect(q('cam-reconciling')).toBeNull();
    expect(el().textContent).toContain('Fired');
  });

  it('shows states only after the list and the fire log answered, and again after a reconnect', () => {
    setup(true);
    expect(q('cam-reconciling')).not.toBeNull();
    answerList();
    fixture.detectChanges();
    // Still waiting for the fire log: no state yet.
    expect(q('cam-reconciling')).not.toBeNull();
    expect(el().textContent).toContain('Checking…');
    answerFires();
    fixture.detectChanges();
    expect(q('cam-reconciling')).toBeNull();
    expect(states()).toEqual(['armed', 'muted', 'triggered', 'failed']);
    expect(el().textContent).toContain('Failed to deliver');

    connected.set(false);
    fixture.detectChanges();
    expect(q('cam-reconciling')).not.toBeNull();
    connected.set(true);
    fixture.detectChanges();
    answerList();
    answerFires();
    fixture.detectChanges();
    expect(q('cam-reconciling')).toBeNull();
  });

  it('keeps a refused action visible with Try again, and re-reads after a success', () => {
    setup(true);
    answerList();
    answerFires();
    fixture.detectChanges();
    const pause = Array.from(el().querySelectorAll<HTMLButtonElement>('.cam-actions button')).find(
      (b) => b.textContent?.trim() === 'Pause',
    )!;
    pause.click();
    http
      .expectOne(`${BASE}/chart-alert/1/pause`)
      .flush({ status: false, responseCode: '-11', message: 'Alert is locked', data: null });
    fixture.detectChanges();
    expect(q('cam-rejected')!.textContent).toContain(
      'Pause of alert #1 was not applied: Alert is locked',
    );

    (q('cam-retry') as HTMLButtonElement).click();
    http.expectOne(`${BASE}/chart-alert/1/pause`).flush(ok(dto(1, { status: 'Paused' })));
    fixture.detectChanges();
    expect(q('cam-rejected')).toBeNull();
    // A success re-reads before the state is shown.
    expect(q('cam-reconciling')).not.toBeNull();
    answerList();
    answerFires();
  });

  it('offers to show a fire’s bar on the chart', () => {
    setup(true);
    answerList();
    answerFires();
    fixture.detectChanges();
    const jumps: unknown[] = [];
    fixture.componentInstance.jump.subscribe((j) => jumps.push(j));
    const log = Array.from(el().querySelectorAll<HTMLButtonElement>('.cam-actions button')).filter(
      (b) => b.textContent?.trim() === 'Log',
    )[3];
    log.click();
    http.expectOne(`${BASE}/chart-alert/4/fires?limit=20`).flush(ok([FAILED_FIRE]));
    fixture.detectChanges();
    (q('cam-jump') as HTMLButtonElement).click();
    expect(jumps).toEqual([
      { alertId: 4, symbol: 'EURUSD', timeframe: '60', barTimeMs: FAILED_FIRE.barTimeMs },
    ]);
  });
});
