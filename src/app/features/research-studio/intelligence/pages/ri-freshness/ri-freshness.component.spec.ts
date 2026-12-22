import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { HubConnectionState } from '@microsoft/signalr';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { realtimeStub } from '../../../testing/realtime-stub';
import { RiActivityService } from '../../services/ri-activity.service';
import {
  RI_URL,
  ok,
  paged,
  refused,
  riExposure,
  riFreshness,
  riRegistration,
  settle,
  typeInto,
} from '../../testing/ri-fixtures';
import { RiFreshnessPageComponent, monthStartIso, stateGlyph } from './ri-freshness.component';

const FRESH = `${RI_URL}/freshness`;
const isFresh = (sym: string) => (r: { url: string; params: unknown; urlWithParams: string }) =>
  r.url.startsWith(FRESH) && r.urlWithParams.includes(`symbol=${sym}&`);

describe('ri-freshness helpers', () => {
  it('month starts and glyphs', () => {
    expect(monthStartIso('2024-02')).toBe('2024-02-01T00:00:00.000Z');
    expect(monthStartIso('2024-12', true)).toBe('2025-01-01T00:00:00.000Z');
    expect(monthStartIso('nope')).toBeNull();
    expect(stateGlyph('Spent')).toBe('S');
    expect(stateGlyph('DevelopmentUsed')).toBe('D');
    expect(stateGlyph('Untouched')).toBe('U');
  });
});

