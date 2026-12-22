import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import type { ResearchQuarantine } from '../../types/governance.types';
import { QuarantineReviewComponent } from './quarantine-review.component';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});
const settle = () => new Promise((r) => setTimeout(r, 0));

function row(extra: Partial<ResearchQuarantine> = {}): ResearchQuarantine {
  return {
    id: 4,
    subjectType: 'DatasetSnapshot',
    subjectId: 12,
    studyId: 7,
    cause: 'BadData',
    source: 'ops',
    reason: 'feed outage on the 3rd',
    state: 'Open',
    openedBy: 'ops',
    openedAtUtc: '2026-12-15T09:00:00Z',
    reviewedBy: null,
    reviewedAtUtc: null,
    reviewNote: null,
    version: 3,
    ...extra,
  };
}

describe('QuarantineReviewComponent — a manager clears or confirms, never from one click', () => {
  let fixture: ComponentFixture<QuarantineReviewComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let reviewed = 0;

  function setup(rows: ResearchQuarantine[], isManager = true, showStudy = true): void {
    reviewed = 0;
    TestBed.configureTestingModule({
      imports: [QuarantineReviewComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.read', 'studio.manage'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(QuarantineReviewComponent);
    fixture.componentRef.setInput('rows', rows);
    fixture.componentRef.setInput('isManager', isManager);
    fixture.componentRef.setInput('showStudy', showStudy);
    fixture.componentInstance.reviewed.subscribe(() => reviewed++);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const render = async () => {
    await settle();
    fixture.detectChanges();
  };
  function type(id: string, value: string): void {
    const input = q(id) as HTMLTextAreaElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  it('renders each quarantine with its subject, cause, state and a link to its study', () => {
    setup([
      row(),
      row({
        id: 5,
        state: 'Cleared',
        reviewedBy: 'm',
        reviewedAtUtc: '2026-12-16T00:00:00Z',
        reviewNote: 'corrected snapshot #13',
      }),
    ]);
    const r4 = q('rs-quarantine-4')!;
    expect(r4.textContent).toContain('feed outage on the 3rd');
    expect(r4.textContent).toContain('Open');
    expect(r4.querySelector('a')!.getAttribute('href')).toBe('/research-studio/7');
    expect(q('rs-quarantine-5')!.textContent).toContain('corrected snapshot #13');
  });

  it('offers review only on OPEN rows, and only to a research manager', () => {
    setup([row(), row({ id: 5, state: 'Confirmed' })]);
    expect(q('rs-quarantine-clear-4')).not.toBeNull();
    expect(q('rs-quarantine-confirm-4')).not.toBeNull();
    expect(q('rs-quarantine-clear-5')).toBeNull();
    TestBed.resetTestingModule();
    setup([row()], false);
    expect(q('rs-quarantine-clear-4')).toBeNull();
    expect(q('rs-quarantine-confirm-4')).toBeNull();
  });

  it('hides the study column inside one study', () => {
    setup([row()], true, false);
    expect(q('rs-quarantine-4')!.querySelector('a')).toBeNull();
  });

  it('confirms with the note, the typed word, the edit token and the descendants choice (unticked by default)', async () => {
    setup([row()]);
    q('rs-quarantine-confirm-4')!.click();
    await render();
    expect(q('rs-reason-confirm')!.hasAttribute('disabled')).toBe(true);
    // Irreversible: says so, focus starts on Cancel, no problem text before anything is typed.
    expect(q('rs-reason-dialog')!.textContent).toContain('Cannot be undone.');
    const cancel = [...q('rs-reason-dialog')!.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Cancel',
    )!;
    expect(cancel.hasAttribute('data-autofocus')).toBe(true);
    expect(q('rs-reason-dialog')!.querySelector('.problem')).toBeNull();
    const desc = q('rs-quarantine-descendants') as HTMLInputElement;
    expect(desc.checked).toBe(false);
    desc.click();
    await render();
    type('rs-reason', 'Confirmed bad data');
    await render();
    // The reason alone is not enough: the typed word CONFIRM is required.
    expect(q('rs-reason-confirm')!.hasAttribute('disabled')).toBe(true);
    type('typed-confirm', 'CONFIRM');
    await render();
    expect(q('rs-reason-confirm')!.hasAttribute('disabled')).toBe(false);
    q('rs-reason-confirm')!.click();
    const req = http.expectOne(`${BASE}/quarantines/4/review`);
    expect(req.request.body).toEqual({
      decision: 'confirm',
      note: 'Confirmed bad data',
      expectedVersion: 3,
      includeDescendants: true,
    });
    req.flush(ok(true, 'Quarantine #4 confirmed.'));
    await render();
    expect(reviewed).toBe(1);
    expect(q('rs-reason-dialog')).toBeNull();
    expect(el.textContent).toContain('Quarantine #4 confirmed.');
  });

  it('clearing takes no typed word and sends includeDescendants false unless ticked', async () => {
    setup([row()]);
    q('rs-quarantine-clear-4')!.click();
    await render();
    expect(q('rs-reason-word')).toBeNull();
    type('rs-reason', 'Feed restored');
    await render();
    q('rs-reason-confirm')!.click();
    const req = http.expectOne(`${BASE}/quarantines/4/review`);
    expect(req.request.body).toMatchObject({ decision: 'clear', includeDescendants: false });
    req.flush(ok(true));
    await render();
  });

  it('states are chips by meaning (Open attention, Confirmed problem) and subjects link to their study page', () => {
    setup([
      row(),
      row({ id: 5, state: 'Confirmed' }),
      row({ id: 6, subjectType: 'Run', subjectId: 31 }),
      row({ id: 7, subjectType: 'Run', subjectId: 32, studyId: null }),
    ]);
    expect(q('rs-quarantine-4')!.querySelector('.t-warn')!.textContent).toContain('Open');
    expect(q('rs-quarantine-5')!.querySelector('.t-bad')!.textContent).toContain('Confirmed');
    // A dataset snapshot has no page: text only, the first link is the study.
    expect(q('rs-quarantine-4')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/7',
    );
    const run = q('rs-quarantine-6')!.querySelector('a')!;
    expect(run.textContent).toContain('Run #31');
    expect(run.getAttribute('href')).toBe('/research-studio/7?tab=results&run=31');
    // No study id: no guess.
    expect(q('rs-quarantine-7')!.querySelector('a')).toBeNull();
    expect(q('rs-quarantine-7')!.textContent).toContain('Run #32');
  });

  it('shows a refused clear ("the cause still holds") in place and keeps the dialog open', async () => {
    setup([row()]);
    q('rs-quarantine-clear-4')!.click();
    await render();
    type('rs-reason', 'Feed restored');
    await render();
    q('rs-reason-confirm')!.click();
    http.expectOne(`${BASE}/quarantines/4/review`).flush({
      data: false,
      status: false,
      message: 'The cause still holds: the dataset is opted out of research.',
      responseCode: '-11',
    });
    await render();
    expect(q('rs-reason-error')!.textContent).toContain('The cause still holds');
    expect(q('rs-reason-dialog')).not.toBeNull();
    expect(reviewed).toBe(0);
  });

  it('shows a transport failure (403) in place too', async () => {
    setup([row()]);
    q('rs-quarantine-clear-4')!.click();
    await render();
    type('rs-reason', 'Feed restored');
    await render();
    q('rs-reason-confirm')!.click();
    http
      .expectOne(`${BASE}/quarantines/4/review`)
      .flush(
        { status: false, message: 'Research managers only.', responseCode: '-403' },
        { status: 403, statusText: 'Forbidden' },
      );
    await render();
    expect(q('rs-reason-error')!.textContent).toContain('Research managers only.');
    expect(reviewed).toBe(0);
  });
});
