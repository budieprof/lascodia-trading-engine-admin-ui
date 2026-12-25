import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { ResponseData } from '@core/api/api.types';

import type { ExitReplayDto, ExitReplayRequest } from './exit-replay.types';

/**
 * C19 · `alpha-lab/exit-replays`. The POST runs the replay inside the request and returns the stored replay (recorded
 * as a lab trial); the same trade and rule again returns it with `existing: true`. Research only: nothing here reaches
 * an order, a position or an account.
 */
@Injectable({ providedIn: 'root' })
export class ExitReplayApiService {
  private readonly api = inject(ApiService);

  /** `POST alpha-lab/exit-replays` — needs lab.investigate and the trade's own read. */
  replay(request: ExitReplayRequest): Observable<ResponseData<ExitReplayDto>> {
    return this.api.post('/alpha-lab/exit-replays', request, { silent: true });
  }

  /** `GET alpha-lab/exit-replays/{id}` — needs lab.read. */
  get(id: number): Observable<ResponseData<ExitReplayDto>> {
    return this.api.get(`/alpha-lab/exit-replays/${id}`, { silent: true });
  }
}