describe('RiFreshnessPageComponent (heatmap, drill, registrations, live)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiFreshnessPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let rt: ReturnType<typeof realtimeStub>;

  function setup(withActivity = false): void {
    rt = realtimeStub(HubConnectionState.Connected);
    TestBed.configureTestingModule({
      imports: [RiFreshnessPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('intel.read'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        rt.provider,
        ...(withActivity ? [RiActivityService] : []),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RiFreshnessPageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  /** Applies a fixed window Jan–Mar 2024 for one or more instruments. */
  async function show(symbols: string): Promise<TestRequest[]> {
    http.match((r) => r.url.startsWith(FRESH)); // the default first read
    await render(); // ngModel inside a form registers its control asynchronously
    typeInto(q('ri-freshness-symbols'), symbols);
    typeInto(q('ri-freshness-from'), '2024-01');
    typeInto(q('ri-freshness-to'), '2024-03');
    await render();
    q('ri-freshness-apply')!.click();
    await render();
    return http.match((r) => r.url.startsWith(FRESH));
  }

  afterEach(() => {
    try {
      http?.verify();
    } finally {
      fixture?.destroy();
      TestBed.resetTestingModule();
    }
  });

  it('reads one window per instrument and draws the heatmap with a non-colour cue', async () => {
    setup();
    const reqs = await show('eurusd, gbpusd');
    expect(reqs.length).toBe(2);
    expect(reqs[0].request.urlWithParams).toContain('symbol=EURUSD');
    expect(reqs[0].request.urlWithParams).toContain('from=2024-01-01T00%3A00%3A00.000Z');
    expect(reqs[0].request.urlWithParams).toContain('to=2024-04-01T00%3A00%3A00.000Z');
    expect(reqs[0].request.urlWithParams).not.toContain('family=');
    reqs[0].flush(ok(riFreshness()));
    reqs[1].flush(refused('no rights', '-403'), { status: 403, statusText: 'Forbidden' });
    await render();
    // Each instrument has its own state: GBPUSD failed, EURUSD is shown.
    expect(
      q('ri-freshness-summary-GBPUSD')!.querySelector('[data-testid="rs-panel-forbidden"]'),
    ).not.toBeNull();
    expect(q('ri-freshness-confirm-EURUSD')!.textContent).toContain('Refused');
    const key = 'EURUSD|H1|direction:intraday';
    const jan = q(`ri-freshness-cell-${key}-2024-01`)!;
    const feb = q(`ri-freshness-cell-${key}-2024-02`)!;
    const mar = q(`ri-freshness-cell-${key}-2024-03`)!;
    expect(jan.textContent!.trim()).toBe('D 50');
    expect(feb.textContent!.trim()).toBe('S 210');
    expect(mar.textContent!.trim()).toBe('U'); // no bucket = untouched, never guessed spent
    expect(feb.getAttribute('aria-label')).toContain('Spent');
    expect(feb.getAttribute('aria-label')).toContain('studio-holdout:88');
    expect(q('ri-freshness-spent')!.textContent).toContain('studio-holdout:88');
    // The strip leads with the answer for the window: confirmation per instrument read, spent months counted.
    expect(q('ri-freshness-kpi-confirm')!.textContent).toContain('0 of 1');
    // Month headers read short ("Jan", "’24"); the heatmap is a labelled, focusable region.
    const heat = q('ri-freshness-heatmap')!;
    expect(heat.getAttribute('role')).toBe('region');
    expect(heat.getAttribute('tabindex')).toBe('0');
    expect(heat.querySelector('thead')!.textContent).toContain('Jan');
    expect(heat.querySelectorAll('thead th')).toHaveLength(4);
  });

  it('a quiet refresh that fails keeps the window on screen and says it could not refresh', async () => {
    setup();
    const [req] = await show('EURUSD');
    req.flush(ok(riFreshness()));
    await render();
    (el.querySelector('app-refresh-button button') as HTMLButtonElement).click();
    await render();
    http
      .expectOne(isFresh('EURUSD'))
      .flush(refused('Engine busy.', '-500'), { status: 500, statusText: 'Error' });
    await render();
    expect(q('ri-freshness-cell-EURUSD|H1|direction:intraday-2024-01')).not.toBeNull();
    expect(q('ri-stale')!.textContent).toContain('Could not refresh');
  });

  it('arrow keys move the roving focus; a cell drills to its exposure rows', async () => {
    setup();
    const [req] = await show('EURUSD');
    req.flush(ok(riFreshness()));
    await render();
    const key = 'EURUSD|H1|direction:intraday';
    const jan = q(`ri-freshness-cell-${key}-2024-01`)!;
    expect(jan.getAttribute('tabindex')).toBe('0');
    jan.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await render();
    const feb = q(`ri-freshness-cell-${key}-2024-02`)!;
    expect(feb.getAttribute('tabindex')).toBe('0');
    expect(jan.getAttribute('tabindex')).toBe('-1');
    feb.click();
    await render();
    const drill = http.expectOne((r) => r.url.startsWith(`${RI_URL}/exposure/list`));
    const u = drill.request.urlWithParams;
    expect(u).toContain('symbol=EURUSD');
    expect(u).toContain('timeframe=H1');
    expect(u).toContain('family=direction%3Aintraday');
    expect(u).toContain('from=2024-02-01');
    expect(u).toContain('to=2024-03-01');
    expect(u).toContain('itemCountPerPage=50');
    drill.flush(
      ok(
        paged([
          riExposure(),
          riExposure({ id: 502, purpose: 'Confirmation', registered: false, registrationId: null }),
        ]),
      ),
    );
    await render();
    expect(q('ri-freshness-drill')).not.toBeNull();
    // The drilled cell's own facts: own + inherited = effective trials, who spent it and when (UTC).
    expect(q('ri-freshness-drill')!.textContent).toContain('Inherited');
    expect(q('ri-freshness-drill')!.textContent).toContain('studio-holdout:88');
    expect(q('ri-freshness-exp-502')!.textContent).toContain('Confirmation');
    expect(q('ri-freshness-exp-502')!.textContent).toContain('unregistered');
    expect(q('ri-freshness-exp-501')!.textContent).toContain('mandate #12');
  });

  it('a drilled registration is looked up with the rows declared against it', async () => {
    setup();
    const [req] = await show('EURUSD');
    req.flush(ok(riFreshness()));
    await render();
    q('ri-freshness-cell-EURUSD|H1|direction:intraday-2024-01')!.click();
    await render();
    http
      .expectOne((r) => r.url.startsWith(`${RI_URL}/exposure/list`))
      .flush(ok(paged([riExposure()])));
    await render();
    const regBtn = [...q('ri-freshness-exp-501')!.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('#9'),
    )!;
    regBtn.click();
    await render();
    http.expectOne(`${RI_URL}/registrations/9`).flush(ok(riRegistration()));
    await render();
    const rows = http.expectOne(
      (r) =>
        r.url.startsWith(`${RI_URL}/exposure/list`) && r.urlWithParams.includes('registrationId=9'),
    );
    rows.flush(ok(paged([], 0)));
    await render();
    expect(q('ri-freshness-reg-trials')!.textContent).toContain('8 planned');
    expect(q('ri-freshness-reg-trials')!.textContent).toContain('4 remaining');
  });

  it('a missing registration is "not found", not empty', async () => {
    setup();
    http.match((r) => r.url.startsWith(FRESH));
    await render();
    typeInto(q('ri-freshness-reg-id'), '404');
    await render();
    q('ri-freshness-reg-lookup')!.click();
    await render();
    http
      .expectOne(`${RI_URL}/registrations/404`)
      .flush(refused('Registration not found', '-14'), { status: 404, statusText: 'Not Found' });
    await render();
    expect(el.querySelector('[data-testid="rs-panel-notFound"]')).not.toBeNull();
  });

  it('refuses a reversed window before asking', async () => {
    setup();
    http.match((r) => r.url.startsWith(FRESH));
    await render();
    typeInto(q('ri-freshness-from'), '2024-05');
    typeInto(q('ri-freshness-to'), '2024-01');
    await render();
    q('ri-freshness-apply')!.click();
    await render();
    expect(q('ri-freshness-problem')!.textContent).toContain('before');
    http.expectNone((r) => r.url.startsWith(FRESH));
  });

  it('a freshness push for a shown instrument re-reads it and is announced politely', async () => {
    setup(true);
    const [req] = await show('EURUSD');
    req.flush(ok(riFreshness()));
    await render();
    rt.push('researchFreshnessChanged', {
      id: 'e1',
      tenantId: 1,
      source: 'outbox:9',
      changes: [
        {
          symbol: 'EURUSD',
          timeframe: 'H1',
          periodStart: '2024-03-01T00:00:00Z',
          family: 'direction:intraday',
          before: null,
          after: 'DevelopmentUsed',
          effectiveTrialCount: 4,
        },
        {
          symbol: 'USDJPY',
          timeframe: 'H1',
          periodStart: '2024-03-01T00:00:00Z',
          family: 'execution',
          before: null,
          after: 'DevelopmentUsed',
          effectiveTrialCount: 1,
        },
      ],
      totalChanges: 2,
      truncated: false,
      atUtc: '2026-12-16T09:00:00Z',
    });
    await render();
    const again = http.match(isFresh('EURUSD'));
    expect(again.length).toBe(1);
    again[0].flush(ok(riFreshness()));
    await render();
    expect(q('ri-freshness-live')!.textContent).toContain('1 bucket changed (EURUSD)');
    // A push for an instrument not shown does nothing.
    rt.push('researchFreshnessChanged', {
      id: 'e2',
      tenantId: 1,
      source: 'outbox:10',
      changes: [
        {
          symbol: 'USDJPY',
          timeframe: 'H1',
          periodStart: '2024-03-01T00:00:00Z',
          family: 'execution',
          before: null,
          after: 'Spent',
          effectiveTrialCount: 1,
        },
      ],
      totalChanges: 1,
      truncated: false,
      atUtc: '2026-12-16T09:01:00Z',
    });
    await render();
    http.expectNone((r) => r.url.startsWith(FRESH));
  });
});
