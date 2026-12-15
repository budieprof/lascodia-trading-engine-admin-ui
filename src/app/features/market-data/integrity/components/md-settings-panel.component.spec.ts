import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { EMPTY } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { RealtimeService } from '@core/realtime/realtime.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { MdSettingsPanelComponent } from './md-settings-panel.component';
import type { IntegritySetting, MarketDataIntegritySettings } from '../md-integrity.types';

const URL = 'http://test/api/v1/lascodia-trading-engine/admin/md/live-price-fallback/settings';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = () => new Promise((r) => setTimeout(r, 0));
const F = 'MarketData:LivePriceFallback:';
const READ = 'platform.marketdata.integrity.read';
const MANAGE = 'platform.marketdata.integrity.manage';

const s = (
  key: string,
  effective: string,
  over: Partial<IntegritySetting> = {},
): IntegritySetting => ({
  key,
  group: 'fallback',
  type: 'int',
  value: null,
  effective,
  layer: 'default',
  default: effective,
  min: 1,
  max: 1800,
  description: `${key} description`,
  ...over,
});

const SETTINGS: MarketDataIntegritySettings = {
  settings: [
    s(`${F}Enabled`, 'true', { type: 'bool', min: null, max: null }),
    s(`${F}EnterAfterSeconds`, '20', { min: 5, max: 300 }),
    s(`${F}ExitAfterSeconds`, '30', { value: '30', layer: 'platform', min: 5, max: 1800 }),
    s(`${F}ExitMaxGapSeconds`, '10', { min: 1, max: 60 }),
    s(`${F}SecondaryMaxAgeSeconds`, '5', { min: 1, max: 30 }),
    s('MarketData:Reconciliation:IntervalMinutes', '15', {
      group: 'reconciliation',
      min: 5,
      max: 1440,
    }),
    s('MarketData:Reconciliation:MaxWindowMinutes', '60', {
      group: 'reconciliation',
      min: 5,
      max: 1440,
    }),
  ],
  symbolOverrides: [{ symbol: 'XAUUSD', enabled: null, maxDivergencePips: 25 }],
  rules: ['ExitMaxGapSeconds < ExitAfterSeconds'],
};

