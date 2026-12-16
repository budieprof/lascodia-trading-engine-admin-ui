import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import type { ResearchStudyRevisionSummary, ResearchStudyRun } from '../../research-studio.types';
import type { EffectiveDataUsePolicy } from '../../types/governance.types';
import { ShareFormComponent } from './share-form.component';

const API = 'http://test/api/v1/lascodia-trading-engine';
const STUDIO = `${API}/research-studio`;
const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});
const settle = () => new Promise((r) => setTimeout(r, 0));

const POLICY: EffectiveDataUsePolicy = {
  allowResearchUse: true,
  allowSharing: true,
  allowRowLevelExport: true,
  allowWeightsExport: false,
  allowInputExport: true,
  allowAssistantProposals: true,
  allowScheduledExperiments: true,
  allowNotebooks: true,
  version: 2,
  consentWithdrawnAtUtc: null,
  updatedBy: null,
  updatedAtUtc: null,
  reason: null,
};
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
];
const RUNS = [{ id: 41, revisionNumber: 2, status: 'Completed' }] as unknown as ResearchStudyRun[];

describe('ShareFormComponent — a read-only share with the rights the policy allows', () => {
  let fixture: ComponentFixture<ShareFormComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let shared: number[] = [];

  function setup(policy: EffectiveDataUsePolicy | null, ...permissions: string[]): void {
    shared = [];
    TestBed.configureTestingModule({
      imports: [ShareFormComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.read', 'studio.share', ...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ShareFormComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('policy', policy);
    fixture.componentRef.setInput('revisions', REVISIONS);
    fixture.componentRef.setInput('runs', RUNS);
    fixture.componentInstance.shared.subscribe((id) => shared.push(id));
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  const q = <T extends HTMLElement = HTMLElement>(id: string) =>
    el.querySelector(`[data-testid="${id}"]`) as T | null;
  const render = async () => {
    await settle();
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
  };
  function choose(id: string, index: number): void {
    const s = q<HTMLSelectElement>(id)!;
    s.value = s.options[index].value;
    s.dispatchEvent(new Event('change'));
  }
  function type(id: string, value: string): void {
    const i = q<HTMLInputElement>(id)!;
    i.value = value;
    i.dispatchEvent(new Event('input'));
  }
  function check(id: string): void {
    const c = q<HTMLInputElement>(id)!;
    c.checked = true;
    c.dispatchEvent(new Event('change'));
  }

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  it('without iam.members.read: asks for a numeric id, reads no directory, explains why', async () => {
    setup(POLICY);
    await render();
    http.expectNone(`${API}/iam/members`);
    expect(q('rs-share-principal')!.tagName).toBe('INPUT');
    expect(el.textContent).toContain('need iam.members.read');
  });

  it('with iam.members.read: picks active members (not suspended ones) or teams from the directory', async () => {
    setup(POLICY, 'iam.members.read');
    http.expectOne(`${API}/iam/members`).flush(
      ok([
        { userId: 2, username: 'bo', displayName: 'Bo', email: 'bo@x.test', status: 'Active' },
        { userId: 3, username: 'cy', displayName: 'Cy', status: 'Suspended' },
      ]),
    );
    http
      .expectOne(`${API}/iam/teams`)
      .flush(ok([{ id: 5, name: 'Quants', memberAdminUserIds: [2, 4] }]));
    await render();
    const members = q<HTMLSelectElement>('rs-share-principal')!;
    expect(members.tagName).toBe('SELECT');
    expect(members.textContent).toContain('Bo — bo@x.test (#2)');
    expect(members.textContent).not.toContain('Cy');
    choose('rs-share-ptype', 1);
    await render();
    expect(q('rs-share-principal')!.textContent).toContain('Quants (2 members) (#5)');
  });

  it('falls back to a typed id when the member list cannot be read', async () => {
    setup(POLICY, 'iam.members.read');
    http
      .expectOne(`${API}/iam/members`)
      .flush(
        { status: false, message: 'nope', responseCode: '-403' },
        { status: 403, statusText: 'Forbidden' },
      );
    http
      .expectOne(`${API}/iam/teams`)
      .flush(
        { status: false, message: 'nope', responseCode: '-403' },
        { status: 403, statusText: 'Forbidden' },
      );
    await render();
    expect(q('rs-share-principal')!.tagName).toBe('INPUT');
    expect(el.textContent).toContain('The member list could not be read; type the id instead.');
  });

  it('disables each right the policy forbids, with the policy’s reason; consent withdrawn disables all', async () => {
    setup(POLICY);
    await render();
    expect(q<HTMLInputElement>('rs-share-right-Weights')!.disabled).toBe(true);
    expect(el.textContent).toContain('forbids exporting model weights');
    expect(q<HTMLInputElement>('rs-share-right-Source')!.disabled).toBe(false);
    TestBed.resetTestingModule();
    setup({ ...POLICY, allowResearchUse: false });
    await render();
    for (const r of ['Predictions', 'Weights', 'LicensedInputs'])
      expect(q<HTMLInputElement>(`rs-share-right-${r}`)!.disabled).toBe(true);
    expect(el.textContent).toContain('consent is withdrawn');
  });

  it('blocks a share without a principal, or a revision share without its revision', async () => {
    setup(POLICY);
    await render();
    q('rs-share-submit')!.click();
    await render();
    expect(el.textContent).toContain('Choose the member or team to share with.');
    type('rs-share-principal', '2');
    choose('rs-share-scope', 1);
    await render();
    expect(q('rs-share-subject')!.textContent).toContain('Revision 2 — horizon 24');
    q('rs-share-submit')!.click();
    await render();
    expect(el.textContent).toContain('Choose the revision to share.');
    http.expectNone(`${STUDIO}/studies/7/shares`);
  });

  it('shares one run with the chosen rights and an expiry, then resets and tells the caller', async () => {
    setup(POLICY);
    await render();
    type('rs-share-principal', '2');
    choose('rs-share-scope', 2);
    await render();
    choose('rs-share-subject', 1);
    check('rs-share-right-Source');
    check('rs-share-right-Predictions');
    type('rs-share-expires', '2027-06-30');
    await render();
    q('rs-share-submit')!.click();
    const req = http.expectOne(`${STUDIO}/studies/7/shares`);
    expect(req.request.body).toEqual({
      scope: 'Run',
      subjectId: 41,
      principalType: 'User',
      principalId: 2,
      rights: ['Source', 'Predictions'],
      expiresAtUtc: '2027-06-30T23:59:59Z',
      note: null,
    });
    req.flush(ok(15, 'Shared with Bo.'));
    await render();
    expect(shared).toEqual([15]);
    expect(el.textContent).toContain('Shared with Bo.');
    expect(q<HTMLInputElement>('rs-share-right-Source')!.checked).toBe(false);
  });

  it('shows the engine’s refusal (e.g. a dataset rule) in place and emits nothing', async () => {
    setup(POLICY);
    await render();
    type('rs-share-principal', '2');
    check('rs-share-right-LicensedInputs');
    await render();
    q('rs-share-submit')!.click();
    http.expectOne(`${STUDIO}/studies/7/shares`).flush({
      data: 0,
      status: false,
      message: 'EURUSD H1 is licensed: input rows never leave the organisation.',
      responseCode: '-403',
    });
    await render();
    expect(q('rs-share-error')!.textContent).toContain('input rows never leave');
    expect(shared).toEqual([]);
  });
});
