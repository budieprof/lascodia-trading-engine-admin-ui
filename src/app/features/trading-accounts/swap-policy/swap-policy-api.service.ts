import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import { ApiError, type PagedData, type ResponseData } from '@core/api/api.types';
import type {
  AccountSwapPolicy,
  AccountSwapPolicyFilter,
  AccountSwapPolicySuggestion,
  DetectSwapPolicyBody,
  SetAccountSwapPolicyBody,
  SwapPolicyDetection,
  WithMessage,
} from './swap-policy.types';

const SILENT = { silent: true } as const;
const BASE = '/trading-account';

/** The envelope's data, or an `ApiError` carrying the engine's refusal (status false). */
function settled<T>(source: Observable<ResponseData<T>>): Observable<WithMessage<T>> {
  return source.pipe(
    map((res) => {
      if (!res || res.status !== true) {
        throw new ApiError(res?.responseCode ?? 'UNKNOWN', res?.message ?? 'Request failed', res);
      }
      return { data: res.data as T, message: res.message };
    }),
  );
}

/**
 * Trading-account swap policy (engine B3, `TradingAccountSwapPolicyController`): reads `accounts.read`, every change
 * `accounts.manage` (audited; the engine never applies a detected suggestion by itself). Silent: the page shows the
 * engine's words in place.
 */
@Injectable({ providedIn: 'root' })
export class SwapPolicyApiService {
  private readonly api = inject(ApiService);

  /** `POST trading-account/swap-policy/list` — every visible account with its policy and pending suggestion. */
  list(
    page: number,
    pageSize: number,
    filter: AccountSwapPolicyFilter = {},
  ): Observable<PagedData<AccountSwapPolicy>> {
    const clean: AccountSwapPolicyFilter = {};
    if (filter.pendingOnly) clean.pendingOnly = true;
    if (filter.brokerServer?.trim()) clean.brokerServer = filter.brokerServer.trim();
    return settled(
      this.api.post<ResponseData<PagedData<AccountSwapPolicy>>>(
        `${BASE}/swap-policy/list`,
        { currentPage: page, itemCountPerPage: pageSize, filter: clean },
        SILENT,
      ),
    ).pipe(map((r) => r.data));
  }

  /** `GET trading-account/{id}/swap-policy` — no row = Standard. */
  get(accountId: number): Observable<AccountSwapPolicy> {
    return settled(
      this.api.get<ResponseData<AccountSwapPolicy>>(`${BASE}/${accountId}/swap-policy`, SILENT),
    ).pipe(map((r) => r.data));
  }

  /** `PUT trading-account/{id}/swap-policy` (`accounts.manage`). */
  set(
    accountId: number,
    body: SetAccountSwapPolicyBody,
  ): Observable<WithMessage<AccountSwapPolicy>> {
    return settled(
      this.api.put<ResponseData<AccountSwapPolicy>>(
        `${BASE}/${accountId}/swap-policy`,
        body,
        SILENT,
      ),
    );
  }

  /** `POST trading-account/{id}/swap-policy/detect` (`accounts.manage`): stores a PENDING suggestion at most. */
  detect(
    accountId: number,
    body: DetectSwapPolicyBody = {},
  ): Observable<WithMessage<SwapPolicyDetection>> {
    return settled(
      this.api.post<ResponseData<SwapPolicyDetection>>(
        `${BASE}/${accountId}/swap-policy/detect`,
        body,
        SILENT,
      ),
    );
  }

  /** `GET trading-account/{id}/swap-policy/suggestions` — newest first, at most 50. */
  suggestions(accountId: number): Observable<AccountSwapPolicySuggestion[]> {
    return settled(
      this.api.get<ResponseData<AccountSwapPolicySuggestion[]>>(
        `${BASE}/${accountId}/swap-policy/suggestions`,
        SILENT,
      ),
    ).pipe(map((r) => r.data ?? []));
  }

  /** `POST …/suggestions/{sid}/confirm` (`accounts.manage`): the only way a suggestion is applied. */
  confirm(
    accountId: number,
    suggestionId: number,
    note: string | null,
  ): Observable<WithMessage<AccountSwapPolicy>> {
    return settled(
      this.api.post<ResponseData<AccountSwapPolicy>>(
        `${BASE}/${accountId}/swap-policy/suggestions/${suggestionId}/confirm`,
        { note },
        SILENT,
      ),
    );
  }

  /** `POST …/suggestions/{sid}/dismiss` (`accounts.manage`): the policy is unchanged. */
  dismiss(
    accountId: number,
    suggestionId: number,
    note: string | null,
  ): Observable<WithMessage<boolean>> {
    return settled(
      this.api.post<ResponseData<boolean>>(
        `${BASE}/${accountId}/swap-policy/suggestions/${suggestionId}/dismiss`,
        { note },
        SILENT,
      ),
    );
  }
}
