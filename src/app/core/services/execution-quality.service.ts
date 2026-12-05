import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from '@core/api/api.service';
import { ResponseData, PagedData, PagerRequest, ExecutionQualityLogDto } from '@core/api/api.types';
import type { SignalLatencyReport } from '@features/execution-quality/signal-latency/signal-latency.logic';

@Injectable({ providedIn: 'root' })
export class ExecutionQualityService {
  private readonly api = inject(ApiService);

  create(data: any): Observable<ResponseData<ExecutionQualityLogDto>> {
    return this.api.post(`/execution-quality`, data);
  }

  getById(id: number): Observable<ResponseData<ExecutionQualityLogDto>> {
    return this.api.get(`/execution-quality/${id}`);
  }

  list(params: PagerRequest): Observable<ResponseData<PagedData<ExecutionQualityLogDto>>> {
    return this.api.post(`/execution-quality/list`, params);
  }

  /**
   * Signal → fill latency per stage (p50 / p95 / max over 1 h / 24 h / 7 d), per account and EA instance, plus the
   * slowest signals of the last 24 h. `orders.read`; the engine limits it to the accounts the caller may read.
   */
  signalLatency(tradingAccountId?: number | null, slowest = 20): Observable<SignalLatencyReport> {
    const q = new URLSearchParams({ slowest: String(slowest) });
    if (tradingAccountId != null) q.set('tradingAccountId', String(tradingAccountId));
    return this.api.getEnvelope<SignalLatencyReport>(
      `/execution-quality/signal-latency?${q.toString()}`,
      {
        silent: true,
      },
    );
  }
}
