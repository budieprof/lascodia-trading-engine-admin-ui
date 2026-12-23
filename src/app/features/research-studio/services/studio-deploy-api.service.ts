import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { ResponseData } from '@core/api/api.types';

import type {
  AliasCheck,
  AliasCheckRequest,
  BindingCandidates,
  BindingDecision,
  BindingEvidencePreview,
  BindingInspector,
  BindingPhase,
  BindingQualification,
  BindingRollback,
  CreateBindingRequest,
  CreateCandidateRequest,
  QualifyRequest,
  ResearchBinding,
  ResearchCandidate,
  UpdateBindingRequest,
} from '../types/deploy.types';
import { STUDIO_BASE } from './studio-http.service';

const BASE = STUDIO_BASE;

/**
 * W6 engine calls: versioned model bindings (`studio.bind` to create/change), promotion candidates and
 * qualification (`studio.release`), replica-checked switches, rollback, decision records, the inspector, evidence
 * previews and the alias preflight. Nothing here activates a strategy: a strategy keeps its own lifecycle.
 */
@Injectable({ providedIn: 'root' })
export class StudioDeployApiService {
  private readonly api = inject(ApiService);

  /**
   * With `strategyId`: the strategy's own bindings AND the organisation-scope ones (engine default; each row's
   * `readByStrategy` says which the strategy reads). `includeOrganisationScope: false` lists its own only.
   */
  bindings(
    opts: {
      includeArchived?: boolean;
      strategyId?: number | null;
      includeOrganisationScope?: boolean;
    } = {},
  ): Observable<ResponseData<ResearchBinding[]>> {
    const q: string[] = [];
    if (opts.includeArchived) q.push('includeArchived=true');
    if (opts.strategyId != null) q.push(`strategyId=${opts.strategyId}`);
    if (opts.strategyId != null && opts.includeOrganisationScope === false)
      q.push('includeOrganisationScope=false');
    return this.api.get(`${BASE}/bindings${q.length ? `?${q.join('&')}` : ''}`, { silent: true });
  }

  /** The releases this binding can be qualified with (`includeIneligible`: the others too, each with its refusal). */
  bindingCandidates(
    id: number,
    includeIneligible = false,
  ): Observable<ResponseData<BindingCandidates>> {
    return this.api.get(
      `${BASE}/bindings/${id}/candidates${includeIneligible ? '?includeIneligible=true' : ''}`,
      { silent: true },
    );
  }

  binding(id: number): Observable<ResponseData<ResearchBinding>> {
    return this.api.get(`${BASE}/bindings/${id}`, { silent: true });
  }

  /** `data` = the new binding id. A binding has no model until a release qualifies. */
  createBinding(body: CreateBindingRequest): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/bindings`, body, { silent: true });
  }

  /** `data` = the new version; a stale `expectedVersion` is refused. */
  updateBinding(id: number, body: UpdateBindingRequest): Observable<ResponseData<number>> {
    return this.api.put(`${BASE}/bindings/${id}`, body, { silent: true });
  }

  /** Freezes a release from a trial and returns its promotion record with the unmet requirements. */
  createCandidate(body: CreateCandidateRequest): Observable<ResponseData<ResearchCandidate>> {
    return this.api.post(`${BASE}/candidates`, body, { silent: true });
  }

  candidate(
    releaseId: number,
    bindingId?: number | null,
  ): Observable<ResponseData<ResearchCandidate>> {
    const q = bindingId != null ? `?bindingId=${bindingId}` : '';
    return this.api.get(`${BASE}/candidates/${releaseId}${q}`, { silent: true });
  }

  /**
   * Contract checks + shadow gate (+ paper gate and platform lifecycle for Live). A refusal answers `status:false` WITH
   * the qualification record in `data` — show it, it says which gate failed.
   */
  qualify(bindingId: number, body: QualifyRequest): Observable<ResponseData<BindingQualification>> {
    return this.api.post(`${BASE}/bindings/${bindingId}/qualify`, body, { silent: true });
  }

  /** Immediate: a NEW revision restores the pinned predecessor (or nothing is effective → required aliases abstain). */
  rollback(
    bindingId: number,
    body: { phase: BindingPhase; reason: string },
  ): Observable<ResponseData<BindingRollback>> {
    return this.api.post(`${BASE}/bindings/${bindingId}/rollback`, body, { silent: true });
  }

  decisions(
    bindingId: number,
    opts: { strategyId?: number | null; skip?: number; take?: number } = {},
  ): Observable<ResponseData<BindingDecision[]>> {
    const q: string[] = [];
    if (opts.strategyId != null) q.push(`strategyId=${opts.strategyId}`);
    if (opts.skip) q.push(`skip=${opts.skip}`);
    if (opts.take) q.push(`take=${opts.take}`);
    return this.api.get(
      `${BASE}/bindings/${bindingId}/decisions${q.length ? `?${q.join('&')}` : ''}`,
      { silent: true },
    );
  }

  inspector(bindingId: number): Observable<ResponseData<BindingInspector>> {
    return this.api.get(`${BASE}/bindings/${bindingId}/inspector`, { silent: true });
  }

  /** Read-only preview of the shadow (and paper) evidence a qualification would gate on. */
  evidence(
    bindingId: number,
    releaseId: number,
    phase: BindingPhase,
  ): Observable<ResponseData<BindingEvidencePreview>> {
    return this.api.get(
      `${BASE}/bindings/${bindingId}/evidence?releaseId=${releaseId}&phase=${phase}`,
      { silent: true },
    );
  }

  /** Checks a Pine source's model aliases (problems, per-alias resolution, the evidence identity key). */
  checkAliases(body: AliasCheckRequest): Observable<ResponseData<AliasCheck>> {
    return this.api.post(`${BASE}/aliases/check`, body, { silent: true });
  }
}
