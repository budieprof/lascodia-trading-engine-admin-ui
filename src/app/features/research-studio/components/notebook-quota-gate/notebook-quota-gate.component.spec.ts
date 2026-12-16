import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import type { QuotaGate } from '../../model/notebook-logic';
import type { NotebookQuota } from '../../types/governance.types';
import { NotebookQuotaGateComponent } from './notebook-quota-gate.component';

const URL = 'http://test/api/v1/lascodia-trading-engine/research-studio/notebooks/quota';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });

const quota = (o: Partial<NotebookQuota> = {}): NotebookQuota => ({
  activeSessions: 1,
  maxSessions: 1,
  maxActiveSessions: 1,
  sessions: [
    {
      id: 12,
      status: 'Running',
      expiresAtUtc: '2026-12-16T19:30:00Z',
      mine: false,
      ownerDisplayName: null,
      studyId: null,
    },
  ],
  full: true,
  fullReason: 'All 1 notebook session(s) of the organisation are in use.',
  cpuMinutesThisMonth: 186.4,
  cpuMinutesPerMonth: 12000,
  storageBytes: 136 * 1024,
  storageLimitBytes: 512 * 1024 * 1024,
  notebooksAllowedByPolicy: true,
  ...o,
});

describe('NotebookQuotaGateComponent (re-review B3)', () => {
  let fixture: ComponentFixture<NotebookQuotaGateComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  const gates: QuotaGate[] = [];
  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  function setup(): void {
    gates.length = 0;
    TestBed.configureTestingModule({
      imports: [NotebookQuotaGateComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideAuthWithPermissions('studio.read', 'studio.notebook'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NotebookQuotaGateComponent);
    fixture.componentInstance.changed.subscribe((g) => gates.push(g));
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  afterEach(() => http.verify());

  it('reads the quota first: loading never allows a confirm', () => {
    setup();
    expect(q('rs-nb-quota-loading')).not.toBeNull();
    expect(gates.at(-1)).toMatchObject({ kind: 'loading', canConfirm: false });
    http
      .expectOne(URL)
      .flush(ok(quota({ full: false, fullReason: null, activeSessions: 0, sessions: [] })));
    fixture.detectChanges();
    expect(gates.at(-1)).toMatchObject({ kind: 'ok', canConfirm: true });
    expect(q('rs-nb-quota-sessions')!.textContent).toContain('0 of 1 session in use');
  });

  it('full: whose session, when it frees up (UTC), CPU and storage; confirm stays disabled with the reason', () => {
    setup();
    http.expectOne(URL).flush(ok(quota()));
    fixture.detectChanges();
    expect(q('rs-nb-quota-sessions')!.textContent).toContain(
      '1 of 1 session in use — by another member (name not visible)',
    );
    expect(q('rs-nb-quota-session-list')!.textContent).toContain('expires 16 Dec 2026, 19:30 UTC');
    expect(q('rs-nb-quota-frees')!.textContent).toContain('16 Dec 2026, 19:30 UTC');
    expect(q('rs-nb-quota-usage')!.textContent).toContain('186 of 12000');
    expect(q('rs-nb-quota-usage')!.textContent).toContain('136 KB of 512 MB');
    expect(q('rs-nb-quota-blocked')!.textContent).toContain(
      'All 1 notebook session(s) of the organisation are in use.',
    );
    expect(gates.at(-1)).toMatchObject({ kind: 'blocked', canConfirm: false });
  });

  it('says "yours" and names a visible owner', () => {
    setup();
    http.expectOne(URL).flush(
      ok(
        quota({
          activeSessions: 2,
          maxSessions: 3,
          maxActiveSessions: 3,
          full: false,
          fullReason: null,
          sessions: [
            { ...quota().sessions[0], id: 1, mine: true, ownerDisplayName: 'Me', studyId: 7 },
            { ...quota().sessions[0], id: 2, ownerDisplayName: 'Ada Lovelace', studyId: 9 },
          ],
        }),
      ),
    );
    fixture.detectChanges();
    expect(q('rs-nb-quota-sessions')!.textContent).toContain(
      '2 of 3 sessions in use — yours, by Ada Lovelace',
    );
    expect(gates.at(-1)).toMatchObject({ canConfirm: true });
  });

  it('an unreadable quota disables confirm and offers a retry that reads again', () => {
    setup();
    http.expectOne(URL).flush(null, { status: 500, statusText: 'boom' });
    fixture.detectChanges();
    expect(q('rs-nb-quota-error')!.textContent).toContain('The quota could not be read; retry.');
    expect(gates.at(-1)).toMatchObject({ kind: 'error', canConfirm: false });
    q('rs-nb-quota-error')!.querySelector('button')!.click();
    expect(gates.at(-1)).toMatchObject({ kind: 'loading', canConfirm: false });
    http.expectOne(URL).flush(ok(quota({ full: false, fullReason: null })));
    fixture.detectChanges();
    expect(gates.at(-1)).toMatchObject({ kind: 'ok', canConfirm: true });
  });

  it('a refused envelope is unreadable too (never confirm blind)', () => {
    setup();
    http
      .expectOne(URL)
      .flush({ data: null, status: false, message: 'Notebooks are off', responseCode: '-11' });
    fixture.detectChanges();
    expect(gates.at(-1)).toMatchObject({ kind: 'error', canConfirm: false });
    expect(q('rs-nb-quota-error')!.textContent).toContain('Notebooks are off');
  });
});
