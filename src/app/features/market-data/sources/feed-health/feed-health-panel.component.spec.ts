import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { MarketDataFeedHealthPanelComponent } from './feed-health-panel.component';
import type { FeedHealthReport, FeedHealthSymbolRow } from './feed-health.types';

const BASE = 'http://test/api/v1/lascodia-trading-engine';
const URL = `${BASE}/admin/md/sources/feed-health`;
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = () => new Promise((r) => setTimeout(r, 0));

const sym = (over: Partial<FeedHealthSymbolRow>): FeedHealthSymbolRow => ({
  symbol: 'EURUSD',
  status: 'ok',
  reason: null,
  marketOpen: true,
  expected: true,
  excluded: false,
  lastReceivedUtc: '2026-12-07T10:00:00Z',
  secondsSinceLast: 0.2,
  instanceId: 'LASC-DATA-1',
  sources: 1,
  cadenceSamples: 1200,
  cadenceP50Ms: 247,
  cadenceP95Ms: 263,
  cadenceMaxMs: 900,
  delayP50Ms: 120,
  delayP95Ms: 240,
  delayMaxMs: 600,
  ...over,
});

const report = (symbols: FeedHealthSymbolRow[]): FeedHealthReport => ({
  generatedAtUtc: '2026-12-07T10:00:00Z',
  windowSeconds: 300,
  staleSeconds: 30,
  slowCadenceMs: 1500,
  slowDelayMs: 1000,
  alertsEnabled: true,
  quietWindow: false,
  ok: symbols.filter((s) => s.status === 'ok').length,
  slow: symbols.filter((s) => s.status === 'slow').length,
  stale: symbols.filter((s) => s.status === 'stale').length,
  closed: symbols.filter((s) => s.status === 'closed').length,
  idle: symbols.filter((s) => s.status === 'idle').length,
  symbols,
  instances: [
    {
      instanceId: 'LASC-DATA-1',
      lastBatchUtc: '2026-12-07T10:00:00Z',
      secondsSinceLast: 0.1,
      symbols: 2,
      batchSamples: 1200,
      batchCadenceP50Ms: 250,
      batchCadenceP95Ms: 260,
      delayP95Ms: 240,
      clockOffsetMs: -7_200_000,
      clockSkewed: true,
    },
  ],
});

describe('MarketDataFeedHealthPanelComponent', () => {
  let fixture: ComponentFixture<MarketDataFeedHealthPanelComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function setup(): Promise<void> {
    // JIT leaves styleUrls unresolved; stylesheets resolve to nothing (specs never assert CSS).
    await resolveJitResources();
    TestBed.configureTestingModule({
      imports: [MarketDataFeedHealthPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MarketDataFeedHealthPanelComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('lists symbols worst first with cadence, delay and the clock-skew flag', async () => {
    await setup();
    http.expectOne(URL).flush(
      ok(
        report([
          sym({ symbol: 'EURUSD' }),
          sym({
            symbol: 'GBPUSD',
            status: 'stale',
            reason: 'no prices for 45 s',
            secondsSinceLast: 45,
          }),
        ]),
      ),
    );
    await settle();
    fixture.detectChanges();

    const rows = [...el.querySelectorAll('[data-testid="fh-symbols"] tbody tr')];
    expect(rows.map((r) => r.querySelector('.ident')!.textContent!.trim())).toEqual([
      'GBPUSD',
      'EURUSD',
    ]);
    expect(rows[0].querySelector('[data-status]')!.textContent).toContain('Stale');
    expect(rows[0].textContent).toContain('no prices for 45 s');
    expect(rows[1].textContent).toContain('247 ms');
    expect(rows[1].textContent).toContain('240 ms');
    expect(el.querySelector('[data-testid="fh-summary"]')!.textContent).toContain('1 ok · 1 stale');
    expect(el.querySelector('[data-testid="fh-instances"]')!.textContent).toContain('clock skew');
    expect(el.textContent).toContain('Cadence');
  });

  it('says so when nothing has been received yet', async () => {
    await setup();
    http.expectOne(URL).flush(ok(report([])));
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="fh-empty"]')).not.toBeNull();
  });
});
