import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Subject, filter, map } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { RealtimeService } from '@core/realtime/realtime.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { MdLiveFallbackPanelComponent } from './md-live-fallback-panel.component';
import type { FallbackSymbolState, LivePriceFallbackState } from '../md-integrity.types';

const BASE = 'http://test/api/v1/lascodia-trading-engine/admin/md/live-price-fallback';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const READ = 'platform.marketdata.integrity.read';
const MANAGE = 'platform.marketdata.integrity.manage';

const sym = (over: Partial<FallbackSymbolState>): FallbackSymbolState => ({
  symbol: 'EURUSD',
  designatedInstanceId: 'LASC-DATA-1',
  primarySourceId: 'mt5-metaquotes-demo',
  primaryInstanceId: 'LASC-DATA-1',
  mode: 'primary',
  isFallback: false,
  servingSourceId: null,
  servingInstanceId: null,
  fallbackSinceUtc: null,
  reason: null,
  primaryAgeSeconds: 0.4,
  primaryLiveStreakSeconds: 600,
  secondaryAgeSeconds: null,
  divergencePips: 0.3,
  boundPips: 2,
  maxDivergencePips: null,
  enabled: true,
  paused: false,
  pinnedSourceId: null,
  lastRefusal: null,
  lastRefusalUtc: null,
  candidates: [],
  ...over,
});

const state = (
  symbols: FallbackSymbolState[],
  over: Partial<LivePriceFallbackState> = {},
): LivePriceFallbackState => ({
  generatedAtUtc: '2026-12-14T18:10:00Z',
  isLeader: true,
  servedBy: 'mac2',
  enabled: true,
  symbolsOnFallback: symbols.filter((s) => s.isFallback).length,
  globalPause: null,
  activeOverrides: [],
  symbols,
  ...over,
});

