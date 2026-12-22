import { Injectable, computed, inject, signal } from '@angular/core';

import type { MarketIntelligenceStatus } from '../types/market.types';
import { effectiveState, offReason } from '../model/market-logic';

import { MarketApiService } from './market-api.service';

/**
 * The area's ONE status read (provided by `mi-shell`): the switches and totals every page needs to lead with the
 * module-off state (SX-2 ships off in production — every read then answers `00` with empty lists). Pages inject it
 * optionally and call `ensure()`; the Overview's Refresh calls `load()`. A failed read is "switch state unknown", never
 * "off" — the pages still load.
 */
@Injectable()
export class MarketStatusStore {
  private readonly api = inject(MarketApiService);
  private started = false;

  readonly status = signal<MarketIntelligenceStatus | null>(null);
  /** The engine's words when the read failed (null = no failure). */
  readonly failure = signal<string | null>(null);
  /** HTTP 403 on status (the route guard should have stopped it). */
  readonly forbidden = signal(false);
  readonly loading = signal(false);
  /** When the status was read (the browser's clock at the answer). */
  readonly readAt = signal<string | null>(null);

  readonly off = computed(() => offReason(this.status()));
  readonly effective = computed(() => effectiveState(this.status(), this.failure() !== null));
  /** True only when the status was READ and the organisation's switch is on (queueing needs it). */
  readonly orgEnabled = computed(() => this.status()?.enabled === true);

  ensure(): void {
    if (this.started) return;
    this.load();
  }

  load(): void {
    this.started = true;
    this.loading.set(true);
    this.api.status().subscribe({
      next: (r) => {
        this.loading.set(false);
        if (r?.status && r.data) {
          this.status.set(r.data);
          this.failure.set(null);
          this.forbidden.set(false);
          this.readAt.set(new Date().toISOString());
        } else {
          this.failure.set(r?.message || 'The engine refused the status read.');
        }
      },
      error: (e: { status?: number; message?: string }) => {
        this.loading.set(false);
        this.forbidden.set(e?.status === 403);
        this.failure.set(e?.status === 403 ? 'smx.read is needed to read the status.' : 'Could not read the status.');
      },
    });
  }
}
