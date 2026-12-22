import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import type { ResearchStudyRevisionSummary, ResearchStudyRun } from '../../research-studio.types';
import type { EffectiveDataUsePolicy, ShareCandidates } from '../../types/governance.types';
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

const CANDIDATES: ShareCandidates = {
  canShare: true,
  refusal: null,
  grantableRights: ['Source', 'Predictions', 'LicensedInputs'],
  withheldRights: ['Weights'],
  candidates: [
    {
      principalType: 'User',
      principalId: 2,
      name: 'Bo Analyst',
      username: 'bo',
      members: null,
      alreadyShared: false,
      currentRights: [],
    },
    {
      principalType: 'User',
      principalId: 3,
      name: 'Cy',
      username: 'cy',
      members: null,
      alreadyShared: true,
      currentRights: ['Source'],
    },
  ],
};
const TEAMS: ShareCandidates = {
  ...CANDIDATES,
  candidates: [
    {
      principalType: 'Team',
      principalId: 9,
      name: 'Quant desk',
      username: null,
      members: 4,
      alreadyShared: false,
      currentRights: [],
    },
  ],
};

describe('ShareFormComponent — engine share candidates and grantable rights (W11c)', () => {
  let fixture: ComponentFixture<ShareFormComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let shared: number[] = [];

  function setup(policy: EffectiveDataUsePolicy | null = POLICY): void {
    shared = [];
    TestBed.configureTestingModule({
      imports: [ShareFormComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.read', 'studio.share'),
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
  /** Kit §10: the share is confirmed in a dialog before anything is sent. */
  const confirmShare = async (label = 'Share') => {
    const btn = Array.from(el.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
      (b) => b.textContent?.trim() === label,
    );
    expect(btn, `confirm button ${label}`).toBeTruthy();
    btn!.click();
    await render();
  };
  const candidatesReq = () =>
    http.expectOne((r) => r.url.startsWith(`${STUDIO}/studies/7/share-candidates`));

  afterEach(() => http.verify());

  it('loads the candidates from the engine (loading first), people never include the owner, existing shares shown', async () => {
    setup();
    expect(q('rs-panel-loading')).not.toBeNull();
    const r = candidatesReq();
    expect(r.request.urlWithParams).toContain('kind=user');
    expect(r.request.urlWithParams).toContain('take=20');
    r.flush(ok(CANDIDATES));
    await render();
    expect(q('rs-share-candidates')!.textContent).toContain('Bo Analyst');
    expect(q('rs-share-cand-3')!.textContent).toContain('already shared: Source');
    expect(el.textContent).not.toContain('iam.members.read');
  });

  it('withheld rights (policy or dataset rule) are disabled; picking an existing share preselects its rights', async () => {
    setup();
    candidatesReq().flush(ok(CANDIDATES));
    await render();
    expect(q<HTMLInputElement>('rs-share-right-Weights')!.disabled).toBe(true);
    expect(q<HTMLInputElement>('rs-share-right-Source')!.disabled).toBe(false);
    (q('rs-share-cand-3')!.querySelector('input') as HTMLInputElement).click();
    await render();
    expect(q<HTMLInputElement>('rs-share-right-Source')!.checked).toBe(true);
    expect(el.textContent).toContain('Sharing again CHANGES the existing share');
  });

  it('teams come from the same endpoint (kind=team) with member counts; search is debounced and sent', async () => {
    setup();
    candidatesReq().flush(ok(CANDIDATES));
    await render();
    const t = q<HTMLSelectElement>('rs-share-ptype')!;
    t.value = t.options[1].value;
    t.dispatchEvent(new Event('change'));
    await render();
    const tr = candidatesReq();
    expect(tr.request.urlWithParams).toContain('kind=team');
    tr.flush(ok(TEAMS));
    await render();
    expect(q('rs-share-cand-9')!.textContent).toContain('4 members');
    const s = q<HTMLInputElement>('rs-share-search')!;
    s.value = 'quant';
    s.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, 350));
    const sr = candidatesReq();
    expect(sr.request.urlWithParams).toContain('search=quant');
    sr.flush(ok({ ...TEAMS, candidates: [] }));
    await render();
    expect(q('rs-panel-empty')!.textContent).toContain('No team matches “quant”');
  });

  it('a study that cannot be shared shows the engine refusal and blocks the share', async () => {
    setup();
    candidatesReq().flush(
      ok({ ...CANDIDATES, canShare: false, refusal: 'The study is quarantined.', candidates: [] }),
    );
    await render();
    expect(q('rs-share-refused')!.textContent).toContain('The study is quarantined.');
    expect(q<HTMLButtonElement>('rs-share-submit')!.disabled).toBe(true);
  });

  it('forbidden and not-found candidate reads are their own states', async () => {
    setup();
    candidatesReq().flush({
      status: false,
      data: null,
      message: 'Only the owner shares.',
      responseCode: '-403',
    });
    await render();
    expect(q('rs-panel-forbidden')!.textContent).toContain('Only the owner shares.');
    TestBed.resetTestingModule();
    setup();
    candidatesReq().flush({
      status: false,
      data: null,
      message: 'Study not found',
      responseCode: '-14',
    });
    await render();
    expect(q('rs-panel-notFound')).not.toBeNull();
  });

  it('shares with the chosen candidate and rights (engine body), then reloads the candidates and tells the caller', async () => {
    setup();
    candidatesReq().flush(ok(CANDIDATES));
    await render();
    (q('rs-share-cand-2')!.querySelector('input') as HTMLInputElement).click();
    q<HTMLInputElement>('rs-share-right-Predictions')!.click();
    await render();
    (q('rs-share-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await render();
    // Nothing is sent before the confirmation.
    http.expectNone(`${STUDIO}/studies/7/shares`);
    expect(q('rs-share-confirm')!.textContent).toContain('Predictions');
    await confirmShare();
    const post = http.expectOne(`${STUDIO}/studies/7/shares`);
    expect(post.request.body).toMatchObject({
      scope: 'Study',
      principalType: 'User',
      principalId: 2,
      rights: ['Predictions'],
    });
    post.flush(ok(15, 'Shared'));
    await render();
    expect(shared).toEqual([15]);
    candidatesReq().flush(ok(CANDIDATES));
  });

  it('blocks a share without a principal and shows an engine refusal in place', async () => {
    setup();
    candidatesReq().flush(ok(CANDIDATES));
    await render();
    (q('rs-share-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await render();
    http.expectNone(`${STUDIO}/studies/7/shares`);
    (q('rs-share-cand-2')!.querySelector('input') as HTMLInputElement).click();
    await render();
    (q('rs-share-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await render();
    await confirmShare();
    http.expectOne(`${STUDIO}/studies/7/shares`).flush({
      status: false,
      data: null,
      message: 'A dataset rule forbids this right.',
      responseCode: '-11',
    });
    await render();
    expect(q('rs-share-error')!.textContent).toContain('A dataset rule forbids this right.');
    expect(shared).toEqual([]);
  });

  it('a re-share shows the rights it removes and adds before it changes the share', async () => {
    setup();
    candidatesReq().flush(ok(CANDIDATES));
    await render();
    (q('rs-share-cand-3')!.querySelector('input') as HTMLInputElement).click();
    await render();
    q<HTMLInputElement>('rs-share-right-Source')!.click();
    q<HTMLInputElement>('rs-share-right-Predictions')!.click();
    await render();
    (q('rs-share-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await render();
    expect(q('rs-share-diff-removes')!.textContent).toContain('Source');
    expect(q('rs-share-diff-adds')!.textContent).toContain('Predictions');
    http.expectNone(`${STUDIO}/studies/7/shares`);
    await confirmShare('Change share');
    http.expectOne(`${STUDIO}/studies/7/shares`).flush(ok(16, 'Changed'));
    await render();
    expect(shared).toEqual([16]);
    candidatesReq().flush(ok(CANDIDATES));
  });
});
