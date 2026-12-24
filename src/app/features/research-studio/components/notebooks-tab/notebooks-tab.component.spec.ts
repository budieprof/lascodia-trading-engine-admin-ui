import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { NotebooksTabComponent } from './notebooks-tab.component';

const RS = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const refused = (responseCode: string, message: string) => ({
  data: null,
  status: false,
  message,
  responseCode,
});
const settle = () => new Promise((r) => setTimeout(r, 0));

const MANIFEST = {
  id: 3,
  sessionId: 11,
  studyId: 7,
  kind: 'final',
  sequence: 2,
  imageRef: 'ghcr.io/lascodia/kernel@sha256:aaa',
  imageDigest: 'sha256:aaa',
  pythonVersion: '3.12.4',
  packages: [{ name: 'numpy', version: '2.1.0' }],
  packagesSha256: 'p'.repeat(64),
  executedCells: [
    {
      seq: 1,
      notebook: 'a.ipynb',
      cellId: 'c1',
      executionCount: 1,
      codeSha256: 'c'.repeat(64),
      atUtc: null,
      ok: true,
    },
  ],
  inputs: [
    {
      method: 'GET',
      path: '/research-studio/studies/7',
      status: 200,
      bodySha256: null,
      atUtc: null,
    },
  ],
  scriptSha256: 's'.repeat(64),
  scriptKept: true,
  manifestSha256: 'm'.repeat(64),
  sizeBytes: 2048,
  capturedAtUtc: '2026-12-15T10:00:00Z',
  imageMatchesPin: true,
};
const QUOTA = {
  activeSessions: 1,
  maxSessions: 2,
  maxActiveSessions: 2,
  sessions: [],
  full: false,
  fullReason: null,
  cpuMinutesThisMonth: 30,
  cpuMinutesPerMonth: 600,
  storageBytes: 1024,
  storageLimitBytes: 1024 * 1024,
  notebooksAllowedByPolicy: true,
  computedAtUtc: '2026-12-23T08:30:00Z',
};
const SESSION = {
  id: 11,
  researchStudyId: 7,
  status: 'Running',
  requestedBy: 'e2e',
  image: 'kernel',
  cpuLimit: 1,
  memoryMb: 1024,
  requestedAtUtc: '2026-12-15T09:00:00Z',
  expiresAtUtc: '2026-12-15T11:00:00Z',
  startedAtUtc: '2026-12-15T09:01:00Z',
  endedAtUtc: null,
  stopReason: null,
  url: null,
};

