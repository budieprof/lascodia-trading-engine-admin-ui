import { computed, signal } from '@angular/core';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import type { FeatureApiService } from './feature-api.service';
import type { FeatureCatalogueStatus } from '../types/feature.types';

/**
 * The catalogue status (`GET features/status`) read ONCE for the area: the shell provides it (`provideFeatureStatus`) and
 * shows the switch state from it; the Status page renders it; the lists read `lastScanAtUtc` from it (so an empty
 * equivalences page can say "never scanned" instead of "novel"). A page rendered without the shell (a component spec)
 * makes its own (`new FeatureStatusStore(api)`). A quiet refresh that fails KEEPS the last answer and says so
 * (`refreshError`).
 */
export class FeatureStatusStore {
  readonly state = signal<PanelState<FeatureCatalogueStatus>>(IDLE);
  readonly status = computed(() => this.state().data);
  readonly loading = signal(false);
  /** A quiet refresh failed: the last answer is still shown; this is the engine's words. */
  readonly refreshError = signal<string | null>(null);
  /** When this page last read the status (the browser's clock at the answer). */
  readonly readAt = signal<string | null>(null);

  constructor(private readonly api: FeatureApiService) {}

  /** Read once (no-op while a read is in flight or after one landed). */
  ensure(): void {
    if (this.state().status === 'idle') this.load();
  }

  load(quiet = false): void {
    const had = this.state().status === 'ready';
    this.loading.set(true);
    if (!quiet || !had) this.state.set(LOADING);
    this.api.status().subscribe({
      next: (r) => {
        this.loading.set(false);
        const next = envelopeState(r, 'The engine refused the catalogue status.');
        if (quiet && had && next.status !== 'ready') {
          this.refreshError.set(next.message ?? 'The engine refused the catalogue status.');
          return;
        }
        this.refreshError.set(null);
        this.readAt.set(new Date().toISOString());
        this.state.set(next);
      },
      error: (e) => {
        this.loading.set(false);
        const next = failureState<FeatureCatalogueStatus>(
          e,
          'Could not load the catalogue status.',
        );
        if (quiet && had) {
          this.refreshError.set(next.message ?? 'Could not refresh the catalogue status.');
          return;
        }
        this.state.set(next);
      },
    });
  }
}
