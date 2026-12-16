import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import { ApiError, type ResponseData } from '@core/api/api.types';
import type { AcceptedDataGap, AddAcceptedDataGapBody } from './accepted-gaps.types';

const SILENT = { silent: true } as const;
const BASE = '/admin/md/accepted-gaps';

function settled<T>(source: Observable<ResponseData<T>>): Observable<T> {
  return source.pipe(
    map((res) => {
      if (!res || res.status !== true) {
        throw new ApiError(res?.responseCode ?? 'UNKNOWN', res?.message ?? 'Request failed', res);
      }
      return res.data as T;
    }),
  );
}

/**
 * Accepted data gaps (engine `admin/md/accepted-gaps`, `platform.data.gaps.manage` — also for the list): verified
 * broker holes candle validation treats as known closures. Adding and removing are audited, each with a reason.
 */
@Injectable({ providedIn: 'root' })
export class AcceptedDataGapsApiService {
  private readonly api = inject(ApiService);

  /** Ordered by symbol, newest span first (at most 1000). */
  list(symbol?: string | null, includeRemoved = false): Observable<AcceptedDataGap[]> {
    const q = new URLSearchParams();
    if (symbol?.trim()) q.set('symbol', symbol.trim().toUpperCase());
    if (includeRemoved) q.set('includeRemoved', 'true');
    const qs = q.toString();
    return settled(
      this.api.get<ResponseData<AcceptedDataGap[]>>(`${BASE}${qs ? `?${qs}` : ''}`, SILENT),
    ).pipe(map((rows) => rows ?? []));
  }

  /** The new gap's id. */
  add(body: AddAcceptedDataGapBody): Observable<number> {
    return settled(this.api.post<ResponseData<number>>(BASE, body, SILENT));
  }

  /** Soft delete; the row is kept with who removed it and why. */
  remove(id: number, reason: string): Observable<boolean> {
    return settled(
      this.api.delete<ResponseData<boolean>>(
        `${BASE}/${id}?reason=${encodeURIComponent(reason)}`,
        SILENT,
      ),
    );
  }
}
