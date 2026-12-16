import { describe, expect, it, vi } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import { firstValueFrom, of, throwError } from 'rxjs';

import { ApiService } from '@core/api/api.service';

import { StudioOpsApiService } from './studio-ops-api.service';
import { StudioHttpService } from './studio-http.service';

const okEnv = { data: null, status: true, message: null, responseCode: '00' };

function make(postWithHeaders: ReturnType<typeof vi.fn> = vi.fn()) {
  const api = {
    get: vi.fn(() => of(okEnv)),
    post: vi.fn(() => of(okEnv)),
    put: vi.fn(() => of(okEnv)),
  };
  const http = { postWithHeaders };
  const injector = Injector.create({
    providers: [
      { provide: ApiService, useValue: api },
      { provide: StudioHttpService, useValue: http },
      { provide: StudioOpsApiService, useClass: StudioOpsApiService },
    ],
  });
  const svc = runInInjectionContext(injector, () => injector.get(StudioOpsApiService));
  return { svc, api, http };
}

describe('StudioOpsApiService', () => {
  it('calls the operator routes silently with the documented bodies', () => {
    const { svc, api } = make();
    svc.operations();
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/ops', { silent: true });
    svc.setAdmissions({
      admissionsPaused: true,
      batchPaused: false,
      expectedVersion: 3,
      reason: 'incident 42',
    });
    expect(api.put).toHaveBeenLastCalledWith(
      '/research-studio/ops/admissions',
      { admissionsPaused: true, batchPaused: false, expectedVersion: 3, reason: 'incident 42' },
      { silent: true },
    );
    svc.setCapability({
      capability: 'runs',
      disabled: true,
      expectedVersion: 4,
      reason: 'bad release',
    });
    expect(api.put).toHaveBeenLastCalledWith(
      '/research-studio/ops/capabilities',
      { capability: 'runs', disabled: true, expectedVersion: 4, reason: 'bad release' },
      { silent: true },
    );
    svc.setNotebooks({
      admissionDisabled: true,
      revokeActive: true,
      expectedVersion: 5,
      reason: 'kernel escape',
    });
    expect(api.put).toHaveBeenLastCalledWith(
      '/research-studio/ops/notebooks',
      { admissionDisabled: true, revokeActive: true, expectedVersion: 5, reason: 'kernel escape' },
      { silent: true },
    );
    svc.quarantineSnapshot({ snapshotId: 77, cause: 'leakage', reason: 'future bars' });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/ops/quarantines',
      { snapshotId: 77, cause: 'leakage', reason: 'future bars' },
      { silent: true },
    );
    svc.startUsabilitySession({ participant: 'P07' });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/usability/sessions',
      { participant: 'P07' },
      { silent: true },
    );
    svc.markUsabilityTask(9, { task: 'create-study', mark: 'started' });
    expect(api.post).toHaveBeenLastCalledWith(
      '/research-studio/usability/sessions/9/marks',
      { task: 'create-study', mark: 'started' },
      { silent: true },
    );
    svc.usabilityReport(9);
    expect(api.get).toHaveBeenLastCalledWith('/research-studio/usability/sessions/9/report', {
      silent: true,
    });
    svc.usabilitySessions();
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/usability/sessions?currentPage=1&itemCountPerPage=20',
      { silent: true },
    );
    svc.usabilitySessions({ status: 'ended', currentPage: 3, itemCountPerPage: 50 });
    expect(api.get).toHaveBeenLastCalledWith(
      '/research-studio/usability/sessions?currentPage=3&itemCountPerPage=50&status=ended',
      { silent: true },
    );
  });

  it('submitRun: queued', async () => {
    const post = vi.fn(() =>
      of(
        new HttpResponse({
          body: { data: 41, status: true, message: 'Run queued.', responseCode: '00' },
        }),
      ),
    );
    const { svc } = make(post);
    expect(await firstValueFrom(svc.submitRun(7, 12, 'k1', 'pd'))).toEqual({
      kind: 'queued',
      runId: 41,
      message: 'Run queued.',
    });
    expect(post).toHaveBeenCalledWith('/studies/7/runs', {
      revisionId: 12,
      idempotencyKey: 'k1',
      planDigest: 'pd',
    });
  });

  it('submitRun: a -429 envelope with Retry-After is deferred with the same key', async () => {
    const post = vi.fn(() =>
      of(
        new HttpResponse({
          body: {
            data: 555,
            status: false,
            message: 'Studio admissions are paused.',
            responseCode: '-429',
          },
          headers: new HttpHeaders({ 'Retry-After': '30' }),
        }),
      ),
    );
    const { svc } = make(post);
    const a = await firstValueFrom(svc.submitRun(7, 12, 'k-same'));
    expect(a).toMatchObject({
      kind: 'deferred',
      requestId: 555,
      retryAfterSeconds: 30,
      idempotencyKey: 'k-same',
    });
    expect(post).toHaveBeenCalledWith('/studies/7/runs', {
      revisionId: 12,
      idempotencyKey: 'k-same',
    });
  });

  it('submitRun: HTTP 503 -503 is disabled; other errors propagate', async () => {
    const disabled = vi.fn(() =>
      throwError(
        () =>
          new HttpErrorResponse({
            status: 503,
            error: {
              status: false,
              data: null,
              message: "'runs' is disabled",
              responseCode: '-503',
            },
          }),
      ),
    );
    expect(await firstValueFrom(make(disabled).svc.submitRun(1, 2, 'k'))).toEqual({
      kind: 'disabled',
      message: "'runs' is disabled",
    });
    const boom = vi.fn(() => throwError(() => new HttpErrorResponse({ status: 500 })));
    await expect(firstValueFrom(make(boom).svc.submitRun(1, 2, 'k'))).rejects.toBeInstanceOf(
      HttpErrorResponse,
    );
  });
});
