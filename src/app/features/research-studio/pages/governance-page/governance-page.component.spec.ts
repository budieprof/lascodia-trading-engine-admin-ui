import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { GovernancePageComponent } from './governance-page.component';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});
const fail = (message: string, responseCode = '-11') => ({
  data: null,
  status: false,
  message,
  responseCode,
});
const settle = () => new Promise((r) => setTimeout(r, 0));

const POLICY = {
  policy: {
    allowResearchUse: true,
    allowSharing: true,
    allowRowLevelExport: true,
    allowWeightsExport: true,
    allowInputExport: true,
    allowAssistantProposals: true,
    allowScheduledExperiments: true,
    allowNotebooks: true,
    version: 2,
    consentWithdrawnAtUtc: null,
    updatedBy: 'ana',
    updatedAtUtc: '2026-12-15T10:00:00Z',
    reason: null,
  },
  datasetRights: [
    {
      id: 3,
      symbol: 'EURUSD',
      timeframe: '*',
      allowResearch: true,
      licensed: true,
      allowRowLevelExport: false,
      licenseRef: 'LIC-1',
      note: null,
      updatedBy: 'ana',
      updatedAtUtc: '2026-12-15T10:00:00Z',
      version: 1,
    },
  ],
  openQuarantines: 1,
};

const QUARANTINE = {
  id: 4,
  subjectType: 'DatasetSnapshot',
  subjectId: 12,
  studyId: 7,
  cause: 'BadData',
  source: 'ops',
  reason: 'feed outage',
  state: 'Open',
  openedBy: 'ops',
  openedAtUtc: '2026-12-15T09:00:00Z',
  reviewedBy: null,
  reviewedAtUtc: null,
  reviewNote: null,
  version: 1,
};

/** Engine `GET quarantines/summary` (2026-12-23): counts over every quarantine, not a page. */
const SUMMARY = {
  open: 4,
  openBySubject: { Study: 1, Run: 3 },
  openByCause: { Manual: 4 },
  confirmed: 0,
  cleared: 2,
  studiesQuarantined: 1,
  studiesPartiallyQuarantined: 1,
  studiesVisible: 40,
  wholeOrganisation: true,
  computedAtUtc: '2026-12-23T09:00:00Z',
};

function study(id: number) {
  return {
    id,
    name: `Study ${id}`,
    description: null,
    symbol: 'EURUSD',
    timeframe: 'H1',
    latestRevisionNumber: 1,
    isArchived: false,
    createdBy: 'ana',
    createdAtUtc: '2026-12-01T00:00:00Z',
    updatedAtUtc: '2026-12-15T00:00:00Z',
    runCount: 0,
    trialCount: 0,
    lastRunStatus: null,
    lastRunQueuedAtUtc: null,
    visibility: id % 2 ? 'Private' : 'Organisation',
    ownerAdminUserId: id % 2 ? 1 : null,
    // review fix: names, not ids — study 27 has a named owner, the other odd ones an old answer without the name
    ownerDisplayName: id === 27 ? 'Ana Owner' : null,
    quarantineId: id === 1 ? 4 : null,
    quarantineReason: id === 1 ? 'feed outage' : null,
    openQuarantineCount: id === 1 ? 3 : id === 2 ? 1 : 0,
    quarantineStatus: id === 1 ? 'Quarantined' : id === 2 ? 'PartiallyQuarantined' : 'Clear',
  };
}

function page(ids: number[], total: number, currentPage = 1) {
  return ok({
    pager: {
      totalItemCount: total,
      currentPage,
      itemCountPerPage: 25,
      pageNo: currentPage,
      pageSize: 25,
      filter: null,
    },
    data: ids.map(study),
  });
}