describe('NotebooksTabComponent (W9)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<NotebooksTabComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(...permissions: string[]): void {
    TestBed.configureTestingModule({
      imports: [NotebooksTabComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NotebooksTabComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('readOnly', false);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const contract = () =>
    http.expectOne(`${RS}/custom-trainers/contract`).flush(refused('-14', 'not here'));

  afterEach(() => http?.verify());

  it('shows loading, then quota meters, the study’s sessions and the selected session’s manifests', async () => {
    setup('studio.read', 'studio.notebook', 'studio.import');
    expect(q('rs-nb-quota')!.querySelector('[data-testid="rs-panel-loading"]')).not.toBeNull();
    http.expectOne(`${RS}/notebooks/quota`).flush(ok(QUOTA));
    http
      .expectOne(`${RS}/notebooks`)
      .flush(ok([SESSION, { ...SESSION, id: 12, researchStudyId: 99 }]));
    http.expectOne(`${RS}/studies/7/model-imports`).flush(ok([]));
    contract();
    await render();
    http.expectOne(`${RS}/notebooks/11/manifests`).flush(ok([MANIFEST]));
    await render();
    expect(q('rs-nb-meter-sessions')!.textContent).toContain('1');
    expect(q('rs-nb-session-11')).not.toBeNull();
    expect(q('rs-nb-session-12')).toBeNull();
    expect(q('rs-manifest-2')).not.toBeNull();
    expect(q('rs-nb-imports')!.querySelector('[data-testid="rs-panel-empty"]')).not.toBeNull();
  });

  it('failures are their own states: quota error, sessions forbidden, imports not found', async () => {
    setup('studio.read', 'studio.notebook', 'studio.import');
    http.expectOne(`${RS}/notebooks/quota`).flush(refused('-500', 'quota store down'));
    http
      .expectOne(`${RS}/notebooks`)
      .flush(refused('-403', 'no'), { status: 403, statusText: 'Forbidden' });
    http.expectOne(`${RS}/studies/7/model-imports`).flush(refused('-14', 'Study not found'));
    contract();
    await render();
    expect(
      q('rs-nb-quota')!.querySelector('[data-testid="rs-panel-error"]')!.textContent,
    ).toContain('quota store down');
    expect(q('rs-nb-sessions')!.querySelector('[data-testid="rs-panel-forbidden"]')).not.toBeNull();
    expect(q('rs-nb-imports')!.querySelector('[data-testid="rs-panel-notFound"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="rs-panel-empty"]')).toBeNull();
  });

  it('without studio.notebook only imports are read, and without studio.import the import form is read-only', async () => {
    setup('studio.read');
    http.expectNone(`${RS}/notebooks/quota`);
    http.expectOne(`${RS}/studies/7/model-imports`).flush(ok([]));
    contract();
    await render();
    expect(q('rs-nb-quota')).toBeNull();
    const submit = q('rs-mi-submit') as HTMLButtonElement | null;
    expect(submit === null || submit.disabled).toBe(true);
  });

  it('a session row says when it started and expires (UTC), its CPU and memory, and opens the gateway', async () => {
    setup('studio.read', 'studio.notebook');
    http.expectOne(`${RS}/notebooks/quota`).flush(ok(QUOTA));
    http.expectOne(`${RS}/notebooks`).flush(ok([{ ...SESSION, url: 'https://nb.example/s/11' }]));
    http.expectOne(`${RS}/studies/7/model-imports`).flush(ok([]));
    contract();
    await render();
    http.expectOne(`${RS}/notebooks/11/manifests`).flush(ok([]));
    await render();
    const row = q('rs-nb-session-11')!;
    expect(row.textContent).toContain('15 Dec 2026, 09:01 UTC');
    expect(row.textContent).toContain('15 Dec 2026, 11:00 UTC');
    expect(row.textContent).toContain('1024');
    const open = q('rs-nb-open-11') as HTMLAnchorElement;
    expect(open.getAttribute('href')).toBe('https://nb.example/s/11');
    expect(open.getAttribute('rel')).toContain('noopener');
    // The quota strip carries its denominators and one as-of.
    expect(q('rs-nb-meter-cpu')!.textContent).toContain('30 of 600');
    expect(q('rs-nb-quota')!.textContent).toContain('as of');
    // The engine's measurement time, not this console's clock.
    expect(q('rs-nb-quota')!.textContent).toContain('23 Dec 2026, 08:30 UTC');
  });

  it('an import names the revision NUMBER it is bound to, linked to History', async () => {
    setup('studio.read');
    fixture.componentRef.setInput('study', {
      id: 7,
      revisions: [{ id: 902, revisionNumber: 2 }],
    } as never);
    http.expectOne(`${RS}/studies/7/model-imports`).flush(
      ok([
        {
          id: 5,
          status: 'Verified',
          rejectReason: null,
          format: 'onnx',
          revisionId: 902,
          featureSet: 'core',
          featureNames: ['momentum'],
          trainerName: 't',
          trainerVersion: '1',
          contractVersion: 'v1',
          contentHash: 'h'.repeat(64),
          sizeBytes: 10,
          importedAtUtc: '2026-12-15T09:00:00Z',
          importedBy: 'e2e',
          verification: null,
        },
      ]),
    );
    contract();
    await render();
    expect(q('rs-nb-import-rev-5')!.textContent).toContain('revision 2');
    expect(q('rs-nb-import-rev-5')!.getAttribute('href')).toContain('tab=history');
  });

  it('read-only (archived / shared read-only / quarantined) names the block and offers no model import', async () => {
    const reason = 'The study is archived: restore it from History before changing it.';
    setup('studio.read', 'studio.import');
    fixture.componentRef.setInput('readOnly', true);
    fixture.componentRef.setInput('readOnlyReason', reason);
    http.expectOne(`${RS}/studies/7/model-imports`).flush(ok([]));
    contract();
    await render();
    expect(q('rs-nb-readonly')!.textContent).toContain(reason);
    const submit = q('rs-mi-submit') as HTMLButtonElement | null;
    expect(submit === null || submit.disabled).toBe(true);
  });
  // ── Follow-up 2026-12-23: start and stop on this tab ─────────────────────────

  async function withOneSession(over: Record<string, unknown> = {}): Promise<void> {
    http.expectOne(`${RS}/notebooks/quota`).flush(ok(QUOTA));
    http.expectOne(`${RS}/notebooks`).flush(ok([{ ...SESSION, ...over }]));
    http.expectOne(`${RS}/studies/7/model-imports`).flush(ok([]));
    contract();
    await render();
    http.expectOne(`${RS}/notebooks/11/manifests`).flush(ok([]));
    await render();
  }

  it('"Start a session…" is offered when the page’s gate allows it and asks the page (which confirms with the quota)', async () => {
    setup('studio.read', 'studio.notebook');
    fixture.componentRef.setInput('canStart', true);
    let asked = 0;
    fixture.componentInstance.startRequested.subscribe(() => asked++);
    await withOneSession();
    const start = q('rs-nb-tab-start') as HTMLButtonElement;
    expect(start.textContent!.trim()).toBe('Start a session…');
    start.click();
    expect(asked).toBe(1);
    // Busy while the page's request is in flight.
    fixture.componentRef.setInput('startBusy', true);
    await render();
    expect((q('rs-nb-tab-start') as HTMLButtonElement).disabled).toBe(true);
    expect(q('rs-nb-tab-start')!.textContent).toContain('Starting…');
  });

  it('without the gate there is no Start, and the refusal names the real block', async () => {
    setup('studio.read', 'studio.notebook');
    fixture.componentRef.setInput('canStart', false);
    fixture.componentRef.setInput(
      'startRefusal',
      'Opening a notebook is not offered: the study is archived.',
    );
    await withOneSession();
    expect(q('rs-nb-tab-start')).toBeNull();
    expect(q('rs-nb-start-refusal')!.textContent).toContain('archived');
  });

  it('a session the page started is read again (sessionsTick)', async () => {
    setup('studio.read', 'studio.notebook');
    await withOneSession();
    fixture.componentRef.setInput('sessionsTick', 1);
    fixture.detectChanges();
    http.expectOne(`${RS}/notebooks`).flush(ok([SESSION, { ...SESSION, id: 13 }]));
    http.expectOne(`${RS}/notebooks/quota`).flush(ok(QUOTA));
    await render();
    expect(q('rs-nb-session-13')).not.toBeNull();
  });

  it('"Stop…" asks first (focus on keep it running), stays busy until the engine answers, then re-reads', async () => {
    setup('studio.read', 'studio.notebook');
    await withOneSession();
    (q('rs-nb-stop-11') as HTMLButtonElement).click();
    await render();
    const dialog = el.querySelector('[role="dialog"], [role="alertdialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('Stop notebook session #11?');
    expect(q('rs-nb-stop-details')!.textContent).toContain('is lost');
    const buttons = Array.from(dialog.querySelectorAll('button'));
    const keep = buttons.find((b) => b.textContent!.includes('Keep it running'))!;
    expect(keep.hasAttribute('data-autofocus')).toBe(true);
    http.expectNone(`${RS}/notebooks/11/stop`);
    buttons.find((b) => b.textContent!.includes('Stop session #11'))!.click();
    await render();
    const stop = http.expectOne(`${RS}/notebooks/11/stop`);
    expect(stop.request.method).toBe('POST');
    expect(fixture.componentInstance.stopAsk()).not.toBeNull();
    stop.flush(ok(true));
    await render();
    expect(fixture.componentInstance.stopAsk()).toBeNull();
    http
      .expectOne(`${RS}/notebooks`)
      .flush(ok([{ ...SESSION, status: 'Stopped', endedAtUtc: '2026-12-15T10:00:00Z' }]));
    http.expectOne(`${RS}/notebooks/quota`).flush(ok(QUOTA));
    await render();
    expect(q('rs-nb-stop-11')).toBeNull();
  });

  it('a refused stop is said in the engine’s words', async () => {
    setup('studio.read', 'studio.notebook');
    await withOneSession();
    fixture.componentInstance.askStop(SESSION as never);
    fixture.componentInstance.stopConfirmed();
    http.expectOne(`${RS}/notebooks/11/stop`).flush(refused('-11', 'The launcher is unreachable.'));
    http.expectOne(`${RS}/notebooks`).flush(ok([SESSION]));
    http.expectOne(`${RS}/notebooks/quota`).flush(ok(QUOTA));
    await render();
    expect(q('rs-nb-stop-error')!.textContent).toContain('The launcher is unreachable.');
  });
});