describe('MdSettingsPanelComponent', () => {
  let fixture: ComponentFixture<MdSettingsPanelComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function setup(...permissions: string[]): Promise<void> {
    await resolveJitResources();
    TestBed.configureTestingModule({
      imports: [MdSettingsPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        { provide: RealtimeService, useValue: { on: () => EMPTY } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MdSettingsPanelComponent);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http.expectOne(URL).flush(ok(SETTINGS));
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('shows every key with effective, stored layer, default and range — read-only without manage', async () => {
    await setup(READ);
    const fallback = el.querySelector('[data-testid="mdi-set-fallback"]')!;
    expect(fallback.textContent).toContain('EnterAfterSeconds');
    expect(fallback.textContent).toContain('5 – 300');
    expect(fallback.textContent).toContain('platform');
    expect(el.querySelector('[data-testid="mdi-set-reconciliation"]')!.textContent).toContain(
      'IntervalMinutes',
    );
    expect(el.querySelector('[data-testid="mdi-set-symbols"]')!.textContent).toContain('XAUUSD');
    expect(el.querySelectorAll('input, select').length).toBe(0);
    expect(el.querySelector('[data-testid="mdi-set-save"]')).toBeNull();
    expect(el.textContent).toContain('Read-only');
  });

  it('checks the cross-field rules before sending', async () => {
    await setup(READ, MANAGE);
    const cmp = fixture.componentInstance;
    cmp.setDraft(SETTINGS.settings[2], '8'); // ExitAfterSeconds below ExitMaxGapSeconds (10)
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="mdi-set-problems"]')!.textContent).toContain(
      'ExitMaxGapSeconds must be shorter than ExitAfterSeconds',
    );
    expect(el.querySelector<HTMLButtonElement>('[data-testid="mdi-set-save"]')!.disabled).toBe(
      true,
    );
    cmp.setDraft(SETTINGS.settings[1], '4');
    fixture.detectChanges();
    expect(el.textContent).toContain('EnterAfterSeconds must be between 5 and 300.');
  });

  it('saves only what changed, with the reason, and shows each key’s outcome', async () => {
    await setup(READ, MANAGE);
    const cmp = fixture.componentInstance;
    cmp.setDraft(SETTINGS.settings[1], '25');
    cmp.setDraft(SETTINGS.settings[0], 'true'); // unchanged
    cmp.patchOv(0, { enabled: 'off' });
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="mdi-set-count"]')!.textContent).toContain('2 change(s)');
    el.querySelector<HTMLButtonElement>('[data-testid="mdi-set-save"]')!.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="mdi-set-review"]')!.textContent).toContain(
      'EnterAfterSeconds',
    );
    http.expectNone(URL);
    cmp.save('slower entry after review');
    const req = http.expectOne((r) => r.url === URL && r.method === 'PUT');
    expect(req.request.body).toEqual({
      reason: 'slower entry after review',
      changes: [{ key: `${F}EnterAfterSeconds`, value: '25' }],
      symbolOverrides: [{ symbol: 'XAUUSD', enabled: false }],
    });
    req.flush(
      ok([
        {
          key: `${F}EnterAfterSeconds`,
          value: '25',
          applied: true,
          outcome: 'Applied',
          message: 'ok',
        },
        {
          key: `${F}Symbol:XAUUSD:Enabled`,
          value: 'false',
          applied: true,
          outcome: 'QueuedForCoolingOff',
          message: 'queued until 2026-12-15',
        },
      ]),
    );
    await settle();
    http.expectOne((r) => r.url === URL && r.method === 'GET').flush(ok(SETTINGS));
    await settle();
    fixture.detectChanges();
    const out = el.querySelector('[data-testid="mdi-set-outcomes"]')!;
    expect(out.textContent).toContain('Applied');
    expect(out.textContent).toContain('Queued for cooling-off');
    expect(cmp.reviewing()).toBe(false);
  });

  it('shows the engine refusal in the dialog, and a partial save key by key', async () => {
    await setup(READ, MANAGE);
    const cmp = fixture.componentInstance;
    cmp.setDraft(SETTINGS.settings[1], '25');
    cmp.review();
    cmp.save('first attempt here');
    http
      .expectOne((r) => r.method === 'PUT')
      .flush(
        {
          data: null,
          status: false,
          message: 'DivergenceCapPips must be at least DivergenceFloorPips.',
          responseCode: '-11',
        },
        { status: 400, statusText: 'Bad Request' },
      );
    await settle();
    expect(cmp.reviewing()).toBe(true);
    expect(cmp.saveError()).toContain('DivergenceCapPips');

    cmp.save('second attempt here');
    http
      .expectOne((r) => r.method === 'PUT')
      .flush(
        {
          data: [
            {
              key: `${F}EnterAfterSeconds`,
              value: '25',
              applied: false,
              outcome: null,
              message: 'refused',
            },
          ],
          status: false,
          message: 'Some settings were not applied; see each key’s message.',
          responseCode: '-11',
        },
        { status: 400, statusText: 'Bad Request' },
      );
    await settle();
    expect(cmp.reviewing()).toBe(false);
    expect(cmp.outcomes()![0].message).toBe('refused');
    http.expectOne((r) => r.method === 'GET').flush(ok(SETTINGS));
  });

  describe('risk-sensitive guard keys', () => {
    const GUARDED: MarketDataIntegritySettings = {
      ...SETTINGS,
      settings: [
        ...SETTINGS.settings,
        s(`${F}DivergenceFloorPips`, '2', { type: 'decimal', min: 0.1, max: 25 }),
        s(`${F}DivergenceCapPips`, '10', {
          type: 'decimal',
          value: '10',
          layer: 'platform',
          min: 0.1,
          max: 25,
          riskSensitive: true,
          tightness: 'LowerIsTighter',
        }),
      ],
    };
    const CAP = GUARDED.settings[GUARDED.settings.length - 1];

    async function load(...permissions: string[]): Promise<MdSettingsPanelComponent> {
      await resolveJitResources();
      TestBed.configureTestingModule({
        imports: [MdSettingsPanelComponent],
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          provideAuthWithPermissions(...permissions),
          { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
          { provide: RealtimeService, useValue: { on: () => EMPTY } },
        ],
      });
      http = TestBed.inject(HttpTestingController);
      fixture = TestBed.createComponent(MdSettingsPanelComponent);
      el = fixture.nativeElement as HTMLElement;
      fixture.detectChanges();
      http.expectOne(URL).flush(ok(GUARDED));
      await settle();
      fixture.detectChanges();
      return fixture.componentInstance;
    }

    it('marks guard keys and refuses to send a loosening without risk.loosen', async () => {
      const cmp = await load(READ, MANAGE);
      expect(el.querySelectorAll('[data-testid="mdi-risk-guard"]').length).toBe(1);
      cmp.setDraft(CAP, '12');
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="mdi-loosens"]')).not.toBeNull();
      expect(el.querySelector('[data-testid="mdi-set-problems"]')!.textContent).toContain(
        'needs risk.loosen, which you do not hold',
      );
      expect(el.querySelector<HTMLButtonElement>('[data-testid="mdi-set-save"]')!.disabled).toBe(
        true,
      );
      // Tightening needs nothing more.
      cmp.setDraft(CAP, '8');
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="mdi-loosens"]')).toBeNull();
      expect(el.querySelector<HTMLButtonElement>('[data-testid="mdi-set-save"]')!.disabled).toBe(
        false,
      );
    });

    it('warns in the review, sends loosening last and break-glass only when chosen', async () => {
      const cmp = await load(READ, MANAGE, 'risk.loosen');
      cmp.setDraft(CAP, '12');
      cmp.setDraft(SETTINGS.settings[1], '25');
      cmp.review();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="mdi-set-loosening"]')!.textContent).toContain(
        'DivergenceCapPips',
      );
      cmp.immediate.set(true);
      cmp.save('wider bound during the outage');
      const req = http.expectOne((r) => r.method === 'PUT');
      expect(req.request.body).toEqual({
        reason: 'wider bound during the outage',
        immediate: true,
        changes: [
          { key: `${F}EnterAfterSeconds`, value: '25' },
          { key: `${F}DivergenceCapPips`, value: '12' },
        ],
        symbolOverrides: [],
      });
      req.flush(ok([]));
      await settle();
      http.expectOne((r) => r.method === 'GET').flush(ok(GUARDED));
    });

    it('shows the engine’s risk-loosening refusal in its own words and reloads', async () => {
      const cmp = await load(READ, MANAGE, 'risk.loosen');
      cmp.setDraft(CAP, '12');
      cmp.review();
      cmp.save('wider bound during the outage');
      http
        .expectOne((r) => r.method === 'PUT')
        .flush(
          {
            data: null,
            status: false,
            message:
              "Permission 'risk.loosen' is required to loosen 'MarketData:LivePriceFallback:DivergenceCapPips'.",
            responseCode: '-403',
          },
          { status: 403, statusText: 'Forbidden' },
        );
      await settle();
      fixture.detectChanges();
      expect(cmp.reviewing()).toBe(false);
      const note = el.querySelector('[data-testid="mdi-set-interrupted"]')!;
      expect(note.getAttribute('role')).toBe('alert');
      expect(note.textContent).toContain('Refused by the risk-loosening rule.');
      expect(note.textContent).toContain("Permission 'risk.loosen' is required");
      expect(note.textContent).toContain('the changes before it were applied');
      http.expectOne((r) => r.method === 'GET').flush(ok(GUARDED));
    });

    it('reports a change parked for a second person as sent for approval, not failed', async () => {
      const cmp = await load(READ, MANAGE, 'risk.loosen');
      cmp.setDraft(CAP, '12');
      cmp.review();
      cmp.save('wider bound during the outage');
      http
        .expectOne((r) => r.method === 'PUT')
        .flush(
          {
            data: { approvalId: 31, expiresAtUtc: '2026-12-16T10:00:00Z' },
            status: false,
            message: 'Waiting for a second approver.',
            responseCode: '-202-approval',
          },
          { status: 202, statusText: 'Accepted' },
        );
      await settle();
      fixture.detectChanges();
      const note = el.querySelector('[data-testid="mdi-set-interrupted"]')!;
      expect(note.getAttribute('role')).toBe('status');
      expect(note.textContent).toContain('Sent for approval.');
      expect(cmp.saveError()).toBeNull();
      http.expectOne((r) => r.method === 'GET').flush(ok(GUARDED));
    });

    it('keeps a per-symbol bound within the cap', async () => {
      const cmp = await load(READ, MANAGE, 'risk.loosen');
      cmp.patchOv(0, { maxDivergence: '12' }); // XAUUSD; cap 10
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="mdi-set-problems"]')!.textContent).toContain(
        '0.1 to 10 pips',
      );
    });
  });
});