describe('GovernancePageComponent (W8 research governance)', () => {
  let fixture: ComponentFixture<GovernancePageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(...permissions: string[]): void {
    TestBed.configureTestingModule({
      imports: [GovernancePageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(GovernancePageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const policyReq = () => http.expectOne(`${BASE}/data-policy`);
  const quarantinesReq = () => http.expectOne((r) => r.url.startsWith(`${BASE}/quarantines?`));
  const studiesReq = () => http.expectOne(`${BASE}/studies/list`);
  /** Every pending summary read (one per quarantine load). */
  const flushSummaries = (data: unknown = SUMMARY) =>
    http.match(`${BASE}/quarantines/summary`).forEach((r) => r.flush(ok(data)));
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => {
    flushSummaries();
    http.verify();
  });

  it('shows loading first, then the policy, the rules, the quarantine queue and every study (manager)', async () => {
    setup('studio.read', 'studio.manage');
    expect(el.querySelectorAll('[data-testid="rs-panel-loading"]').length).toBeGreaterThanOrEqual(
      2,
    );
    policyReq().flush(ok(POLICY));
    const qr = quarantinesReq();
    expect(qr.request.url).toContain('openOnly=true');
    qr.flush(ok([QUARANTINE]));
    const sr = studiesReq();
    expect(sr.request.body).toEqual({
      currentPage: 1,
      itemCountPerPage: 25,
      filter: { includeArchived: true },
      sortBy: 'UpdatedAtUtc',
      sortDirection: 'desc',
    });
    sr.flush(page([1, 2], 2));
    await render();
    expect(q('rs-gov-policy')!.textContent).toContain('Version 2');
    expect(q('rs-gov-rule-3')).not.toBeNull();
    expect(q('rs-gov-quarantines')!.textContent).toContain('feed outage');
    expect(q('rs-gov-study-1')!.textContent).toContain('Private');
    expect(q('rs-gov-study-2')!.textContent).toContain('Organisation');
    expect(q('rs-gov-study-quarantine-1')!.textContent).toContain('Quarantined');
    expect(q('rs-gov-study-quarantine-1')!.getAttribute('title')).toContain('feed outage');
    expect(q('rs-gov-study-quarantine-2')!.textContent).toContain('Partly quarantined (1)');
    expect(q('rs-gov-page-text')!.textContent).toContain('Studies 1–2 of 2');
  });

  it('a non-manager reads but cannot change anything and gets no all-studies view', async () => {
    setup('studio.read');
    policyReq().flush(ok(POLICY));
    quarantinesReq().flush(ok([]));
    await render();
    http.expectNone(`${BASE}/studies/list`);
    expect(q('rs-gov-studies')).toBeNull();
    // Not silently omitted: the section says which permission would show it, and why.
    const locked = q('rs-gov-studies-locked')!;
    expect(locked.textContent).toContain('studio.manage');
    expect(q('rs-gov-role-chip')!.textContent).toContain('Read only');
    expect(q('rs-gov-policy-save')).toBeNull();
    expect((q('rs-gov-flag-allowNotebooks') as HTMLInputElement).disabled).toBe(true);
    // Empty queue: a SUCCESSFUL read with nothing in it.
    expect(q('rs-gov-quarantines')!.querySelector('[data-testid="rs-panel-empty"]')).not.toBeNull();
  });

  it('a refused policy read is an error, a 403 is forbidden — never empty', async () => {
    setup('studio.read');
    policyReq().flush(fail('The policy store is unavailable.'));
    quarantinesReq().flush(
      { status: false, message: 'Forbidden', responseCode: '-403', data: null },
      { status: 403, statusText: 'Forbidden' },
    );
    await render();
    expect(q('rs-panel-error')!.textContent).toContain('The policy store is unavailable.');
    expect(q('rs-panel-forbidden')).not.toBeNull();
    expect(q('rs-panel-empty')).toBeNull();
  });

  it('saves the policy only through a reason, with the edit token', async () => {
    setup('studio.read', 'studio.manage');
    policyReq().flush(ok(POLICY));
    quarantinesReq().flush(ok([]));
    studiesReq().flush(page([], 0));
    await render();
    const notebooks = q('rs-gov-flag-allowNotebooks') as HTMLInputElement;
    notebooks.checked = false;
    notebooks.dispatchEvent(new Event('change'));
    await render();
    (q('rs-gov-policy-save') as HTMLButtonElement).click();
    await render();
    const reason = q('rs-reason') as HTMLTextAreaElement;
    expect(reason).not.toBeNull();
    reason.value = 'Notebooks paused for audit';
    reason.dispatchEvent(new Event('input'));
    await render();
    (q('rs-reason-confirm') as HTMLButtonElement).click();
    const put = http.expectOne((r) => r.method === 'PUT' && r.url === `${BASE}/data-policy`);
    expect(put.request.body).toMatchObject({
      allowNotebooks: false,
      allowResearchUse: true,
      expectedVersion: 2,
      reason: 'Notebooks paused for audit',
    });
    put.flush(ok(3, 'Policy saved'));
    policyReq().flush(
      ok({ ...POLICY, policy: { ...POLICY.policy, allowNotebooks: false, version: 3 } }),
    );
    quarantinesReq().flush(ok([]));
    await render();
    expect(el.textContent).toContain('Policy saved');
  });

  it('pages every study: next asks for page 2 with the same nested filter; search resets to page 1', async () => {
    setup('studio.read', 'studio.manage');
    policyReq().flush(ok(POLICY));
    quarantinesReq().flush(ok([]));
    studiesReq().flush(
      page(
        Array.from({ length: 25 }, (_, i) => i + 1),
        60,
      ),
    );
    await render();
    expect(q('rs-gov-page-text')!.textContent).toContain('Studies 1–25 of 60 · page 1 of 3');
    (q('rs-gov-page-next') as HTMLButtonElement).click();
    await render();
    let req: TestRequest = studiesReq();
    expect(req.request.body).toMatchObject({
      currentPage: 2,
      itemCountPerPage: 25,
      filter: { includeArchived: true },
    });
    req.flush(
      page(
        Array.from({ length: 25 }, (_, i) => i + 26),
        60,
        2,
      ),
    );
    await render();
    expect(q('rs-gov-page-text')!.textContent).toContain('Studies 26–50 of 60 · page 2 of 3');
    expect(q('rs-gov-study-26')).not.toBeNull();

    const search = q('rs-gov-study-search') as HTMLInputElement;
    search.value = 'momentum';
    search.dispatchEvent(new Event('input'));
    await render();
    (q('rs-gov-study-find') as HTMLButtonElement).click();
    await render();
    req = studiesReq();
    expect(req.request.body).toMatchObject({
      currentPage: 1,
      filter: { includeArchived: true, search: 'momentum' },
    });
    req.flush(page([], 0));
    await render();
    expect(
      q('rs-gov-studies')!.querySelector('[data-testid="rs-panel-empty"]')!.textContent,
    ).toContain('No study matches “momentum”.');
  });

  it('a failed page is an error with Retry, not an empty list', async () => {
    setup('studio.read', 'studio.manage');
    policyReq().flush(ok(POLICY));
    quarantinesReq().flush(ok([]));
    studiesReq().error(new ProgressEvent('error'), {
      status: 0,
    } as Partial<HttpErrorResponse> as never);
    await render();
    const box = q('rs-gov-studies')!;
    expect(box.querySelector('[data-testid="rs-panel-error"]')).not.toBeNull();
    expect(box.querySelector('[data-testid="rs-panel-empty"]')).toBeNull();
    (box.querySelector('[data-testid="rs-panel-error"] button') as HTMLButtonElement).click();
    studiesReq().flush(page([1], 1));
    await render();
    expect(q('rs-gov-study-1')).not.toBeNull();
  });

  it('names an owner from any page and reloads that page', async () => {
    setup('studio.read', 'studio.manage');
    policyReq().flush(ok(POLICY));
    quarantinesReq().flush(ok([]));
    studiesReq().flush(
      page(
        Array.from({ length: 25 }, (_, i) => i + 1),
        30,
      ),
    );
    await render();
    (q('rs-gov-page-next') as HTMLButtonElement).click();
    studiesReq().flush(page([26, 27], 30, 2));
    await render();
    expect(q('rs-gov-owner-27')!.textContent!.trim()).toBe('Ana Owner');
    expect(q('rs-gov-owner-26')!.textContent!.trim()).toBe('none');
    (q('rs-gov-claim-27') as HTMLButtonElement).click();
    await render();
    // Review fix: a member picker, not a raw admin user id.
    expect(el.querySelector('input[type="number"][min="1"]')).toBeNull();
    const first = http.expectOne((r) => r.url.startsWith(`${BASE}/studies/27/owner-candidates`));
    expect(first.request.urlWithParams).not.toContain('search=');
    first.flush(
      ok([
        { adminUserId: 1, displayName: 'Ana Owner', username: 'ana', isCurrentOwner: true },
        { adminUserId: 5, displayName: 'Bea Smith', username: 'bea', isCurrentOwner: false },
      ]),
    );
    await render();
    expect(el.textContent).toContain('Current owner: Ana Owner.');
    const combo = q('rs-owner-search') as HTMLInputElement;
    expect(combo.getAttribute('role')).toBe('combobox');
    combo.dispatchEvent(new Event('focus'));
    await render();
    expect(q('rs-owner-option-1')!.textContent).toContain('current owner');
    combo.value = 'bea';
    combo.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, 350)); // debounced search
    const searched = http.expectOne((r) =>
      r.urlWithParams.startsWith(`${BASE}/studies/27/owner-candidates?search=bea`),
    );
    searched.flush(
      ok([{ adminUserId: 5, displayName: 'Bea Smith', username: 'bea', isCurrentOwner: false }]),
    );
    await render();
    combo.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    await render();
    expect(combo.getAttribute('aria-activedescendant')).toBeTruthy();
    combo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await render();
    expect(q('rs-owner-chosen')!.textContent).toContain('Bea Smith');
    const reason = q('rs-reason') as HTMLTextAreaElement;
    reason.value = 'Previous owner left';
    reason.dispatchEvent(new Event('input'));
    await render();
    (q('rs-reason-confirm') as HTMLButtonElement).click();
    const claim = http.expectOne(`${BASE}/studies/27/owner`);
    expect(claim.request.body).toEqual({ ownerAdminUserId: 5, reason: 'Previous owner left' });
    claim.flush(ok(true, null as unknown as string));
    const again = studiesReq();
    expect(again.request.body).toMatchObject({ currentPage: 2 });
    again.flush(page([26, 27], 30, 2));
    await render();
    expect(el.textContent).toContain('Study #27 now belongs to Bea Smith.');
  });

  it('leads with the answer: KPI strip with one UTC as-of, the queue first, a version line without empty parts', async () => {
    setup('studio.read', 'studio.manage');
    policyReq().flush(
      ok({ ...POLICY, policy: { ...POLICY.policy, updatedBy: null, allowWeightsExport: false } }),
    );
    quarantinesReq().flush(ok([QUARANTINE]));
    flushSummaries();
    studiesReq().flush(page([1, 2, 3], 3));
    await render();
    expect(q('rs-gov-kpi-consent')!.textContent).toContain('Given');
    expect(q('rs-gov-kpi-exports')!.textContent).toContain('2 of 3');
    expect(q('rs-gov-kpi-open')!.textContent).toContain('1');
    // The engine's count over every study (40), not the 3 rows of this page.
    expect(q('rs-gov-kpi-studies')!.textContent).toContain('1');
    expect(el.textContent).toContain('of the 40 in the organisation · 1 partly');
    expect(el.textContent).not.toContain('on this page');
    expect(el.textContent).toMatch(/as of \d{1,2} \w{3} \d{4}, \d{2}:\d{2} UTC/);
    const policyText = q('rs-gov-policy')!.textContent!;
    expect(policyText).toContain('Version 2 · 15 Dec 2026, 10:00 UTC');
    expect(policyText).not.toMatch(/·\s*·/);
    // The review queue comes before the policy in reading order.
    const order = [...el.querySelectorAll('[data-testid]')].map((n) =>
      n.getAttribute('data-testid'),
    );
    expect(order.indexOf('rs-gov-quarantines')).toBeLessThan(order.indexOf('rs-gov-policy'));
    expect(q('rs-gov-go-queue')).not.toBeNull();
    // An Open quarantine reads as attention, not as a problem.
    expect(q('rs-quarantine-4')!.querySelector('.t-warn')).not.toBeNull();
  });

  it('a policy never set says the defaults apply', async () => {
    setup('studio.read');
    policyReq().flush(
      ok({
        ...POLICY,
        policy: { ...POLICY.policy, version: 0, updatedBy: null, updatedAtUtc: null },
      }),
    );
    quarantinesReq().flush(ok([]));
    await render();
    expect(q('rs-gov-policy')!.textContent).toContain('Never set — the defaults apply');
  });

  it('Save / Discard appear only once a switch changed, with a summary of what narrows', async () => {
    setup('studio.read', 'studio.manage');
    policyReq().flush(ok(POLICY));
    quarantinesReq().flush(ok([]));
    studiesReq().flush(page([], 0));
    await render();
    expect(q('rs-gov-policy-save')).toBeNull();
    const notebooks = q('rs-gov-flag-allowNotebooks') as HTMLInputElement;
    notebooks.checked = false;
    notebooks.dispatchEvent(new Event('change'));
    await render();
    expect(q('rs-gov-change-summary')!.textContent).toContain('1 change — narrows Notebooks');
    expect(q('rs-gov-policy-save')!.classList.contains('btn-danger')).toBe(true);
  });

  it('withdrawing consent needs the typed word WITHDRAW, with no error before anything is typed', async () => {
    setup('studio.read', 'studio.manage');
    policyReq().flush(ok(POLICY));
    quarantinesReq().flush(ok([]));
    studiesReq().flush(page([], 0));
    await render();
    const consent = q('rs-gov-flag-allowResearchUse') as HTMLInputElement;
    consent.checked = false;
    consent.dispatchEvent(new Event('change'));
    await render();
    (q('rs-gov-policy-save') as HTMLButtonElement).click();
    await render();
    const dlg = q('rs-reason-dialog')!;
    expect(dlg.textContent).toContain('Withdraw research consent?');
    expect(dlg.querySelector('.problem')).toBeNull();
    const reason = q('rs-reason') as HTMLTextAreaElement;
    reason.value = 'Data-protection review';
    reason.dispatchEvent(new Event('input'));
    await render();
    const confirm = q('rs-reason-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    const word = q('typed-confirm') as HTMLInputElement;
    word.value = 'WITHDRAW';
    word.dispatchEvent(new Event('input'));
    await render();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    const put = http.expectOne((r) => r.method === 'PUT' && r.url === `${BASE}/data-policy`);
    expect(put.request.body).toMatchObject({
      allowResearchUse: false,
      reason: 'Data-protection review',
    });
    put.flush(ok(3));
    policyReq().flush(ok(POLICY));
    quarantinesReq().flush(ok([]));
    await render();
  });

  it('Open / All re-reads the queue; Refresh keeps what is shown while it reads', async () => {
    setup('studio.read');
    policyReq().flush(ok(POLICY));
    quarantinesReq().flush(ok([QUARANTINE]));
    await render();
    (q('rs-gov-show-all') as HTMLButtonElement).click();
    await render();
    const all = quarantinesReq();
    expect(all.request.url).toContain('openOnly=false');
    all.flush(ok([QUARANTINE, { ...QUARANTINE, id: 9, state: 'Confirmed' }]));
    await render();
    expect(q('rs-quarantine-9')).not.toBeNull();
    (el.querySelector('app-refresh-button button') as HTMLButtonElement).click();
    await render();
    // Still on screen during the refresh.
    expect(q('rs-quarantine-9')).not.toBeNull();
    policyReq().flush(fail('Engine busy.'));
    quarantinesReq().flush(ok([QUARANTINE]));
    await render();
    expect(q('rs-gov-refresh-error')!.textContent).toContain('Engine busy.');
    expect(q('rs-gov-kpi-consent')).not.toBeNull();
  });
});
