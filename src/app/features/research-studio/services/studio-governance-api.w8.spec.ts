import { describe, expect, it, vi } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { of } from 'rxjs';

import { ApiService } from '@core/api/api.service';

import { StudioGovernanceApiService } from './studio-governance-api.service';
import { StudioHttpService } from './studio-http.service';

function make() {
  const env = () => of({ data: null, status: true, message: null, responseCode: '00' });
  const api = { get: vi.fn(env), post: vi.fn(env), put: vi.fn(env) };
  const http = { download: vi.fn(() => of(null)), postWithHeaders: vi.fn() };
  const injector = Injector.create({
    providers: [
      { provide: ApiService, useValue: api },
      { provide: StudioHttpService, useValue: http },
      { provide: StudioGovernanceApiService, useClass: StudioGovernanceApiService },
    ],
  });
  const svc = runInInjectionContext(injector, () => injector.get(StudioGovernanceApiService));
  return { svc, api, http };
}

const S = { silent: true };

describe('StudioGovernanceApiService (W8)', () => {
  it('shares, revokes and changes visibility on the engine routes', () => {
    const { svc, api } = make();
    svc.shares(7);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/studies/7/shares', S);
    const body = {
      scope: 'Run' as const,
      subjectId: 41,
      principalType: 'Team' as const,
      principalId: 3,
      rights: ['Source' as const],
    };
    svc.share(7, body);
    expect(api.post).toHaveBeenLastCalledWith('/research-studio/studies/7/shares', body, S);
    svc.revokeShare(12, 'left the team');
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/shares/12/revoke',
      { reason: 'left the team' },
      S,
    );
    svc.setVisibility(7, 'Private');
    expect(api.put).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/visibility',
      { visibility: 'Private' },
      S,
    );
    svc.claimOwner(7, 5, 'owner left');
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/owner',
      { ownerAdminUserId: 5, reason: 'owner left' },
      S,
    );
    svc.sharedWithMe();
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/shared-with-me', S);
  });

  it('W11c: share candidates by kind and search; acceptance on the proposal route', () => {
    const { svc, api } = make();
    svc.shareCandidates(7, { search: ' bo & co ', kind: 'user', take: 20 });
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/share-candidates?search=bo%20%26%20co&kind=user&take=20',
      S,
    );
    svc.shareCandidates(7);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/studies/7/share-candidates', S);
    svc.acceptProposal(31, { expectedVersion: 2, queueRun: true });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/proposals/31/accept',
      { expectedVersion: 2, queueRun: true },
      S,
    );
  });

  it('reads and changes the data-use policy, dataset rules and quarantines', () => {
    const { svc, api } = make();
    svc.dataPolicy();
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/data-policy', S);
    svc.removeDatasetRight(4, 2);
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/dataset-rights/4/remove',
      { expectedVersion: 2 },
      S,
    );
    svc.quarantines({ studyId: 7, openOnly: false });
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/quarantines?studyId=7&openOnly=false',
      S,
    );
    svc.quarantines();
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/quarantines?openOnly=true', S);
    svc.quarantineStudy(7, 'licence breach');
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/quarantine',
      { reason: 'licence breach' },
      S,
    );
    const review = {
      decision: 'clear' as const,
      note: 'fixed',
      expectedVersion: 3,
      includeDescendants: true,
    };
    svc.reviewQuarantine(9, review);
    expect(api.post).toHaveBeenLastCalledWith('/research-studio/quarantines/9/review', review, S);
  });

  it('exports with parts and downloads reports through the file path', () => {
    const { svc, api, http } = make();
    svc.exportRun(41, ['Source', 'Weights']);
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/runs/41/export?parts=Source,Weights',
      S,
    );
    svc.exportRun(41, []);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/runs/41/export', S);
    svc.report(41, 'pdf', ['Predictions']);
    expect(http.download).toHaveBeenLastCalledWith(
      '/runs/41/report?format=pdf&parts=Predictions',
      'research-run-41.pdf',
    );
  });

  it('decides proposals and schedules with their edit tokens', () => {
    const { svc, api } = make();
    svc.acceptProposal(3, { expectedVersion: 2, queueRun: false });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/proposals/3/accept',
      { expectedVersion: 2, queueRun: false },
      S,
    );
    svc.rejectProposal(3, { expectedVersion: 2, note: 'no' });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/proposals/3/reject',
      { expectedVersion: 2, note: 'no' },
      S,
    );
    svc.setScheduleState(8, 'pause', 4);
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/schedules/8/state',
      { action: 'pause', expectedVersion: 4 },
      S,
    );
    svc.schedules(7);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/studies/7/schedules', S);
  });
});
