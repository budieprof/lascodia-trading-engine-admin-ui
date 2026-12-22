import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { EMPTY } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { RealtimeService } from '@core/realtime/realtime.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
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

  async function setup(...permissions: string[]): Promise<void> {
    // JIT leaves styleUrls unresolved; stylesheets resolve to nothing (specs never assert CSS).
    await resolveJitResources();
    TestBed.configureTestingModule({
      imports: [MarketDataFeedHealthPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        { provide: RealtimeService, useValue: { on: () => EMPTY } },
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

  it('marks symbols on a live-price fallback and links to the integrity page', async () => {
    await setup('platform.marketdata.integrity.read');
    const r = report([
      sym({
        symbol: 'EURUSD',
        status: 'stale',
        reason: 'no live prices for 45 s',
        onFallback: true,
        fallbackSourceId: 'mt5-exness-mt5real9',
        fallbackSinceUtc: '2026-12-14T18:05:10Z',
      }),
      sym({ symbol: 'GBPUSD', status: 'stale', onFallback: true, fallbackSourceId: null }),
      sym({ symbol: 'USDJPY' }),
    ]);
    http.expectOne(URL).flush(ok({ ...r, onFallback: 2 }));
    await settle();
    fixture.detectChanges();

    const marks = [...el.querySelectorAll('[data-testid="fh-fallback"]')];
    expect(marks.map((m) => m.textContent!.trim())).toEqual([
      'On fallback',
      'Fallback: none eligible',
    ]);
    expect(el.textContent).toContain('live prices from mt5-exness-mt5real9 since 18:05:10 UTC');
    expect(el.textContent).toContain('no secondary passes the guards');
    expect(el.querySelector('[data-testid="fh-summary"]')!.textContent).toContain('2 on fallback');
    expect(el.querySelector('a[href="/market-data/integrity"]')).not.toBeNull();
  });

  it('shows no integrity link without the read permission', async () => {
    await setup();
    http.expectOne(URL).flush(ok(report([sym({})])));
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="fh-fallback"]')).toBeNull();
    expect(el.querySelector('a[href="/market-data/integrity"]')).toBeNull();
  });

  it('shows stale-skipped symbols distinctly, not as an error (engine 2026-12-16)', async () => {
    await setup();
    const r = report([
      sym({ symbol: 'EURUSD' }),
      sym({
        symbol: 'BTCUSD',
        status: 'idle',
        expected: false,
        staleSkipped: true,
        lastDataUtc: '2024-11-02T00:00:00Z',
        reason:
          'stale, skipped: no data since 2024-11-02; per-symbol workers skip it until data returns',
        secondsSinceLast: null,
      }),
      sym({ symbol: 'USDNGN', staleSeries: ['H4', 'D1'] }),
    ]);
    http.expectOne(URL).flush(ok({ ...r, staleSkipped: 1, staleSymbolSkipDays: 14 }));
    await settle();
    fixture.detectChanges();

    const rows = [...el.querySelectorAll('[data-testid="fh-symbols"] tbody tr')];
    const btc = rows.find((x) => x.querySelector('.ident')!.textContent!.trim() === 'BTCUSD')!;
    expect(rows.at(-1)).toBe(btc);
    const status = btc.querySelector('[data-status]')!;
    expect(status.getAttribute('data-status')).toBe('stale-skipped');
    expect(status.textContent).toContain('Stale, skipped');
    expect(status.classList.contains('bad')).toBe(false);
    expect(btc.textContent).toContain('last data 2024-11-02');
    expect(el.querySelector('[data-testid="fh-stale-series"]')!.textContent).toContain('H4, D1');
    expect(el.querySelector('[data-testid="fh-summary"]')!.textContent).toContain(
      '1 stale, skipped',
    );
    expect(el.textContent).toContain('14 days');
  });
});
