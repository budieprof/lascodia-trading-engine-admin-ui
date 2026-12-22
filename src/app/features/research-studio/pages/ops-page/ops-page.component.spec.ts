import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { OpsPageComponent } from './ops-page.component';

const OPS = 'http://test/api/v1/lascodia-trading-engine/research-studio/ops';
const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});
const settle = () => new Promise((r) => setTimeout(r, 0));

const STATE = {
  admissionsPaused: false,
  batchPaused: false,
  notebookAdmissionDisabled: false,
  disabledCapabilities: [] as string[],
  reason: null,
  changedBy: null,
  changedAtUtc: null,
  version: 4,
};
const OPERATIONS = {
  state: STATE,
  capabilities: [
    'authoring',
    'previews',
    'runs',
    'evaluation',
    'exports',
    'releases',
    'bindings',
    'notebooks',
  ],
  computeBudgetSlots: 8,
  reservedTrainingSlots: 2,
  runningPlatformTraining: 1,
  studioSlotLimitNow: 5,
  queuedRuns: 3,
  runningRuns: 2,
  oldestQueuedSeconds: 140,
  activeNotebooks: 1,
  activeQuarantines: 0,
};

describe('OpsPageComponent (W10 operator switches)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<OpsPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(permissions: string[], dashboardUrl?: string): void {
    TestBed.configureTestingModule({
      imports: [OpsPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        {
          provide: RUNTIME_CONFIG,
          useValue: { apiBaseUrl: 'http://test', researchStudioDashboardUrl: dashboardUrl },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(OpsPageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  async function typeWord(word: string): Promise<void> {
    const w = q('typed-confirm') as HTMLInputElement;
    w.value = word;
    w.dispatchEvent(new Event('input'));
    await render();
  }
  async function giveReason(text: string, word?: string): Promise<void> {
    const ta = q('rs-reason') as HTMLTextAreaElement;
    ta.value = text;
    ta.dispatchEvent(new Event('input'));
    await render();
    if (word) await typeWord(word);
    (q('rs-reason-confirm') as HTMLButtonElement).click();
    await render();
  }
  const dialogTitle = () =>
    (q('rs-reason-dialog')!.querySelector('h2') as HTMLElement).textContent!.trim();
  const confirmBtn = () => q('rs-reason-confirm') as HTMLButtonElement;

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
  });

  it('shows loading, then the state, capacity and queue', async () => {
    setup(['platform.research.manage', 'studio.manage']);
    expect(q('rs-panel-loading')).not.toBeNull();
    http.expectOne(OPS).flush(ok(OPERATIONS));
    await render();
    expect(q('rs-panel-loading')).toBeNull();
    expect(q('rs-ops-state')).not.toBeNull();
    expect(q('rs-ops-queued')!.textContent).toContain('3');
    expect(q('rs-ops-grafana')).toBeNull();
  });

  it('an error and a permission refusal are their own states, never empty', async () => {
    setup(['platform.research.manage']);
    http.expectOne(OPS).flush({ status: false, data: null, message: 'boom', responseCode: '-500' });
    await render();
    expect(q('rs-panel-error')!.textContent).toContain('boom');
    expect(q('rs-panel-empty')).toBeNull();
    fixture?.destroy();
    TestBed.resetTestingModule();
    setup(['platform.research.manage']);
    http
      .expectOne(OPS)
      .flush(
        { status: false, data: null, message: 'no', responseCode: '-403' },
        { status: 403, statusText: 'Forbidden' },
      );
    await render();
    expect(q('rs-panel-forbidden')).not.toBeNull();
  });

  it('the kill switch names the action, is danger-toned and needs the typed PAUSE before it sends the edit token', async () => {
    setup(['platform.research.manage']);
    http.expectOne(OPS).flush(ok(OPERATIONS));
    await render();
    q('rs-ops-toggle-admissions')!.click();
    await render();
    expect(q('rs-reason')).not.toBeNull();
    expect(dialogTitle()).toBe('Pause run admissions for every organisation?');
    expect(confirmBtn().textContent!.trim()).toBe('Pause admissions');
    expect(confirmBtn().classList.contains('btn-danger')).toBe(true);
    // Focus starts on the safe button; no validation error before anything is typed.
    const cancel = [...q('rs-reason-dialog')!.querySelectorAll('button')].find(
      (b) => b.textContent!.trim() === 'Cancel',
    )!;
    expect(cancel.hasAttribute('data-autofocus')).toBe(true);
    expect(q('rs-reason-dialog')!.querySelector('.problem')).toBeNull();
    const ta = q('rs-reason') as HTMLTextAreaElement;
    ta.value = 'Database maintenance window';
    ta.dispatchEvent(new Event('input'));
    await render();
    expect(confirmBtn().disabled).toBe(true);
    await typeWord('PAUSE');
    expect(confirmBtn().disabled).toBe(false);
    confirmBtn().click();
    await render();
    const put = http.expectOne(`${OPS}/admissions`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toMatchObject({
      admissionsPaused: true,
      batchPaused: false,
      expectedVersion: 4,
      reason: 'Database maintenance window',
    });
    put.flush(ok({ ...STATE, admissionsPaused: true, version: 5 }));
    await render();
    http
      .match(OPS)
      .forEach((r) =>
        r.flush(ok({ ...OPERATIONS, state: { ...STATE, admissionsPaused: true, version: 5 } })),
      );
  });

  it('a capability toggle sends that capability, disabled, with the version', async () => {
    setup(['platform.research.manage']);
    http.expectOne(OPS).flush(ok(OPERATIONS));
    await render();
    q('rs-ops-cap-toggle-exports')!.click();
    await render();
    await giveReason('Incompatible export release');
    const put = http.expectOne(`${OPS}/capabilities`);
    expect(put.request.body).toMatchObject({
      capability: 'exports',
      disabled: true,
      expectedVersion: 4,
    });
    put.flush(ok({ ...STATE, disabledCapabilities: ['exports'], version: 5 }));
    await render();
    http.match(OPS).forEach((r) => r.flush(ok(OPERATIONS)));
  });

  it('revoking notebooks needs the acknowledgement before the confirm enables', async () => {
    setup(['platform.research.manage']);
    http.expectOne(OPS).flush(ok(OPERATIONS));
    await render();
    q('rs-ops-nb-revoke')!.click();
    await render();
    const ta = q('rs-reason') as HTMLTextAreaElement;
    ta.value = 'Kernel escape suspected';
    ta.dispatchEvent(new Event('input'));
    await render();
    expect((q('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(true);
    const ack = q('rs-ops-revoke-ack') as HTMLInputElement;
    ack.click();
    await render();
    // The acknowledgement alone is not enough: revoking every notebook also takes the typed REVOKE.
    expect((q('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(true);
    await typeWord('REVOKE');
    expect((q('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(false);
    (q('rs-reason-confirm') as HTMLButtonElement).click();
    await render();
    const put = http.expectOne(`${OPS}/notebooks`);
    expect(put.request.body).toMatchObject({
      admissionDisabled: true,
      revokeActive: true,
      expectedVersion: 4,
    });
    put.flush(
      ok({
        state: { ...STATE, notebookAdmissionDisabled: true, version: 5 },
        sessionsStopped: 2,
        tokensRevoked: 2,
        affectedTenants: [1],
      }),
    );
    await render();
    http.match(OPS).forEach((r) => r.flush(ok(OPERATIONS)));
    await render();
    expect(q('rs-ops-nb-result')!.textContent).toContain('2');
  });

  it('snapshot quarantine needs studio.manage; with it the POST carries snapshot, cause and reason', async () => {
    setup(['platform.research.manage']);
    http.expectOne(OPS).flush(ok(OPERATIONS));
    await render();
    expect(q('rs-ops-q-open')).toBeNull();
    fixture?.destroy();
    TestBed.resetTestingModule();
    setup(['platform.research.manage', 'studio.manage']);
    http.expectOne(OPS).flush(ok(OPERATIONS));
    await render();
    const snap = q('rs-ops-q-snapshot') as HTMLInputElement;
    snap.value = '12';
    snap.dispatchEvent(new Event('input'));
    await render();
    q('rs-ops-q-open')!.click();
    await render();
    await giveReason('Feed outage corrupted candles');
    const post = http.expectOne(`${OPS}/quarantines`);
    expect(post.request.body).toEqual({
      snapshotId: 12,
      cause: 'badData',
      reason: 'Feed outage corrupted candles',
    });
    post.flush(
      ok({
        quarantineId: 4,
        snapshotId: 12,
        contentHash: 'abc',
        symbol: 'EURUSD',
        timeframe: 'H1',
        cause: 'BadData',
        reason: 'x',
        affected: {
          runIds: [41],
          trialIds: [501],
          releaseIds: [],
          activeBindingRevisionIds: [],
          spentHoldoutIds: [],
          studyIds: [7],
        },
        quarantineRowIds: [4, 5],
      }),
    );
    await render();
    http.match(OPS).forEach((r) => r.flush(ok(OPERATIONS)));
    await render();
    expect(q('rs-ops-q-result')!.textContent).toContain('41');
    const study = q('rs-ops-q-result')!.querySelector('a[href="/research-studio/7"]');
    expect(study?.textContent).toContain('Study #7');
    expect(q('rs-ops-q-bindings')).toBeNull();
  });

  it('reopening is primary and takes the reason only; the capability dialog names the capability', async () => {
    setup(['platform.research.manage']);
    http
      .expectOne(OPS)
      .flush(ok({ ...OPERATIONS, state: { ...STATE, admissionsPaused: true } }));
    await render();
    expect(q('rs-ops-headline')!.textContent).toContain('Admissions paused');
    q('rs-ops-toggle-admissions')!.click();
    await render();
    expect(dialogTitle()).toBe('Reopen run admissions for every organisation?');
    expect(confirmBtn().classList.contains('btn-primary')).toBe(true);
    expect(q('typed-confirm')).toBeNull();
    await giveReason('Maintenance finished');
    const put = http.expectOne(`${OPS}/admissions`);
    expect(put.request.body).toMatchObject({ admissionsPaused: false, batchPaused: false });
    put.flush(ok(STATE));
    await render();
    http.match(OPS).forEach((r) => r.flush(ok(OPERATIONS)));
    await render();
    q('rs-ops-cap-toggle-runs')!.click();
    await render();
    expect(dialogTitle()).toBe('Disable Runs for every organisation?');
    expect(confirmBtn().textContent!.trim()).toBe('Disable Runs');
  });

  it('shows the four slot figures separately and one as-of; a failed refresh keeps the state with a stale bar', async () => {
    setup(['platform.research.manage']);
    http.expectOne(OPS).flush(ok(OPERATIONS));
    await render();
    const cap = q('rs-ops-capacity')!.textContent!;
    expect(cap).toContain('Compute slots (shared)');
    expect(cap).toContain('Reserved for training');
    expect(cap).toContain('Platform training now');
    expect(cap).toContain('Studio may hold now');
    expect(el.textContent).toContain('polling every 20 s');
    expect(el.textContent).toMatch(/as of \d+ \w+ \d{4}, \d\d:\d\d UTC/);
    fixture.componentInstance.load(true);
    http.expectOne(OPS).flush({ status: false, data: null, message: 'engine busy', responseCode: '-500' });
    await render();
    expect(q('rs-ops-stale')!.textContent).toContain('engine busy');
    expect(q('rs-ops-state')).not.toBeNull();
    expect(q('rs-panel-error')).toBeNull();
  });

  it('without platform.research.manage the switches are not offered', async () => {
    setup([]);
    http.expectOne(OPS).flush(ok(OPERATIONS));
    await render();
    expect(q('rs-ops-toggle-admissions')).toBeNull();
    expect(el.textContent).toContain('platform.research.manage');
  });

  it('links the Grafana dashboard only when the console config names it', async () => {
    setup(['platform.research.manage'], 'https://grafana.example/d/lascodia-research-studio');
    http.expectOne(OPS).flush(ok(OPERATIONS));
    await render();
    const a = q('rs-ops-grafana') as HTMLAnchorElement;
    expect(a.href).toBe('https://grafana.example/d/lascodia-research-studio');
    expect(a.rel).toContain('noopener');
    expect(a.target).toBe('_blank');
  });
});
