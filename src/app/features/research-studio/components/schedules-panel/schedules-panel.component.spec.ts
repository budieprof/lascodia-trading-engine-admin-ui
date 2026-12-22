import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import type { ResearchStudyRevisionSummary } from '../../research-studio.types';
import type { ResearchSchedule } from '../../types/governance.types';
import { SchedulesPanelComponent } from './schedules-panel.component';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});
const refused = (message: string, responseCode = '-11') => ({
  data: null,
  status: false,
  message,
  responseCode,
});
const settle = () => new Promise((r) => setTimeout(r, 0));

const REVISIONS: ResearchStudyRevisionSummary[] = [
  {
    id: 902,
    revisionNumber: 2,
    parentRevisionId: 901,
    contentHash: 'a',
    note: 'horizon 24',
    createdBy: 'e2e',
    createdAtUtc: '2026-12-15T08:00:00Z',
  },
  {
    id: 901,
    revisionNumber: 1,
    parentRevisionId: null,
    contentHash: 'b',
    note: null,
    createdBy: 'e2e',
    createdAtUtc: '2026-12-10T08:00:00Z',
  },
];

function schedule(extra: Partial<ResearchSchedule> = {}): ResearchSchedule {
  return {
    id: 21,
    studyId: 7,
    baseRevisionId: 902,
    generator: 'rerun',
    generatorVersion: '1',
    reason: 'weekly rerun',
    cadenceHours: 168,
    trialBudgetPerFiring: 4,
    totalTrialBudget: 16,
    trialsUsed: 8,
    computeBudgetSeconds: 3600,
    computeSecondsUsed: 4000,
    maxFirings: 4,
    firings: 2,
    nextDueAtUtc: '2026-12-20T00:00:00Z',
    expiresAtUtc: '2027-01-15T00:00:00Z',
    status: 'Active',
    statusReason: null,
    ownerAdminUserId: 1,
    createdBy: 'Ana',
    createdAtUtc: '2026-12-01T00:00:00Z',
    lastFiredAtUtc: '2026-12-13T00:00:00Z',
    version: 5,
    ...extra,
  };
}

interface Opts {
  me?: number | null;
  isManager?: boolean;
  canRun?: boolean;
  canEdit?: boolean;
  writable?: boolean;
  policyRefusal?: string | null;
  limits?: unknown;
}

