import { describe, expect, it, vi } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { of } from 'rxjs';

import { ApiService } from '@core/api/api.service';

import { ResearchStudioApiService } from './research-studio-api.service';

function make() {
  const api = {
    get: vi.fn(() => of({ data: null, status: true, message: null, responseCode: '00' })),
    post: vi.fn(() => of({ data: null, status: true, message: null, responseCode: '00' })),
    put: vi.fn(() => of({ data: null, status: true, message: null, responseCode: '00' })),
  };
  const injector = Injector.create({
    providers: [
      { provide: ApiService, useValue: api },
      { provide: ResearchStudioApiService, useClass: ResearchStudioApiService },
    ],
  });
  const svc = runInInjectionContext(injector, () => injector.get(ResearchStudioApiService));
  return { svc, api };
}

describe('ResearchStudioApiService', () => {
  it('calls the engine routes silently with the documented bodies', () => {
    const { svc, api } = make();
    svc.list({
      currentPage: 1,
      itemCountPerPage: 20,
      filter: { search: 'x' },
      sortBy: 'UpdatedAtUtc',
      sortDirection: 'desc',
    });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/studies/list',
      expect.objectContaining({ filter: { search: 'x' } }),
      { silent: true },
    );

    svc.saveDraft(7, { draftVersion: 3, studyJson: '{}', featureSource: 's' });
    expect(api.put).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/draft',
      { draftVersion: 3, studyJson: '{}', featureSource: 's' },
      { silent: true },
    );

    svc.validate(7, '{}', 's', 12);
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/validate',
      { studyJson: '{}', featureSource: 's', compareToRevisionId: 12 },
      { silent: true },
    );

    svc.submitRun(7, 12, 'key-1');
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/runs',
      { revisionId: 12, idempotencyKey: 'key-1' },
      { silent: true },
    );

    svc.replay(99, 0.65);
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/trials/99/replay',
      { threshold: 0.65 },
      { silent: true },
    );

    svc.predictions(99, 2);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/trials/99/predictions?fold=2', {
      silent: true,
    });

    svc.cancelRun(5);
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/runs/5/cancel',
      {},
      { silent: true },
    );

    // Gaps round 2: the engine's paired comparison of two runs on their common rows.
    svc.compareRuns(7, 41, 42);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/studies/7/runs/compare?a=41&b=42', {
      silent: true,
    });
  });

  it('calls the release and census routes silently', () => {
    const { svc, api } = make();
    svc.createRelease(41);
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/trials/41/releases',
      {},
      { silent: true },
    );

    svc.releases(7);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/studies/7/releases', {
      silent: true,
    });

    svc.release(3);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/releases/3', { silent: true });

    svc.releaseScores(3, 50, 100);
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/releases/3/scores?skip=50&take=100',
      { silent: true },
    );

    svc.transitionRelease(3, { target: 'Paper', expectedVersion: 4, reason: null });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/releases/3/transition',
      { target: 'Paper', expectedVersion: 4, reason: null },
      { silent: true },
    );

    svc.rollbackRelease(3, { reason: 'drift' });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/releases/3/rollback',
      { reason: 'drift' },
      { silent: true },
    );

    svc.importLedger({ name: 'L', description: null, csv: 'trial_id,family\n1,a' });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/ledgers',
      { name: 'L', description: null, csv: 'trial_id,family\n1,a' },
      { silent: true },
    );

    svc.census();
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/census', { silent: true });
  });

  it('adds ?symbol= to a release only when a symbol is given', () => {
    const { svc, api } = make();
    svc.createRelease(41, 'GBPUSD');
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/trials/41/releases?symbol=GBPUSD',
      {},
      { silent: true },
    );
    svc.createRelease(41, null);
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/trials/41/releases',
      {},
      { silent: true },
    );
    svc.createRelease(41, '');
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/trials/41/releases',
      {},
      { silent: true },
    );
  });

  it('calls the notebook routes silently', () => {
    const { svc, api } = make();
    svc.requestNotebook({ studyId: 7, minutes: 60 });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/notebooks',
      { studyId: 7, minutes: 60 },
      { silent: true },
    );

    svc.requestNotebook();
    expect(api.post).toHaveBeenLastCalledWith('/research-studio/notebooks', {}, { silent: true });

    svc.myNotebooks();
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/notebooks', { silent: true });

    svc.stopNotebook(12);
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/notebooks/12/stop',
      {},
      { silent: true },
    );
  });

  it('calls the W2 routes: preview echo, preflight, digest on submit, compare, event cursors, paged predictions', () => {
    const { svc, api } = make();
    svc.preview(7, {
      studyJson: '{}',
      featureSource: 's',
      maxBars: 2000,
      fromUtc: '2020-01-01T00:00:00Z',
      draftVersion: 4,
      sequence: 9,
    });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/preview',
      {
        studyJson: '{}',
        featureSource: 's',
        maxBars: 2000,
        fromUtc: '2020-01-01T00:00:00Z',
        draftVersion: 4,
        sequence: 9,
      },
      { silent: true },
    );
    svc.preview(7, { studyJson: '{}', featureSource: 's' });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/preview',
      { studyJson: '{}', featureSource: 's' },
      { silent: true },
    );

    svc.preflight(7, 12);
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/revisions/12/preflight',
      {},
      { silent: true },
    );

    svc.submitRun(7, 12, 'k', '638700.abc');
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/runs',
      { revisionId: 12, idempotencyKey: 'k', planDigest: '638700.abc' },
      { silent: true },
    );

    svc.compare(1, 2);
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/compare',
      { controlTrialId: 1, candidateTrialId: 2 },
      { silent: true },
    );

    svc.studyEvents(7, 40, 500);
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/studies/7/events?after=40&take=500',
      { silent: true },
    );
    svc.runEvents(9);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/runs/9/events?after=0&take=200', {
      silent: true,
    });

    svc.predictions(99, null, { skip: 5000, take: 5000 });
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/trials/99/predictions?skip=5000&take=5000',
      { silent: true },
    );
  });
});
