import { Injectable, inject, signal } from '@angular/core';

import { ApiService } from '@core/api/api.service';
import type { ResponseData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';

/**
 * Strategy names for the decline and comparison pages: their DTOs carry only `strategyId` (engine gap G6). Looked up
 * once per id with `GET strategy/{id}` — only for a session holding `strategies.read`; otherwise (or on any failure) the
 * page shows "Strategy #id". Silent: a failed lookup never toasts.
 */
@Injectable({ providedIn: 'root' })
export class MiStrategyNames {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly asked = new Set<number>();
  readonly names = signal<ReadonlyMap<number, string>>(new Map());

  want(ids: readonly (number | null | undefined)[]): void {
    if (!this.auth.hasPermission(Permission.StrategiesRead)) return;
    for (const id of ids) {
      if (!id || this.asked.has(id)) continue;
      this.asked.add(id);
      this.api.get<ResponseData<{ name?: string }>>(`/strategy/${id}`, { silent: true }).subscribe({
        next: (r) => {
          const n = r?.status ? r.data?.name : null;
          if (n) this.names.update((m) => new Map(m).set(id, n));
        },
        error: () => undefined,
      });
    }
  }

  label(id: number | null | undefined): string {
    if (!id) return 'not sent';
    const n = this.names().get(id);
    return n ? `${n} (#${id})` : `Strategy #${id}`;
  }
}
