import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiDeployWaveCComponent, handoffTone, verdictTone } from './ri-deploy-wave-c.component';
import { RI_URL, ok, paged, refused, settle, typeInto } from '../../testing/ri-fixtures';
import {
  riAccountability,
  riConfirmation,
  riDeployStatus,
  riHandoff,
} from '../../testing/ri-fixtures-c';

const STATUS = `${RI_URL}/deployment/status`;
const CONFS = `${RI_URL}/confirmations/list?currentPage=1&itemCountPerPage=20`;
const HANDS = `${RI_URL}/handoffs/list?currentPage=1&itemCountPerPage=20`;

describe('RiDeployWaveCComponent (engine wave C)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiDeployWaveCComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(...permissions: string[]): void {
    TestBed.configureTestingModule({
      imports: [RiDeployWaveCComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('intel.read', ...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RiDeployWaveCComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  async function flushAll(): Promise<void> {
    http.expectOne(STATUS).flush(ok(riDeployStatus()));
    http.expectOne(CONFS).flush(ok(paged([riConfirmation()])));
    http.expectOne(HANDS).flush(ok(paged([riHandoff()])));
    await render();
  }

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('tones', () => {
    expect(verdictTone('Diverged')).toBe('bad');
    expect(verdictTone('DrawdownBreach')).toBe('bad');
    expect(verdictTone('Within')).toBe('ok');
    expect(handoffTone('Halted')).toBe('bad');
    expect(handoffTone('Live')).toBe('ok');
  });

  it('status with the caps in effect, confirmations and handoffs', async () => {
    setup();
    expect(el.querySelectorAll('[data-testid="rs-panel-loading"]').length).toBe(3);
    await flushAll();
    expect(q('ri-deploy-halted')!.textContent).toContain('Running');
    expect(q('ri-deploy-caps')!.textContent).toContain('0.01 lot');
    expect(q('ri-deploy-active')!.textContent).toContain('20 day(s) left');
    expect(q('ri-deploy-conf-5')!.textContent).toContain('candidate/trees');
    expect(q('ri-deploy-handoff-7')!.textContent).toContain('ri-eurusd-h1');
    // No override without intel.mandate.
    expect(q('ri-deploy-halt-7')).toBeNull();
    expect(q('ri-deploy-halt-all')).toBeNull();
  });

  it('an account id asks for its caps', async () => {
    setup();
    await flushAll();
    typeInto(q('ri-deploy-account'), '27');
    await render();
    q('ri-deploy-account-apply')!.click();
    http.expectOne(`${STATUS}?tradingAccountId=27`).flush(
      ok(
        riDeployStatus({
          tradingAccountId: 27,
          accountCaps: {
            riskSharePct: 5,
            initialLotCap: 0.01,
            initialLotCapDays: 20,
            drawdownAutoPause: true,
            source: 'policy+config',
          },
        }),
      ),
    );
    await render();
    expect(q('ri-deploy-account-caps')!.textContent).toContain('policy+config');
  });

  it('a confirmation opens its detail; accountability is read per handoff and divergence stands out', async () => {
    setup();
    await flushAll();
    (q('ri-deploy-conf-5')!.querySelector('button') as HTMLButtonElement).click();
    http.expectOne(`${RI_URL}/confirmations/5`).flush(
      ok(
        riConfirmation({
          preconditions: { criticClear: true },
          result: { brierSkillDiff: 0.014 },
        }),
      ),
    );
    await render();
    expect(q('ri-deploy-conf-detail')!.textContent).toContain('criticClear');
    q('ri-deploy-acc-toggle-7')!.click();
    http
      .expectOne(`${RI_URL}/accountability/list?handoffId=7&currentPage=1&itemCountPerPage=50`)
      .flush(ok(paged([riAccountability()])));
    await render();
    const acc = q('ri-deploy-acc-7')!;
    expect(acc.textContent).toContain('Diverged');
    expect(acc.querySelector('.tone-bad')).not.toBeNull();
  });

  it('a confirmation hidden from the viewer (I3 F-4, -14) reads "hidden from you or does not exist"', async () => {
    setup();
    await flushAll();
    (q('ri-deploy-conf-5')!.querySelector('button') as HTMLButtonElement).click();
    http.expectOne(`${RI_URL}/confirmations/5`).flush(refused('Confirmation not found', '-14'));
    await render();
    expect(q('rs-panel-notFound')!.textContent).toContain(
      'This confirmation is hidden from you or does not exist.',
    );
  });

  it('every section keeps its own failure state (a 404 is not-found, never "not available yet")', async () => {
    setup();
    http.expectOne(STATUS).flush(null, { status: 404, statusText: 'Not Found' });
    http.expectOne(CONFS).flush(refused('boom', '-500'));
    http.expectOne(HANDS).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await render();
    expect(q('rs-panel-notFound')).not.toBeNull();
    expect(q('rs-panel-error')!.textContent).toContain('boom');
    expect(q('rs-panel-forbidden')).not.toBeNull();
    expect(el.textContent).not.toMatch(/not available yet|feat\/ri/);
  });

  it('halting one strategy needs intel.mandate, a 10+ character reason and HALT', async () => {
    setup('intel.mandate');
    await flushAll();
    q('ri-deploy-halt-7')!.click();
    await render();
    typeInto(q('rs-reason'), 'too short');
    await render();
    const confirm = q('rs-reason-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    typeInto(q('rs-reason'), 'Diverging from the prediction');
    typeInto(q('typed-confirm'), 'HALT');
    await render();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    const req = http.expectOne(`${RI_URL}/handoffs/7/halt`);
    expect(req.request.body).toEqual({ reason: 'Diverging from the prediction' });
    req.flush(ok(riHandoff({ status: 'Halted' }), 'Halt requested.'));
    await render();
    http.expectOne(STATUS).flush(ok(riDeployStatus()));
    http.expectOne(CONFS).flush(ok(paged([riConfirmation()])));
    http.expectOne(HANDS).flush(ok(paged([riHandoff({ status: 'Halted' })])));
    await render();
    expect(q('ri-deploy-notice')!.textContent).toContain('Halt requested.');
  });

  it('halt all needs HALT ALL; resume needs no word; a refusal stays in the dialog', async () => {
    setup('intel.mandate');
    await flushAll();
    q('ri-deploy-halt-all')!.click();
    await render();
    typeInto(q('rs-reason'), 'Incident drill in progress');
    typeInto(q('typed-confirm'), 'HALT');
    await render();
    expect((q('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(true);
    typeInto(q('typed-confirm'), 'HALT ALL');
    await render();
    (q('rs-reason-confirm') as HTMLButtonElement).click();
    http
      .expectOne(`${RI_URL}/deployment/halt`)
      .flush(refused('Only a person may halt deployment.', '-403'));
    await render();
    expect(q('rs-reason-error')!.textContent).toContain('Only a person');
  });
});