describe('MdLiveFallbackPanelComponent', () => {
  let fixture: ComponentFixture<MdLiveFallbackPanelComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let pushes: Subject<{ name: string; payload: unknown }>;

  async function setup(permissions: string[], live: LivePriceFallbackState): Promise<void> {
    await resolveJitResources();
    pushes = new Subject();
    TestBed.configureTestingModule({
      imports: [MdLiveFallbackPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        {
          provide: RealtimeService,
          useValue: {
            on: (name: string) =>
              pushes.pipe(
                filter((m) => m.name === name),
                map((m) => m.payload),
              ),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MdLiveFallbackPanelComponent);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http.expectOne(`${BASE}/state`).flush(ok(live));
    http.expectOne(`${BASE}/overrides?limit=50`).flush(ok([]));
    http.expectOne(`${BASE}/settings`).flush(
      ok({
        settings: [
          {
            key: 'MarketData:LivePriceFallback:MaxOverrideMinutes',
            group: 'fallback',
            type: 'int',
            value: null,
            effective: '240',
            layer: 'default',
            default: '240',
            min: 5,
            max: 1440,
            description: '',
          },
        ],
        symbolOverrides: [],
        rules: [],
      }),
    );
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  const buttons = (text: string) =>
    [...el.querySelectorAll('button')].filter((b) => b.textContent!.trim().startsWith(text));

  it('shows each symbol: designated vs serving, the FALLBACK badge, divergence and candidates', async () => {
    await setup(
      [READ],
      state([
        sym({ symbol: 'AUDUSD' }),
        sym({
          symbol: 'EURUSD',
          mode: 'fallback',
          isFallback: true,
          servingSourceId: 'mt5-exness-mt5real9',
          fallbackSinceUtc: '2026-12-14T18:05:00Z',
          reason: 'designated silent for 25 s',
          primaryAgeSeconds: 312,
          secondaryAgeSeconds: 0.8,
          divergencePips: 0.4,
          boundPips: 2,
          candidates: [
            {
              sourceId: 'mt5-exness-mt5real9',
              instanceId: 'LASC-27',
              tradingAccountId: 27,
              accountType: 'Real',
              realAccount: true,
              receiptAgeSeconds: 0.8,
              tickAgeSeconds: 0.9,
              bid: 1.05321,
              ask: 1.05327,
              divergencePips: 0.4,
              maxDivergencePips: null,
              boundPips: 2,
              alignedPairs: 32,
              eligible: true,
              reason: null,
              reasonCode: null,
              rank: 1,
            },
            {
              sourceId: 'mt5-other',
              instanceId: null,
              tradingAccountId: 24,
              accountType: 'Demo',
              realAccount: false,
              receiptAgeSeconds: 40,
              tickAgeSeconds: 41,
              bid: null,
              ask: null,
              divergencePips: null,
              maxDivergencePips: null,
              boundPips: 2,
              alignedPairs: 0,
              eligible: false,
              reason: 'quote 40 s old',
              reasonCode: 'stale',
              rank: 0,
            },
          ],
        }),
      ]),
    );
    const rows = [...el.querySelectorAll('[data-testid="mdi-states"] > tbody > tr')];
    expect(rows[0].getAttribute('data-symbol')).toBe('EURUSD'); // attention first
    expect(rows[0].querySelector('[data-testid="mdi-status"]')!.textContent).toContain(
      'On fallback',
    );
    expect(rows[0].querySelector('[data-testid="mdi-is-fallback"]')).not.toBeNull();
    expect(rows[0].textContent).toContain('mt5-metaquotes-demo');
    expect(rows[0].textContent).toContain('mt5-exness-mt5real9');
    expect(rows[0].textContent).toContain('0.40 pips / 2.00 pips');
    expect(rows[0].textContent).toContain('5 min 00 s ago');
    expect(el.querySelector('[data-testid="mdi-on-fallback"]')!.textContent).toContain(
      '1 on fallback',
    );

    const toggle = buttons('1 of 2 eligible')[0];
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const detail = el.querySelector('#mdi-cand-EURUSD')!;
    expect(detail.textContent).toContain('chosen');
    expect(detail.textContent).toContain('Stale quote');
    expect(detail.textContent).toContain('real money');
  });

  it('offers no change to a person without the manage permission', async () => {
    await setup([READ], state([sym({})]));
    expect(buttons('Pause')).toHaveLength(0);
    expect(buttons('Pin')).toHaveLength(0);
    expect(el.querySelector('[data-testid="mdi-pause-all"]')).toBeNull();
  });

  it('says so when the answer did not come from the money-path leader', async () => {
    await setup([READ], state([], { isLeader: false, servedBy: 'research-1' }));
    expect(el.querySelector('[data-testid="mdi-not-leader"]')!.textContent).toContain('research-1');
  });

  it('pauses one symbol only after the reason dialog, with bounded minutes', async () => {
    await setup([READ, MANAGE], state([sym({})]));
    expect(el.querySelector('[data-testid="mdi-pause-all"]')).not.toBeNull();
    el.querySelector<HTMLButtonElement>('[aria-label="Pause the fallback for EURUSD"]')!.click();
    fixture.detectChanges();
    await settle();
    http.expectNone(`${BASE}/pause`);
    const cmp = fixture.componentInstance;
    cmp.patch({ minutes: 500 });
    fixture.detectChanges();
    expect(cmp.actionProblems()[0]).toContain('1 to 240');
    cmp.patch({ minutes: 30 });
    cmp.submit('designated feed late');
    const req = http.expectOne(`${BASE}/pause`);
    expect(req.request.body).toEqual({
      symbol: 'EURUSD',
      minutes: 30,
      reason: 'designated feed late',
    });
    req.flush(
      ok({
        id: 9,
        kind: 'Pause',
        symbol: 'EURUSD',
        sourceId: null,
        reason: 'designated feed late',
        createdBy: 'admin:1',
        createdAtUtc: '2026-12-14T18:10:00Z',
        expiresAtUtc: '2026-12-14T18:40:00Z',
        clearedAtUtc: null,
        clearedBy: null,
        clearReason: null,
        active: true,
      }),
    );
    await settle();
    expect(cmp.action()).toBeNull();
    // The panel re-reads its state and overrides after a change.
    http.expectOne(`${BASE}/state`).flush(ok(state([sym({ paused: true })])));
    http.expectOne(`${BASE}/overrides?limit=50`).flush(ok([]));
  });

  it('keeps the dialog open with the engine refusal', async () => {
    await setup([READ, MANAGE], state([sym({ candidates: [] })]));
    const cmp = fixture.componentInstance;
    cmp.openPin(cmp.rows()[0]);
    cmp.patch({ sourceId: 'mt5-unknown' });
    cmp.submit('prefer this one');
    http
      .expectOne(`${BASE}/pin`)
      .flush(
        {
          data: null,
          status: false,
          message: "Unknown market-data source 'mt5-unknown'.",
          responseCode: '-14',
        },
        { status: 404, statusText: 'Not Found' },
      );
    await settle();
    expect(cmp.action()?.kind).toBe('pin');
    expect(cmp.actionError()).toContain('Unknown market-data source');
  });

  it('lists live changes pushed by the engine and refetches on them', async () => {
    await setup([READ], state([sym({})]));
    pushes.next({
      name: 'liveFallbackChanged',
      payload: {
        kind: 'entered',
        symbol: 'EURUSD',
        sourceId: 'mt5-exness-mt5real9',
        previousSourceId: null,
        designatedInstanceId: 'LASC-DATA-1',
        primarySourceId: 'mt5-metaquotes-demo',
        isFallback: true,
        fallbackSinceUtc: '2026-12-14T18:11:00Z',
        reason: 'designated silent',
        divergencePips: 0.4,
        boundPips: 2,
        atUtc: '2026-12-14T18:11:00Z',
      },
    });
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="mdi-events"]')!.textContent).toContain(
      'entered fallback',
    );
    await settle(450);
    http.expectOne(`${BASE}/state`).flush(ok(state([sym({ mode: 'fallback', isFallback: true })])));
    http.expectOne(`${BASE}/overrides?limit=50`).flush(ok([]));
  });
});
