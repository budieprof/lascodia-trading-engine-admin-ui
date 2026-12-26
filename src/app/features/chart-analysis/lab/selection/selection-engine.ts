/**
 * P2-A · which write path the engine supports for a selection (E7). Probe: `GET research-intelligence/questions/list
 * ?selectionDigest=zz&itemCountPerPage=1`. A new engine refuses the bad digest with `-11`; an older one ignores the
 * parameter and answers `00`; anything else is unknown. New → structured, otherwise the text-line fallback. A definite
 * answer is cached for the session (an unknown one is probed again next time).
 */
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, shareReplay, tap } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { ResponseData } from '@core/api/api.types';
import { RI_BASE } from '@features/research-studio/intelligence/services/ri-api.service';

import type { WritePath } from './selection-wire';

export type EngineKind = 'new' | 'old' | 'unknown';

export const PROBE_PATH = `${RI_BASE}/questions/list?selectionDigest=zz&itemCountPerPage=1`;

/** The probe's answer as an engine kind. Pure. */
export function engineKindOf(r: ResponseData<unknown> | null | undefined): EngineKind {
  if (!r || typeof r !== 'object') return 'unknown';
  if (r.status === false && r.responseCode === '-11') return 'new';
  if (r.status === true && r.responseCode === '00') return 'old';
  return 'unknown';
}

/** A thrown probe (HTTP 400 carrying the `-11` envelope counts as new; the rest is unknown). */
export function engineKindOfError(err: unknown): EngineKind {
  const body = (err as { error?: unknown } | null)?.error;
  if (body && typeof body === 'object') {
    const b = body as { status?: unknown; responseCode?: unknown };
    if (b.responseCode === '-11') return 'new';
  }
  return 'unknown';
}

export const writePathOf = (k: EngineKind): WritePath => (k === 'new' ? 'structured' : 'text');

/** Words for the form. */
export function writePathText(k: EngineKind): string {
  if (k === 'new') return 'Selection saved as a structured field.';
  if (k === 'old') return "Selection kept in the question's text (older engine).";
  return "Selection kept in the question's text (the engine's support could not be checked).";
}

@Injectable({ providedIn: 'root' })
export class SelectionEngineService {
  private readonly api = inject(ApiService);
  private cached: EngineKind | null = null;
  private inFlight: Observable<EngineKind> | null = null;

  detect(): Observable<EngineKind> {
    if (this.cached) return of(this.cached);
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.api.get<ResponseData<unknown>>(PROBE_PATH, { silent: true }).pipe(
      map((r) => engineKindOf(r)),
      catchError((e: unknown) => of(engineKindOfError(e))),
      tap((k) => {
        if (k !== 'unknown') this.cached = k;
        this.inFlight = null;
      }),
      shareReplay(1),
    );
    return this.inFlight;
  }
}