describe('SchedulesPanelComponent — generated revisions under explicit budgets', () => {
  let fixture: ComponentFixture<SchedulesPanelComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(o: Opts = {}): void {
    TestBed.configureTestingModule({
      imports: [SchedulesPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.read', 'studio.edit', 'studio.run'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SchedulesPanelComponent);
    const r = fixture.componentRef;
    r.setInput('studyId', 7);
    r.setInput('revisions', REVISIONS);
    r.setInput('me', o.me === undefined ? 1 : o.me);
    r.setInput('isManager', o.isManager ?? false);
    r.setInput('canRun', o.canRun ?? true);
    r.setInput('canEdit', o.canEdit ?? true);
    r.setInput('writable', o.writable ?? true);
    r.setInput('policyRefusal', o.policyRefusal ?? null);
    r.setInput('limits', o.limits ?? null);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const render = async () => {
    await settle();
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
  };
  const list = () => http.expectOne(`${BASE}/studies/7/schedules`);
  async function loaded(rows: ResearchSchedule[] = [schedule()]): Promise<void> {
    list().flush(ok(rows));
    await render();
  }
  function input(name: string): HTMLInputElement | HTMLSelectElement {
    return el.querySelector(`form [name="${name}"]`) as HTMLInputElement;
  }
  function set(name: string, value: string): void {
    const i = input(name);
    i.value = value;
    i.dispatchEvent(new Event(i.tagName === 'SELECT' ? 'change' : 'input'));
  }
  function confirmButton(): HTMLButtonElement {
    const buttons = Array.from(el.querySelectorAll('app-confirm-dialog .dialog-actions button'));
    return buttons[buttons.length - 1] as HTMLButtonElement;
  }

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  it('shows loading, then each schedule with usage bars for trials, compute and firings', async () => {
    setup();
    expect(q('rs-panel-loading')).not.toBeNull();
    await loaded();
    const row = q('rs-schedule-21')!;
    expect(row.textContent).toContain('weekly rerun');
    expect(row.textContent).toContain('8 / 16');
    expect(row.textContent).toContain('2 / 4');
    const bars = row.querySelectorAll('.bar');
    expect(bars[0].getAttribute('aria-label')).toContain('50%');
    expect(bars[1].classList.contains('bar--over')).toBe(true);
    expect(bars[1].getAttribute('aria-label')).toContain('100%');
    expect(bars[2].getAttribute('aria-label')).toContain('50%');
  });

  it('review fix: names the owner and the base revision NUMBER (old answers: user #id)', async () => {
    setup();
    await loaded([
      schedule({ ownerDisplayName: 'Ana Lovelace' }),
      schedule({ id: 22, ownerDisplayName: null, ownerAdminUserId: 3 }),
    ]);
    expect(q('rs-schedule-owner-21')!.textContent).toBe('Ana Lovelace');
    expect(q('rs-schedule-owner-22')!.textContent).toBe('user #3');
    const base = REVISIONS.find((r) => r.id === schedule().baseRevisionId)!;
    expect(q('rs-schedule-21')!.textContent).toContain(`base revision ${base.revisionNumber}`);
    expect(q('rs-schedule-21')!.textContent).not.toContain('revision id');
  });

  it('distinguishes empty, error and forbidden reads', async () => {
    setup();
    await loaded([]);
    expect(q('rs-panel-empty')!.textContent).toContain('No schedules');
    TestBed.resetTestingModule();
    setup();
    list().flush(refused('The schedules store is unavailable.', '-500'));
    await render();
    expect(q('rs-panel-error')!.textContent).toContain('unavailable');
    TestBed.resetTestingModule();
    setup();
    list().flush(
      { status: false, message: 'Not allowed', responseCode: '-403' },
      { status: 403, statusText: 'Forbidden' },
    );
    await render();
    expect(q('rs-panel-forbidden')).not.toBeNull();
    expect(q('rs-panel-empty')).toBeNull();
  });

  it('owner: pause on an Active schedule, resume on a Paused one, cancel on both; each needs a confirm', async () => {
    setup();
    await loaded([schedule(), schedule({ id: 22, status: 'Paused', version: 2 })]);
    expect(q('rs-schedule-pause-21')).not.toBeNull();
    expect(q('rs-schedule-resume-21')).toBeNull();
    expect(q('rs-schedule-resume-22')).not.toBeNull();
    expect(q('rs-schedule-cancel-22')).not.toBeNull();
    q('rs-schedule-pause-21')!.click();
    await render();
    http.expectNone(`${BASE}/schedules/21/state`);
    confirmButton().click();
    const req = http.expectOne(`${BASE}/schedules/21/state`);
    expect(req.request.body).toEqual({ action: 'pause', expectedVersion: 5 });
    req.flush(ok(true));
    await render();
    await loaded([schedule({ status: 'Paused', version: 6 })]);
    expect(q('rs-schedule-resume-21')).not.toBeNull();
  });

  it('a manager who is not the owner can pause or cancel but never resume', async () => {
    setup({ me: 9, isManager: true });
    await loaded([schedule(), schedule({ id: 22, status: 'Paused' })]);
    expect(q('rs-schedule-pause-21')).not.toBeNull();
    expect(q('rs-schedule-cancel-21')).not.toBeNull();
    expect(q('rs-schedule-resume-22')).toBeNull();
    expect(q('rs-schedule-cancel-22')).not.toBeNull();
  });

  it('someone else (not owner, not manager) or a holder without studio.run gets no actions', async () => {
    setup({ me: 9 });
    await loaded();
    expect(q('rs-schedule-21')!.querySelectorAll('button').length).toBe(0);
    TestBed.resetTestingModule();
    setup({ canRun: false });
    await loaded();
    expect(q('rs-schedule-21')!.querySelectorAll('button').length).toBe(0);
  });

  it('shows a refused state change in place', async () => {
    setup();
    await loaded();
    q('rs-schedule-cancel-21')!.click();
    await render();
    confirmButton().click();
    http
      .expectOne(`${BASE}/schedules/21/state`)
      .flush(refused('The schedule changed since you read it.'));
    await render();
    list().flush(ok([schedule()]));
    await render();
    expect(el.querySelector('.err[role="alert"]')!.textContent).toContain(
      'changed since you read it',
    );
  });

  it('create is not offered without studio.edit + studio.run, on a read-only study, or when the policy says no', async () => {
    setup({ canEdit: false });
    await loaded();
    expect(q('rs-schedule-new')).toBeNull();
    expect(el.textContent).toContain('needs studio.edit and studio.run');
    TestBed.resetTestingModule();
    setup({ writable: false });
    await loaded();
    expect(q('rs-schedule-new')).toBeNull();
    expect(el.textContent).toContain('read-only or quarantined');
    TestBed.resetTestingModule();
    setup({ policyRefusal: 'Scheduled experiments are turned off by the organisation.' });
    await loaded();
    expect(q('rs-schedule-new')).toBeNull();
    expect(el.textContent).toContain('turned off by the organisation');
  });

  it('refuses roll-forward on a revision that reserves a holdout, and blocks an incomplete form', async () => {
    setup();
    await loaded();
    q('rs-schedule-new')!.click();
    await render();
    q('rs-schedule-create')!.click();
    await render();
    expect(el.textContent).toContain('Choose the base revision.');
    expect(el.textContent).toContain('Say why the schedule exists.');
    http.expectNone(`${BASE}/studies/7/schedules`);
    set('base', input('base').querySelectorAll('option')[1].value);
    await render();
    http.expectOne(`${BASE}/revisions/902`).flush(
      ok({
        id: 902,
        studyJson: '{ "validation": { "holdoutFromUtc": "2024-01-01T00:00:00Z" } }',
        featureSource: '',
      }),
    );
    await render();
    set('gen', 'rollForward');
    set('reason', 'Keep it current');
    await render();
    q('rs-schedule-create')!.click();
    await render();
    expect(el.textContent).toContain(
      'Roll-forward is refused for a revision with a reserved holdout',
    );
  });

  it('creates a schedule with its budgets, then reloads; an engine refusal stays in the form', async () => {
    setup();
    await loaded([]);
    q('rs-schedule-new')!.click();
    await render();
    set('base', input('base').querySelectorAll('option')[1].value);
    await render();
    http
      .expectOne(`${BASE}/revisions/902`)
      .flush(ok({ id: 902, studyJson: '{}', featureSource: '' }));
    set('reason', 'Weekly rerun');
    set('mf', '6');
    await render();
    q('rs-schedule-create')!.click();
    await render();
    // Kit §10: nothing is created before the confirmation, which says it spends compute on a cadence.
    http.expectNone(`${BASE}/studies/7/schedules`);
    expect(q('rs-schedule-confirm')!.textContent).toContain('spends worker compute');
    Array.from(el.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
      .find((b) => b.textContent?.trim() === 'Create schedule')!
      .click();
    const first = http.expectOne(
      (r) => r.method === 'POST' && r.url === `${BASE}/studies/7/schedules`,
    );
    expect(first.request.body).toMatchObject({
      baseRevisionId: 902,
      generator: 'rerun',
      reason: 'Weekly rerun',
      cadenceHours: 24,
      trialBudgetPerFiring: 4,
      totalTrialBudget: 16,
      computeBudgetSeconds: 3600,
      maxFirings: 6,
    });
    first.flush(refused('Max firings is above the organisation limit (5).'));
    await render();
    expect(el.querySelector('form .err[role="alert"]')!.textContent).toContain(
      'organisation limit',
    );
    set('mf', '5');
    await render();
    q('rs-schedule-create')!.click();
    await render();
    Array.from(el.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
      .find((b) => b.textContent?.trim() === 'Create schedule')!
      .click();
    http
      .expectOne((r) => r.method === 'POST' && r.url === `${BASE}/studies/7/schedules`)
      .flush(ok(31));
    await render();
    expect(el.querySelector('form')).toBeNull();
    await loaded([schedule({ id: 31 })]);
    expect(q('rs-schedule-31')).not.toBeNull();
  });

  it('shows the engine’s limits, offers only its generators and refuses a form outside them', async () => {
    setup({
      limits: {
        experimentsEnabled: true,
        proposalExpiryHours: 72,
        maxOpenProposalsPerStudy: 3,
        minTrialBudget: 1,
        maxTrialBudget: 16,
        minComputeBudgetSeconds: 60,
        maxComputeBudgetSeconds: 3600,
        minScheduleCadenceHours: 6,
        maxScheduleCadenceHours: 720,
        minScheduleFirings: 1,
        maxScheduleFirings: 30,
        maxScheduleTotalTrialBudget: 200,
        maxScheduleLifetimeDays: 90,
        scheduleGenerators: ['rerun'],
        workerPollSeconds: 30,
      },
    });
    await loaded();
    q('rs-schedule-new')!.click();
    await render();
    expect(q('rs-schedule-limits')!.textContent).toContain('every 6–720 h');
    const gens = Array.from(input('gen').querySelectorAll('option')).map((o) => o.value);
    expect(gens).toEqual(['rerun']);
    set('cad', '1');
    await render();
    q('rs-schedule-create')!.click();
    await render();
    expect(el.textContent).toContain('The cadence must be 6–720 hours.');
    http.expectNone((r) => r.method === 'POST');
  });
});
