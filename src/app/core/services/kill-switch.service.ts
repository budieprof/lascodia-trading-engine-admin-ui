import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, map, tap } from 'rxjs';
import { ApiService } from '@core/api/api.service';
import { KillSwitchStatusDto, ResponseData, ToggleKillSwitchRequest } from '@core/api/api.types';
import { loadErrorMessage } from '@core/api/load-error';

/** Why the global switch's state is unknown, and since when (epoch ms). */
export interface KillSwitchReadFailure {
  message: string;
  since: number;
}

/**
 * The engine answers the kill-switch endpoints with a bare boolean (`{ data: true }`), not the
 * `KillSwitchStatusDto` the typings promise. Reading `.enabled` off `true` gave `undefined`, and
 * `if (res.data)` never stored a `false` — so the global banner could NEVER show an engaged
 * switch. Accept either shape and always hand consumers a status object.
 */
export function normaliseKillSwitch(data: unknown): KillSwitchStatusDto | null {
  if (typeof data === 'boolean') {
    return { enabled: data, reason: null, changedAt: null, changedBy: null };
  }
  if (
    data &&
    typeof data === 'object' &&
    typeof (data as KillSwitchStatusDto).enabled === 'boolean'
  ) {
    return data as KillSwitchStatusDto;
  }
  return null;
}

function normaliseResponse(
  res: ResponseData<KillSwitchStatusDto | boolean>,
): ResponseData<KillSwitchStatusDto> {
  return { ...res, data: normaliseKillSwitch(res.data) } as ResponseData<KillSwitchStatusDto>;
}

@Injectable({ providedIn: 'root' })
export class KillSwitchService {
  private readonly api = inject(ApiService);

  private readonly _global = signal<KillSwitchStatusDto | null>(null);
  readonly global = this._global.asReadonly();
  /** True when the global kill switch is engaged (no new signals / orders). */
  readonly isGlobalEngaged = computed(() => this._global()?.enabled === true);

  /**
   * Set while the global switch can no longer be read (review 2026-11-16, "failure ≠ empty"): the
   * banner used to keep its last known state silently, so an engaged switch could look off — or an
   * outage look like "all clear". One failed poll is a blip; the second in a row marks the state
   * unknown, and the first good read clears it.
   */
  private readonly _globalReadFailure = signal<KillSwitchReadFailure | null>(null);
  readonly globalReadFailure = this._globalReadFailure.asReadonly();
  private globalFailures = 0;
  static readonly FAILURES_BEFORE_UNKNOWN = 2;

  getGlobal(): Observable<ResponseData<KillSwitchStatusDto>> {
    return this.api
      .get<ResponseData<KillSwitchStatusDto | boolean>>(`/admin/kill-switch/global`)
      .pipe(
        map(normaliseResponse),
        tap({
          next: (res) => {
            if (res.status && res.data) {
              this._global.set(res.data);
              this.noteGlobalRead();
            } else {
              this.noteGlobalFailure(
                res.status
                  ? 'The engine answered without a kill-switch state.'
                  : loadErrorMessage(res.message, 'The engine refused the kill-switch read.'),
              );
            }
          },
          error: (err: unknown) => this.noteGlobalFailure(loadErrorMessage(err)),
        }),
      );
  }

  private noteGlobalRead(): void {
    this.globalFailures = 0;
    this._globalReadFailure.set(null);
  }

  private noteGlobalFailure(message: string): void {
    this.globalFailures++;
    if (this.globalFailures < KillSwitchService.FAILURES_BEFORE_UNKNOWN) return;
    const since = this._globalReadFailure()?.since ?? Date.now();
    this._globalReadFailure.set({ message, since });
  }

  toggleGlobal(data: ToggleKillSwitchRequest): Observable<ResponseData<KillSwitchStatusDto>> {
    return this.api
      .put<ResponseData<KillSwitchStatusDto | boolean>>(`/admin/kill-switch/global`, data)
      .pipe(
        map(normaliseResponse),
        tap((res) => {
          // A successful toggle may answer with no body; the requested state is then the truth.
          if (!res.status) return;
          this.noteGlobalRead();
          this._global.set(
            res.data ?? { enabled: data.enabled, reason: null, changedAt: null, changedBy: null },
          );
        }),
      );
  }

  getStrategy(strategyId: number): Observable<ResponseData<KillSwitchStatusDto>> {
    return this.api
      .get<ResponseData<KillSwitchStatusDto | boolean>>(`/admin/kill-switch/strategy/${strategyId}`)
      .pipe(map(normaliseResponse));
  }

  toggleStrategy(
    strategyId: number,
    data: ToggleKillSwitchRequest,
  ): Observable<ResponseData<KillSwitchStatusDto>> {
    return this.api
      .put<ResponseData<KillSwitchStatusDto | boolean>>(
        `/admin/kill-switch/strategy/${strategyId}`,
        data,
      )
      .pipe(map(normaliseResponse));
  }
}
